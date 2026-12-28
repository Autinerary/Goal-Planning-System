-- ============================================================================
--  AUTINERARY — CONSOLIDATED MIGRATION RUNBOOK
--
--  Hurtle and ResourceHub share a Supabase project per environment.
--  This is the ordered collection of changes, not an applied-step ledger.
--
--  Read setup/RUNBOOK.md before use. Confirm the target, installed schema
--  and migration history. Select only missing forward changes, in dependency
--  order. Review in staging; require a backup and approval for live changes.
--
--  Do not replay this file as an upgrade. Earlier definitions can overwrite
--  later ones. Check each migration's prerequisites and repeatability; there
--  is no global check that skips previously applied migrations.
--
--  Multiple transaction boundaries: the first COMMIT is before STEP 98.
--  On failure, stop and verify which changes committed before resuming.
--
--  Keep dependent changes in order (e.g. community_posts before the
--  unlocking_moment / what_didnt_work columns). Some prerequisites are
--  outside this collection.
--
--  Check database/schema.sql, database/life_stats.sql and the ResourceHub
--  base schema in servicehub-mvp/lib/supabase/schema.sql (ratings, resources,
--  profiles and saved_resources). Do not assume a hosted schema is current.
-- ============================================================================

BEGIN;

-- Function bodies are checked when they run, not when they are created (as
-- pg_dump does): some steps create functions that use tables a later step
-- creates, so with checking on, a new database stopped at STEP 01.
SET LOCAL check_function_bodies = off;


-- ==========================================================================
-- STEP 01 — backend/database/migrations/2026_reflection_learning.sql
-- ==========================================================================

-- Reflection learning loop: persist journal entries, capture reward signals,
-- and let the agents get better every time someone writes an entry — at zero
-- per-entry cost (no model fine-tuning, just Postgres + cheap statistics).
--
-- The system can't fine-tune OpenAI's weights for free, so we do the next
-- best thing: keep the LLM fixed and make everything that surrounds it
-- (retrieval ranking, pattern correlations, adaptation thresholds, few-shot
-- examples) demonstrably better with each entry.
--
-- Run this once in the Supabase SQL editor AFTER 2026_pattern_user_embeddings.sql.

-- =============================================================================
-- 1. PERSISTENT JOURNAL LOG  (replaces backend's in-memory list)
--
-- IMPORTANT: an older, narrower `reflections` table already exists from
-- database/schema.sql (id, user_id, context_type, context_id UUID NOT NULL,
-- free_form_text, sentiment, created_at) and has a foreign key from
-- reflection_questions(reflection_id) -> reflections(id). We therefore do
-- NOT drop/replace it — we extend it additively. Every statement below is
-- idempotent and safe to re-run.
-- =============================================================================

-- 1a. Create the table if it doesn't exist (fresh installs). On existing
-- installs this is a no-op and the ALTER TABLE block below brings the schema
-- up to date.
CREATE TABLE IF NOT EXISTS public.reflections (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID        NOT NULL,
  context_type          TEXT        NOT NULL,
  context_id            TEXT,
  questions             JSONB       NOT NULL DEFAULT '[]'::jsonb,
  free_form_text        TEXT,
  sentiment_label       TEXT,
  sentiment_score       REAL,
  completion_rate       REAL,
  reward_signal         REAL,
  reflection_response   JSONB,
  adaptation_response   JSONB,
  indicators            TEXT[]      NOT NULL DEFAULT '{}',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1b. Bring an OLD reflections table (from database/schema.sql) up to the
-- shape this learning loop expects. Each step is independently idempotent.
ALTER TABLE public.reflections
  ADD COLUMN IF NOT EXISTS questions             JSONB       NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sentiment_label       TEXT,
  ADD COLUMN IF NOT EXISTS sentiment_score       REAL,
  ADD COLUMN IF NOT EXISTS completion_rate       REAL,
  ADD COLUMN IF NOT EXISTS reward_signal         REAL,
  ADD COLUMN IF NOT EXISTS reflection_response   JSONB,
  ADD COLUMN IF NOT EXISTS adaptation_response   JSONB,
  ADD COLUMN IF NOT EXISTS indicators            TEXT[]      NOT NULL DEFAULT '{}';

-- 1c. The old schema declared context_id as UUID NOT NULL. The learning
-- pipeline passes arbitrary strings (e.g. "path-1" in the demo seed and
-- nullable values when the reflection is global), so widen the type and
-- relax the NOT NULL. UUID values cast to TEXT lossless-ly.
DO $$
DECLARE
  v_col_type    TEXT;
  v_is_nullable TEXT;
BEGIN
  SELECT c.data_type, c.is_nullable
    INTO v_col_type, v_is_nullable
    FROM information_schema.columns c
   WHERE c.table_schema = 'public'
     AND c.table_name   = 'reflections'
     AND c.column_name  = 'context_id';

  IF v_col_type = 'uuid' THEN
    EXECUTE 'ALTER TABLE public.reflections
               ALTER COLUMN context_id TYPE TEXT USING context_id::text';
  END IF;

  IF v_is_nullable = 'NO' THEN
    EXECUTE 'ALTER TABLE public.reflections
               ALTER COLUMN context_id DROP NOT NULL';
  END IF;
END $$;

-- 1d. The old schema also had a CHECK on context_type with a fixed list.
-- We accept additional context_type values in the new code path, so drop
-- the constraint if it exists. (Constraint name follows the standard
-- Postgres "<table>_<column>_check" pattern.)
ALTER TABLE public.reflections
  DROP CONSTRAINT IF EXISTS reflections_context_type_check;

-- 1e. Indexes — safe to create after the columns above exist.
CREATE INDEX IF NOT EXISTS reflections_user_idx
  ON public.reflections(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reflections_reward_idx
  ON public.reflections(reward_signal DESC NULLS LAST);

ALTER TABLE public.reflections ENABLE ROW LEVEL SECURITY;
-- Service-role only (matches recommendation_memory + pattern_user_embeddings).

-- =============================================================================
-- 2. LEARNED PATTERNS  (replaces hardcoded coupled_events dict in the agent)
--
-- Every (trigger, outcome) pair is tracked across all users. The "correlation"
-- is a simple online estimate updated on every reflection. After enough data,
-- this REPLACES the agent's hand-written sleep_task / meal_energy / etc. table.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.learned_patterns (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger               TEXT        NOT NULL,
  outcome               TEXT        NOT NULL,
  -- Online stats
  co_occurrence_count   INT         NOT NULL DEFAULT 0,
  trigger_only_count    INT         NOT NULL DEFAULT 0,
  outcome_only_count    INT         NOT NULL DEFAULT 0,
  neither_count         INT         NOT NULL DEFAULT 0,
  total_observations    INT         NOT NULL DEFAULT 0,
  -- Derived (materialized for fast reads). P(outcome | trigger).
  correlation           REAL        NOT NULL DEFAULT 0.5,
  -- The agent's best current advice for this pattern. May start empty and
  -- get back-filled from the highest-reward reflections that hit this pair.
  recommendation        TEXT,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(trigger, outcome)
);
CREATE INDEX IF NOT EXISTS learned_patterns_correlation_idx
  ON public.learned_patterns(correlation DESC, total_observations DESC);

ALTER TABLE public.learned_patterns ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 3. PATTERN-USER FEEDBACK  (re-ranking signal for similar-user retrieval)
--
-- When we retrieve user B as similar to user A and that match leads to a good
-- (or bad) outcome, we log a signal. The find_similar_pattern_users RPC then
-- re-ranks: cosine_distance is the prior; this is the posterior correction.
-- Embeddings themselves stay frozen — we adapt the *retrieval policy*.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.pattern_user_feedback (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  query_user_id         UUID        NOT NULL,
  retrieved_user_id     UUID        NOT NULL,
  signal                REAL        NOT NULL DEFAULT 0,  -- running mean, in [-1, 1]
  sample_count          INT         NOT NULL DEFAULT 0,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(query_user_id, retrieved_user_id)
);
CREATE INDEX IF NOT EXISTS pattern_user_feedback_lookup_idx
  ON public.pattern_user_feedback(query_user_id, retrieved_user_id);

ALTER TABLE public.pattern_user_feedback ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 4. ADAPTATION OUTCOMES  (contextual bandit for adaptation_agent thresholds)
--
-- Records (rule, threshold) chosen by adaptation_agent, then the NEXT reflection
-- fills in next_reflection_reward. best_rule_threshold() picks the arm with the
-- highest mean reward — a simple greedy-mean contextual bandit, no ML libs.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.adaptation_outcomes (
  id                       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID        NOT NULL,
  reflection_id            UUID,
  rule_fired               TEXT        NOT NULL,
  threshold_used           REAL,
  -- Filled in by the NEXT reflection from this user.
  next_reflection_reward   REAL,
  outcome_resolved_at      TIMESTAMPTZ,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS adaptation_outcomes_open_idx
  ON public.adaptation_outcomes(user_id, created_at DESC)
  WHERE next_reflection_reward IS NULL;
CREATE INDEX IF NOT EXISTS adaptation_outcomes_bandit_idx
  ON public.adaptation_outcomes(rule_fired, threshold_used, next_reflection_reward)
  WHERE next_reflection_reward IS NOT NULL;

ALTER TABLE public.adaptation_outcomes ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 5. RPCs
-- =============================================================================

-- 5a. Replace the find_similar_pattern_users RPC with a version that re-ranks
-- by past feedback + success_rate. Same signature plus an optional
-- query_user_id (defaults NULL = no personalization).
CREATE OR REPLACE FUNCTION public.find_similar_pattern_users(
  query_embedding   VECTOR(1536),
  match_threshold   FLOAT  DEFAULT 0.7,
  match_count       INT    DEFAULT 10,
  barriers_filter   TEXT[] DEFAULT NULL,
  query_user_id     UUID   DEFAULT NULL
)
RETURNS TABLE (
  user_id         UUID,
  similarity      FLOAT,
  barriers        TEXT[],
  goals           TEXT[],
  success_rate    REAL,
  journey         TEXT,
  motivation_type TEXT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT
    p.user_id,
    -- Combined score = cosine similarity
    --                + small bias toward users who actually succeeded
    --                + personalized feedback bonus (zero if no history)
    (1 - (p.embedding <=> query_embedding))
      + 0.10 * COALESCE(p.success_rate, 0.5)
      + COALESCE(
          (SELECT signal
             FROM public.pattern_user_feedback f
            WHERE f.query_user_id    = find_similar_pattern_users.query_user_id
              AND f.retrieved_user_id = p.user_id),
          0
        )
      AS similarity,
    p.barriers,
    p.goals,
    p.success_rate,
    p.journey,
    p.motivation_type
  FROM public.pattern_user_embeddings p
  WHERE 1 - (p.embedding <=> query_embedding) > match_threshold
    AND (barriers_filter IS NULL OR p.barriers && barriers_filter)
    AND (query_user_id IS NULL OR p.user_id <> query_user_id)
  ORDER BY similarity DESC
  LIMIT match_count;
$$;

-- 5b. Update co-occurrence counts for every (trigger, outcome) pair implied
-- by the indicators present in this reflection. Cartesian over indicators is
-- intentional and cheap (indicator lists are small, ~5-10).
CREATE OR REPLACE FUNCTION public.update_learned_patterns(
  present_indicators TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  t TEXT;
  o TEXT;
BEGIN
  IF present_indicators IS NULL OR array_length(present_indicators, 1) IS NULL THEN
    RETURN;
  END IF;

  -- Update co-occurrence for all ordered (trigger, outcome) pairs that BOTH appear.
  FOREACH t IN ARRAY present_indicators LOOP
    FOREACH o IN ARRAY present_indicators LOOP
      CONTINUE WHEN t = o;

      INSERT INTO public.learned_patterns (trigger, outcome,
        co_occurrence_count, total_observations, correlation, updated_at)
      VALUES (t, o, 1, 1, 1.0, NOW())
      ON CONFLICT (trigger, outcome) DO UPDATE
        SET co_occurrence_count = public.learned_patterns.co_occurrence_count + 1,
            total_observations  = public.learned_patterns.total_observations + 1,
            correlation         = (public.learned_patterns.co_occurrence_count + 1)::REAL
                                 / NULLIF(public.learned_patterns.co_occurrence_count
                                          + public.learned_patterns.trigger_only_count + 1, 0),
            updated_at = NOW();
    END LOOP;
  END LOOP;

  -- Update trigger-only count for every (trigger, outcome) where trigger
  -- appeared but outcome did not. We only touch pairs we've already seen at
  -- least once, otherwise we'd insert N^2 zero rows for every possible
  -- indicator. This means correlations stabilize once a pair has co-occurred
  -- at least once — good enough for the bandit and very cheap.
  UPDATE public.learned_patterns lp
     SET trigger_only_count = lp.trigger_only_count + 1,
         total_observations = lp.total_observations + 1,
         correlation        = lp.co_occurrence_count::REAL
                             / NULLIF(lp.co_occurrence_count + lp.trigger_only_count + 1, 0),
         updated_at = NOW()
   WHERE lp.trigger = ANY (present_indicators)
     AND NOT (lp.outcome = ANY (present_indicators));
END;
$$;

-- 5c. Return the top learned (trigger, outcome) correlations. The agent reads
-- this in addition to its hardcoded dict — over time, the learned set wins.
CREATE OR REPLACE FUNCTION public.get_top_learned_patterns(
  min_observations INT  DEFAULT 5,
  min_correlation  REAL DEFAULT 0.5,
  max_results      INT  DEFAULT 50
)
RETURNS TABLE (
  trigger         TEXT,
  outcome         TEXT,
  correlation     REAL,
  observations    INT,
  recommendation  TEXT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT trigger, outcome, correlation, total_observations, recommendation
  FROM public.learned_patterns
  WHERE total_observations >= min_observations
    AND correlation         >= min_correlation
  ORDER BY correlation DESC, total_observations DESC
  LIMIT max_results;
$$;

-- 5d. Close the bandit loop for a user: when a new reflection comes in,
-- attribute its reward to the most recent unresolved adaptation(s) for that
-- user (within a 14-day attribution window).
CREATE OR REPLACE FUNCTION public.close_adaptation_loop(
  user_id_in UUID,
  reward_in  REAL
)
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  affected INT;
BEGIN
  UPDATE public.adaptation_outcomes
     SET next_reflection_reward = reward_in,
         outcome_resolved_at    = NOW()
   WHERE user_id = user_id_in
     AND next_reflection_reward IS NULL
     AND created_at > NOW() - INTERVAL '14 days';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

-- 5e. Greedy-mean bandit: pick the threshold value that has produced the
-- highest mean reward for this rule, requiring a minimum sample count. Falls
-- back to the caller-provided default when there isn't enough data yet.
CREATE OR REPLACE FUNCTION public.best_rule_threshold(
  rule_name         TEXT,
  default_threshold REAL,
  min_samples       INT DEFAULT 3
)
RETURNS REAL
LANGUAGE SQL
STABLE
AS $$
  SELECT COALESCE(
    (SELECT threshold_used
       FROM public.adaptation_outcomes
      WHERE rule_fired = rule_name
        AND next_reflection_reward IS NOT NULL
        AND threshold_used IS NOT NULL
      GROUP BY threshold_used
      HAVING COUNT(*) >= min_samples
      ORDER BY AVG(next_reflection_reward) DESC
      LIMIT 1),
    default_threshold
  );
$$;

-- 5f. Retrieve high-reward past reflections matching a set of barriers, to
-- be injected as few-shot examples into the adaptation_agent's LLM prompt.
-- This is the "in-context RLHF" piece: the foundation model behaves better
-- because the prompt it sees has been progressively conditioned on what
-- worked for past users.
CREATE OR REPLACE FUNCTION public.get_success_examples(
  barriers_filter TEXT[],
  max_results     INT DEFAULT 3
)
RETURNS TABLE (
  reward_signal      REAL,
  sentiment_label    TEXT,
  context_type       TEXT,
  reflection_summary TEXT,
  adaptation_summary TEXT,
  created_at         TIMESTAMPTZ
)
LANGUAGE SQL
STABLE
AS $$
  WITH user_barriers AS (
    SELECT user_id, barriers FROM public.pattern_user_embeddings
  )
  SELECT
    r.reward_signal,
    r.sentiment_label,
    r.context_type,
    LEFT(COALESCE(r.free_form_text, ''), 280)                  AS reflection_summary,
    LEFT(COALESCE(r.adaptation_response->>'explanation', ''), 280) AS adaptation_summary,
    r.created_at
  FROM public.reflections r
  LEFT JOIN user_barriers ub USING (user_id)
  WHERE r.reward_signal IS NOT NULL
    AND r.reward_signal >= 0.3
    AND (barriers_filter IS NULL
         OR ub.barriers IS NULL
         OR ub.barriers && barriers_filter)
  ORDER BY r.reward_signal DESC, r.created_at DESC
  LIMIT max_results;
$$;


-- ==========================================================================
-- STEP 02 — backend/database/migrations/2026_pattern_user_embeddings.sql
-- ==========================================================================

-- Pattern Recognition Agent: vector store for "learn from people who came before you"
--
-- Replaces the previous Pinecone integration. The Python backend's
-- PatternRecognitionAgent generates 1536-dim OpenAI embeddings
-- (text-embedding-ada-002) from each user's profile + barriers + goals and
-- stores them here so future onboarding runs can do top-K similarity search
-- against past users' journeys.
--
-- This table is intentionally separate from `user_embeddings`:
--   - `user_embeddings` (servicehub-mvp) is 384-dim and powers resource matching
--   - `pattern_user_embeddings` (this file) is 1536-dim and powers similar-user
--     pattern discovery in the multi-agent path-planning flow
--
-- Run this once in the Supabase SQL editor.

-- 1. Make sure pgvector is enabled (no-op if already enabled by servicehub schema)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Table
CREATE TABLE IF NOT EXISTS public.pattern_user_embeddings (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        NOT NULL UNIQUE,
  embedding        VECTOR(1536) NOT NULL,
  barriers         TEXT[]      NOT NULL DEFAULT '{}',
  goals            TEXT[]      NOT NULL DEFAULT '{}',
  success_rate     REAL        NOT NULL DEFAULT 0.5,
  journey          TEXT        NOT NULL DEFAULT '',
  motivation_type  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. RLS: backend writes use the service-role key, so RLS stays enabled with
-- no policies. This matches `recommendation_memory` and blocks anon access.
ALTER TABLE public.pattern_user_embeddings ENABLE ROW LEVEL SECURITY;

-- 4. Cosine-similarity index. ivfflat needs data to build well; if the table
-- is empty when you run this it will still create but won't be useful until
-- you have a few hundred rows. Re-run REINDEX later if needed.
CREATE INDEX IF NOT EXISTS pattern_user_embeddings_embedding_idx
  ON public.pattern_user_embeddings
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

-- 5. RPC: top-K similar users with optional barrier filtering.
-- `barriers_filter` semantic: array overlap (`&&`) — return users that share
-- AT LEAST ONE barrier with the query. Pass NULL to disable the filter.
CREATE OR REPLACE FUNCTION public.find_similar_pattern_users(
  query_embedding   VECTOR(1536),
  match_threshold   FLOAT  DEFAULT 0.7,
  match_count       INT    DEFAULT 10,
  barriers_filter   TEXT[] DEFAULT NULL
)
RETURNS TABLE (
  user_id         UUID,
  similarity      FLOAT,
  barriers        TEXT[],
  goals           TEXT[],
  success_rate    REAL,
  journey         TEXT,
  motivation_type TEXT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT
    p.user_id,
    1 - (p.embedding <=> query_embedding) AS similarity,
    p.barriers,
    p.goals,
    p.success_rate,
    p.journey,
    p.motivation_type
  FROM public.pattern_user_embeddings p
  WHERE 1 - (p.embedding <=> query_embedding) > match_threshold
    AND (barriers_filter IS NULL OR p.barriers && barriers_filter)
  ORDER BY p.embedding <=> query_embedding
  LIMIT match_count;
$$;


-- ==========================================================================
-- STEP 03 — backend/database/migrations/2026_universal_agent_learning.sql
-- ==========================================================================

-- Universal agent learning loop: add a per-(agent, context) reward signal so
-- EVERY agent in goal-planning gets measurably better with each reflection,
-- without fine-tuning the foundation model.
--
-- This sits on top of 2026_reflection_learning.sql:
--   * That migration covered the reflection_analysis_agent (learned_patterns)
--     and the adaptation_agent (adaptation_outcomes bandit) + few-shot.
--   * This migration covers the remaining three goal-planning agents
--     (path_planning, tool_recommendation, calendar_optimization), wires up
--     the missing writer for pattern_user_feedback (used by
--     pattern_recognition_agent), and adds a shared "what did we last show
--     the user?" snapshot table so the reflection route can attribute
--     reward back to the right agent.
--   * The ServiceHub recommendation agent also reads from
--     `tool_outcomes` (resource-level reward), so the same writers
--     close the loop on the resource hub too.
--
-- Idempotent. Run AFTER 2026_reflection_learning.sql.

-- =============================================================================
-- 1. USER LATEST CONTEXT  (attribution snapshot)
--
-- Whenever we generate a path, we snapshot exactly what we produced so the
-- NEXT reflection can attribute its reward to the right (path shape, tool
-- set, schedule buckets, retrieved similar users). One row per user — we
-- overwrite on each new generation.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.user_latest_context (
  user_id              UUID        PRIMARY KEY,
  profile_signature    TEXT,
  milestone_count      INT,
  est_days_avg         REAL,
  recommended_tool_ids TEXT[]      NOT NULL DEFAULT '{}',
  scheduled_buckets    TEXT[]      NOT NULL DEFAULT '{}',
  retrieved_user_ids   UUID[]      NOT NULL DEFAULT '{}',
  barriers             TEXT[]      NOT NULL DEFAULT '{}',
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.user_latest_context ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 2. PATH PLANNING OUTCOMES
--
-- Aggregates: for a given (profile_signature) — i.e. a stable hash of
-- (barriers + goal categories) — what is the mean reward of paths with
-- N milestones and average estimated duration D? Path planner reads this
-- to pick a starting shape that has historically produced good outcomes.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.path_planning_outcomes (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_signature  TEXT        NOT NULL,
  milestone_count    INT         NOT NULL,
  est_days_avg       REAL,
  reward_sum         REAL        NOT NULL DEFAULT 0,
  reward_count       INT         NOT NULL DEFAULT 0,
  reward_avg         REAL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(profile_signature, milestone_count)
);
CREATE INDEX IF NOT EXISTS path_planning_outcomes_lookup
  ON public.path_planning_outcomes(profile_signature, reward_avg DESC NULLS LAST);

ALTER TABLE public.path_planning_outcomes ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 3. TOOL / RESOURCE OUTCOMES
--
-- Per (tool_id, barrier) cell: how much reward did showing this tool produce
-- for users with this barrier? Both goal-planning's tool_recommendation_agent
-- and ServiceHub's recommendation-agent scorer read from this.
--
-- We key by (tool_id, barrier) instead of (tool_id, barrier_combination)
-- so we get useful aggregates with small sample sizes early on.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.tool_outcomes (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id         TEXT        NOT NULL,
  barrier         TEXT        NOT NULL DEFAULT 'general',
  reward_sum      REAL        NOT NULL DEFAULT 0,
  reward_count    INT         NOT NULL DEFAULT 0,
  reward_avg      REAL,
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tool_id, barrier)
);
CREATE INDEX IF NOT EXISTS tool_outcomes_barrier_idx
  ON public.tool_outcomes(barrier, reward_avg DESC NULLS LAST);

ALTER TABLE public.tool_outcomes ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 4. CALENDAR OUTCOMES
--
-- Per (user_id, time_bucket): mean reward when this user was scheduled in
-- this slot. Buckets are short strings the calendar agent emits, e.g.
-- 'morning_focus', 'late_morning_focus', 'afternoon_easy', 'evening_recovery'.
-- Calendar agent reads top buckets per user and biases scheduling toward them.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.calendar_outcomes (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL,
  time_bucket   TEXT        NOT NULL,
  reward_sum    REAL        NOT NULL DEFAULT 0,
  reward_count  INT         NOT NULL DEFAULT 0,
  reward_avg    REAL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, time_bucket)
);
CREATE INDEX IF NOT EXISTS calendar_outcomes_user_idx
  ON public.calendar_outcomes(user_id, reward_avg DESC NULLS LAST);

ALTER TABLE public.calendar_outcomes ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 5. RPCs
-- =============================================================================

-- 5a. Snapshot the latest generation context for a user. Called from the
-- orchestrator each time a fresh path is generated.
CREATE OR REPLACE FUNCTION public.snapshot_user_context(
  user_id_in              UUID,
  profile_signature_in    TEXT,
  milestone_count_in      INT,
  est_days_avg_in         REAL,
  recommended_tool_ids_in TEXT[],
  scheduled_buckets_in    TEXT[],
  retrieved_user_ids_in   UUID[],
  barriers_in             TEXT[]
)
RETURNS VOID
LANGUAGE SQL
AS $$
  INSERT INTO public.user_latest_context AS ulc (
    user_id, profile_signature, milestone_count, est_days_avg,
    recommended_tool_ids, scheduled_buckets, retrieved_user_ids,
    barriers, updated_at
  )
  VALUES (
    user_id_in, profile_signature_in, milestone_count_in, est_days_avg_in,
    COALESCE(recommended_tool_ids_in, '{}'),
    COALESCE(scheduled_buckets_in, '{}'),
    COALESCE(retrieved_user_ids_in, '{}'),
    COALESCE(barriers_in, '{}'),
    NOW()
  )
  ON CONFLICT (user_id) DO UPDATE
    SET profile_signature    = EXCLUDED.profile_signature,
        milestone_count      = EXCLUDED.milestone_count,
        est_days_avg         = EXCLUDED.est_days_avg,
        recommended_tool_ids = EXCLUDED.recommended_tool_ids,
        scheduled_buckets    = EXCLUDED.scheduled_buckets,
        retrieved_user_ids   = EXCLUDED.retrieved_user_ids,
        barriers             = EXCLUDED.barriers,
        updated_at           = NOW();
$$;

-- 5b. Best path shape for a given profile signature. Returns the
-- (milestone_count, est_days_avg) that maximizes reward_avg over a minimum
-- sample size. NULL row when there isn't enough data — caller falls back.
CREATE OR REPLACE FUNCTION public.get_best_path_shape(
  profile_signature_in TEXT,
  min_samples          INT DEFAULT 3
)
RETURNS TABLE (
  milestone_count INT,
  est_days_avg    REAL,
  reward_avg      REAL,
  sample_count    INT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT milestone_count, est_days_avg, reward_avg, reward_count
  FROM public.path_planning_outcomes
  WHERE profile_signature = profile_signature_in
    AND reward_count      >= min_samples
  ORDER BY reward_avg DESC NULLS LAST, reward_count DESC
  LIMIT 1;
$$;

-- 5c. Update path outcomes with a fresh reward for a (signature, count) cell.
CREATE OR REPLACE FUNCTION public.record_path_outcome(
  profile_signature_in TEXT,
  milestone_count_in   INT,
  est_days_avg_in      REAL,
  reward_in            REAL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.path_planning_outcomes AS p (
    profile_signature, milestone_count, est_days_avg,
    reward_sum, reward_count, reward_avg, updated_at
  )
  VALUES (
    profile_signature_in, milestone_count_in, est_days_avg_in,
    reward_in, 1, reward_in, NOW()
  )
  ON CONFLICT (profile_signature, milestone_count) DO UPDATE
    SET reward_sum   = p.reward_sum + reward_in,
        reward_count = p.reward_count + 1,
        reward_avg   = (p.reward_sum + reward_in) / NULLIF(p.reward_count + 1, 0),
        est_days_avg = COALESCE(
                         (COALESCE(p.est_days_avg, 0) * p.reward_count + COALESCE(est_days_avg_in, 0))
                         / NULLIF(p.reward_count + 1, 0),
                         p.est_days_avg
                       ),
        updated_at   = NOW();
END;
$$;

-- 5d. Update tool outcomes for a list of tools, optionally per barrier.
-- Attributes the reward equally across every (tool, barrier) cell.
CREATE OR REPLACE FUNCTION public.record_tool_outcomes(
  tool_ids_in TEXT[],
  barriers_in TEXT[],
  reward_in   REAL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  tid TEXT;
  bar TEXT;
  bars TEXT[];
BEGIN
  IF tool_ids_in IS NULL OR array_length(tool_ids_in, 1) IS NULL THEN
    RETURN;
  END IF;

  bars := COALESCE(NULLIF(barriers_in, '{}'), ARRAY['general']);

  FOREACH tid IN ARRAY tool_ids_in LOOP
    FOREACH bar IN ARRAY bars LOOP
      INSERT INTO public.tool_outcomes AS t (
        tool_id, barrier, reward_sum, reward_count, reward_avg, last_seen_at
      )
      VALUES (tid, bar, reward_in, 1, reward_in, NOW())
      ON CONFLICT (tool_id, barrier) DO UPDATE
        SET reward_sum   = t.reward_sum + reward_in,
            reward_count = t.reward_count + 1,
            reward_avg   = (t.reward_sum + reward_in) / NULLIF(t.reward_count + 1, 0),
            last_seen_at = NOW();
    END LOOP;
  END LOOP;
END;
$$;

-- 5e. Read per-(tool, barrier) learned reward scores. Returns the best
-- reward_avg across the given barriers for each tool. Used by both
-- goal-planning tool_recommendation_agent and ServiceHub scorer.
CREATE OR REPLACE FUNCTION public.get_tool_outcome_scores(
  barriers_in  TEXT[],
  min_samples  INT DEFAULT 2
)
RETURNS TABLE (
  tool_id      TEXT,
  reward_avg   REAL,
  sample_count INT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT tool_id,
         MAX(reward_avg)              AS reward_avg,
         SUM(reward_count)::INT       AS sample_count
  FROM public.tool_outcomes
  WHERE (barriers_in IS NULL OR barrier = ANY (barriers_in) OR barrier = 'general')
    AND reward_count >= min_samples
  GROUP BY tool_id
  ORDER BY MAX(reward_avg) DESC NULLS LAST;
$$;

-- 5f. Record calendar bucket outcomes for a user.
CREATE OR REPLACE FUNCTION public.record_calendar_outcomes(
  user_id_in     UUID,
  time_buckets_in TEXT[],
  reward_in      REAL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  bucket TEXT;
BEGIN
  IF time_buckets_in IS NULL OR array_length(time_buckets_in, 1) IS NULL THEN
    RETURN;
  END IF;

  FOREACH bucket IN ARRAY time_buckets_in LOOP
    INSERT INTO public.calendar_outcomes AS c (
      user_id, time_bucket, reward_sum, reward_count, reward_avg, updated_at
    )
    VALUES (user_id_in, bucket, reward_in, 1, reward_in, NOW())
    ON CONFLICT (user_id, time_bucket) DO UPDATE
      SET reward_sum   = c.reward_sum + reward_in,
          reward_count = c.reward_count + 1,
          reward_avg   = (c.reward_sum + reward_in) / NULLIF(c.reward_count + 1, 0),
          updated_at   = NOW();
  END LOOP;
END;
$$;

-- 5g. Per-user top calendar buckets (the ones with highest learned reward).
CREATE OR REPLACE FUNCTION public.get_user_calendar_preferences(
  user_id_in  UUID,
  min_samples INT DEFAULT 2,
  max_results INT DEFAULT 5
)
RETURNS TABLE (
  time_bucket  TEXT,
  reward_avg   REAL,
  sample_count INT
)
LANGUAGE SQL
STABLE
AS $$
  SELECT time_bucket, reward_avg, reward_count
  FROM public.calendar_outcomes
  WHERE user_id      = user_id_in
    AND reward_count >= min_samples
  ORDER BY reward_avg DESC NULLS LAST, reward_count DESC
  LIMIT max_results;
$$;

-- 5h. Update pattern_user_feedback with an EMA toward the reward signal.
-- This is the missing writer for the pattern_recognition_agent loop. Table
-- already exists in 2026_reflection_learning.sql.
CREATE OR REPLACE FUNCTION public.record_pattern_user_feedback(
  query_user_id_in       UUID,
  retrieved_user_ids_in  UUID[],
  reward_in              REAL,
  alpha_in               REAL DEFAULT 0.3
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  rid UUID;
BEGIN
  IF retrieved_user_ids_in IS NULL OR array_length(retrieved_user_ids_in, 1) IS NULL THEN
    RETURN;
  END IF;

  FOREACH rid IN ARRAY retrieved_user_ids_in LOOP
    INSERT INTO public.pattern_user_feedback AS f (
      query_user_id, retrieved_user_id, signal, sample_count, updated_at
    )
    VALUES (query_user_id_in, rid, reward_in, 1, NOW())
    ON CONFLICT (query_user_id, retrieved_user_id) DO UPDATE
      SET signal       = ((1 - alpha_in) * f.signal) + (alpha_in * reward_in),
          sample_count = f.sample_count + 1,
          updated_at   = NOW();
  END LOOP;
END;
$$;

-- 5i. Convenience read for the snapshot, so reflection route gets all
-- attribution targets in one round-trip.
CREATE OR REPLACE FUNCTION public.get_user_latest_context(
  user_id_in UUID
)
RETURNS TABLE (
  profile_signature    TEXT,
  milestone_count      INT,
  est_days_avg         REAL,
  recommended_tool_ids TEXT[],
  scheduled_buckets    TEXT[],
  retrieved_user_ids   UUID[],
  barriers             TEXT[]
)
LANGUAGE SQL
STABLE
AS $$
  SELECT profile_signature, milestone_count, est_days_avg,
         recommended_tool_ids, scheduled_buckets, retrieved_user_ids, barriers
  FROM public.user_latest_context
  WHERE user_id = user_id_in;
$$;


-- ==========================================================================
-- STEP 04 — backend/database/migrations/2026_path_models.sql
-- ==========================================================================

-- Community-contributed Path Market models.
--
-- Layer 3 of the Path Market: named path models inside a Life Category. Seed
-- "Foundations" models live in code; these are user-submitted ones (e.g. a
-- "Model Madhu"). Run once against the shared Supabase project. Idempotent.

CREATE TABLE IF NOT EXISTS public.path_models (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_key   TEXT NOT NULL,                 -- Life Category (e.g. 'med-sci')
  name           TEXT NOT NULL,                 -- unique-ish model name
  contributor    TEXT,                          -- display credit
  contributor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  description    TEXT NOT NULL,                 -- short: how this path differs
  seed_goals     JSONB NOT NULL DEFAULT '[]',   -- string[]
  status         TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS path_models_category_idx ON public.path_models (category_key);
CREATE INDEX IF NOT EXISTS path_models_status_idx   ON public.path_models (status);
CREATE INDEX IF NOT EXISTS path_models_owner_idx    ON public.path_models (contributor_id);

ALTER TABLE public.path_models ENABLE ROW LEVEL SECURITY;

-- Everyone can read APPROVED models.
DROP POLICY IF EXISTS "path_models_read_approved" ON public.path_models;
CREATE POLICY "path_models_read_approved" ON public.path_models
  FOR SELECT USING (status = 'approved');

-- A contributor can read their OWN submissions (any status).
DROP POLICY IF EXISTS "path_models_read_own" ON public.path_models;
CREATE POLICY "path_models_read_own" ON public.path_models
  FOR SELECT USING (auth.uid() = contributor_id);

-- A signed-in user can submit a model as themselves, only as 'pending'.
DROP POLICY IF EXISTS "path_models_insert_own" ON public.path_models;
CREATE POLICY "path_models_insert_own" ON public.path_models
  FOR INSERT WITH CHECK (auth.uid() = contributor_id AND status = 'pending');

-- Approval/rejection is done by the service-role admin API (bypasses RLS), so
-- no UPDATE policy for anon/auth roles.


-- ==========================================================================
-- STEP 05 — backend/database/migrations/2026_path_categories.sql
-- ==========================================================================

-- Path Market life categories — moved out of hardcoded page.tsx into editable
-- DB rows (Odosa: "can we not make anything here hardcoded"). The page now
-- fetches these instead of shipping them in code; community path_models still
-- merge on top by category_key. `icon` is a Lucide icon NAME mapped to a
-- component client-side (we can't store a component). Idempotent: safe to run
-- repeatedly; the seed uses ON CONFLICT DO NOTHING so edits in the DB stick.

CREATE TABLE IF NOT EXISTS public.path_categories (
  key                     TEXT PRIMARY KEY,
  title                   TEXT NOT NULL,
  blurb                   TEXT NOT NULL,
  icon                    TEXT NOT NULL DEFAULT 'Sparkles',
  tint                    TEXT NOT NULL DEFAULT 'from-slate-50 to-white border-slate-200',
  icon_tint               TEXT NOT NULL DEFAULT 'bg-slate-100 text-slate-600',
  focus_category          TEXT NOT NULL DEFAULT 'other',
  examples                JSONB NOT NULL DEFAULT '[]',
  foundations_description TEXT,
  foundations_seed_goals  JSONB NOT NULL DEFAULT '[]',
  foundations_status      TEXT NOT NULL DEFAULT 'live',   -- 'live' | 'coming'
  sort_order              INTEGER NOT NULL DEFAULT 0,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS path_categories_sort_idx ON public.path_categories (sort_order);

ALTER TABLE public.path_categories ENABLE ROW LEVEL SECURITY;

-- Categories are a public browse taxonomy: readable by everyone. Editing is
-- done via the service-role admin path (bypasses RLS), so no write policy here.
DROP POLICY IF EXISTS path_categories_read ON public.path_categories;
CREATE POLICY path_categories_read ON public.path_categories
  FOR SELECT USING (true);

-- ---- Seed the current 8 categories as editable data (not code) --------------
INSERT INTO public.path_categories
  (key, title, blurb, icon, tint, icon_tint, focus_category, examples, foundations_description, foundations_seed_goals, foundations_status, sort_order)
VALUES
  ('med-sci', 'Medicine & Science',
   'Pursue a path in healthcare, research, or the sciences with accommodations built in.',
   'Stethoscope', 'from-sky-50 to-white border-sky-200', 'bg-sky-100 text-sky-600', 'education',
   '["Pre-med prerequisites","Research assistant roles","Lab / clinical skills","Grad-school applications"]',
   'The general route into science/medicine — prerequisites, research, and applications.',
   '["Get into a science/medicine program","Build research experience"]', 'live', 1),

  ('living', 'Independent Living',
   'Build the skills and supports to live on your own terms — home, money, and daily routines.',
   'Home', 'from-emerald-50 to-white border-emerald-200', 'bg-emerald-100 text-emerald-600', 'other',
   '["Budgeting & finances","Housing & tenancy","Meal planning & cooking","Daily-living routines"]',
   'A grounded start on money, housing, and daily routines for living independently.',
   '["Live independently","Manage my own budget"]', 'live', 2),

  ('career', 'Career & Workplace',
   'Land and thrive in a job that fits you — including disclosure and accommodations.',
   'Briefcase', 'from-amber-50 to-white border-amber-200', 'bg-amber-100 text-amber-600', 'career',
   '["Resume & interviews","Accommodation requests","Workplace social norms","Career growth"]',
   'Find work that fits, request accommodations, and grow — the general path.',
   '["Get a fulfilling job","Request workplace accommodations"]', 'live', 3),

  ('education', 'Education',
   'Navigate school, college, or trade programs with the right supports at each step.',
   'GraduationCap', 'from-indigo-50 to-white border-indigo-200', 'bg-indigo-100 text-indigo-600', 'education',
   '["Accommodations at school","Study strategies","Applications & funding","Graduation planning"]',
   'Get set up with accommodations and study supports through to graduation.',
   '["Graduate from my program","Set up school accommodations"]', 'live', 4),

  ('health', 'Health & Wellness',
   'Support your physical and mental health with routines, care, and self-advocacy.',
   'HeartPulse', 'from-rose-50 to-white border-rose-200', 'bg-rose-100 text-rose-600', 'health',
   '["Finding the right care","Managing appointments","Wellness routines","Self-advocacy in healthcare"]',
   'Build wellness routines and find care that works — the general path.',
   '["Build a wellness routine","Find supportive healthcare"]', 'live', 5),

  ('relationships', 'Relationships & Community',
   'Build and keep meaningful connections — friends, family, and community.',
   'Users', 'from-purple-50 to-white border-purple-200', 'bg-purple-100 text-purple-600', 'relationships',
   '["Making friends","Communication skills","Joining communities","Navigating family"]',
   'Grow a support network and communication skills at your own pace.',
   '["Build a support network","Improve my communication"]', 'live', 6),

  ('creative', 'Creative & Hobbies',
   'Turn interests into skills or income — art, music, making, and more.',
   'Palette', 'from-fuchsia-50 to-white border-fuchsia-200', 'bg-fuchsia-100 text-fuchsia-600', 'other',
   '["Develop a craft","Share your work","Find creative community","Monetize a hobby"]',
   'Grow a creative skill and share it — the general path.',
   '["Grow a creative skill"]', 'coming', 7),

  ('travel', 'Travel & Independence',
   'Plan sensory-aware travel and build confidence getting around.',
   'Plane', 'from-cyan-50 to-white border-cyan-200', 'bg-cyan-100 text-cyan-600', 'other',
   '["Sensory-friendly trip planning","Public transit confidence","Travel checklists","Accessible destinations"]',
   'Plan sensory-aware travel and build transit confidence.',
   '["Plan a trip","Get comfortable with transit"]', 'coming', 8)
ON CONFLICT (key) DO NOTHING;


-- ==========================================================================
-- STEP 06 — backend/database/migrations/2026_family_accounts.sql
-- ==========================================================================

-- Family accounts: 18+ gate + parent/guardian → child supervision (the paid tier)
--
-- Run once against the shared Supabase project. Idempotent (IF NOT EXISTS).
--
-- Model:
--   * profiles.date_of_birth  — set at signup; drives the 18+ self-signup gate.
--   * profiles.plan           — billing stub: 'free' | 'family'.
--   * profiles.managed_by_guardian — true for child accounts a parent created.
--   * guardianships           — parent (guardian_id) supervises child (child_id).
--
-- Access model: the supervision API verifies the guardianship server-side and
-- reads the child's rows with the service-role client, so we don't need
-- cross-table RLS on user_paths / race_progress. RLS below only protects the
-- guardianships table itself.

-- 1. Profile columns -------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free'
    CHECK (plan IN ('free', 'family')),
  ADD COLUMN IF NOT EXISTS managed_by_guardian BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Guardianships ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guardianships (
  guardian_id  UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  child_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL DEFAULT 'parent',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guardian_id, child_id),
  CHECK (guardian_id <> child_id)
);

CREATE INDEX IF NOT EXISTS guardianships_child_idx  ON public.guardianships (child_id);
CREATE INDEX IF NOT EXISTS guardianships_guardian_idx ON public.guardianships (guardian_id);

-- 3. RLS on guardianships (a user sees rows where they are guardian OR child).
ALTER TABLE public.guardianships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "guardianships_select_own" ON public.guardianships;
CREATE POLICY "guardianships_select_own" ON public.guardianships
  FOR SELECT USING (auth.uid() = guardian_id OR auth.uid() = child_id);

-- Writes go through the service-role API (age/consent checks live there), so no
-- INSERT/UPDATE/DELETE policies for anon/auth roles — service_role bypasses RLS.


-- ==========================================================================
-- STEP 07 — backend/database/migrations/2026_collab_groups.sql
-- ==========================================================================

-- ============================================================================
-- Collab Groups (Hare World) — real, persisted groups.
--
-- The Create Group modal existed but was a dummy: uncontrolled inputs and a
-- button that only closed the dialog. Groups lived in local useState and
-- vanished on refresh. This gives them a home.
--
-- Model: a group has ONE leader (who sets the rules) and many members.
-- Public groups are searchable; private groups need a join code.
--
-- Idempotent. Run once against the shared Supabase project.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.collab_groups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  -- Matches the collabTypes list in the UI (study, project, fitness, …).
  type        TEXT NOT NULL,
  -- The leader's rules for the group, shown to members.
  rules       TEXT,
  is_public   BOOLEAN NOT NULL DEFAULT TRUE,
  -- Short human-shareable code. Only meaningful for private groups.
  join_code   TEXT UNIQUE,
  leader_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS collab_groups_type_idx   ON public.collab_groups (type);
CREATE INDEX IF NOT EXISTS collab_groups_public_idx ON public.collab_groups (is_public);
CREATE INDEX IF NOT EXISTS collab_groups_leader_idx ON public.collab_groups (leader_id);

CREATE TABLE IF NOT EXISTS public.collab_group_members (
  group_id  UUID NOT NULL REFERENCES public.collab_groups(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'leader')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS collab_group_members_user_idx ON public.collab_group_members (user_id);

-- ---- RLS ---------------------------------------------------------------------
ALTER TABLE public.collab_groups        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collab_group_members ENABLE ROW LEVEL SECURITY;

-- Public groups are discoverable by everyone. Private groups are visible only
-- to their members (finding one otherwise requires the code, checked serverside).
DROP POLICY IF EXISTS collab_groups_read ON public.collab_groups;
CREATE POLICY collab_groups_read ON public.collab_groups
  FOR SELECT USING (
    is_public
    OR leader_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.collab_group_members m
       WHERE m.group_id = collab_groups.id AND m.user_id = auth.uid()
    )
  );

-- You can see membership rows for groups you're in.
DROP POLICY IF EXISTS collab_group_members_read ON public.collab_group_members;
CREATE POLICY collab_group_members_read ON public.collab_group_members
  FOR SELECT USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.collab_group_members m
       WHERE m.group_id = collab_group_members.group_id AND m.user_id = auth.uid()
    )
  );

-- Create / join / leave go through the service-role API where the code check
-- and leader rules are enforced, so no INSERT/UPDATE policies here.

COMMENT ON TABLE public.collab_groups IS
  'Hare World collab groups. One leader sets the rules; public groups are searchable, private ones need join_code.';


-- ==========================================================================
-- STEP 08 — servicehub-mvp/scripts/2026_servicehub_agent_learning.sql
-- ==========================================================================

-- ServiceHub: universal agent learning loop for the four remaining agents
-- (pattern, validation, synthesis, orchestrator).
--
-- The recommendation-agent already learns via the shared `tool_outcomes`
-- table from 2026_universal_agent_learning.sql. This migration closes the
-- same bandit loop for the other four ServiceHub agents, all sharing one
-- pair of tables + one attribution RPC so adding a future agent is a
-- two-line change instead of a new schema.
--
-- Architecture
-- ============
--   1. servicehub_agent_decisions  — append-only trace. Every time one of
--      the four agents makes a decision that touches a (user, resource),
--      one row is written. Decision_key is an agent-specific stable string
--      so we can aggregate later.
--
--   2. servicehub_agent_outcomes   — running aggregate keyed by
--      (agent_name, decision_key). Stores reward_sum + reward_count so we
--      can compute reward_avg on read.
--
--   3. attribute_servicehub_reward(user, resource, reward, window_days)
--      RPC — called from the rating route when a user rates a resource.
--      Broadcasts the reward to all in-window decisions on (user, resource)
--      across all four agents, in one round-trip.
--
--   4. get_servicehub_agent_scores(agent_name, decision_keys[]) RPC —
--      read helper. Each agent passes its candidate decision_keys; we
--      return reward_avg per key. Agent uses those to re-rank/bias
--      whatever it was about to do.
--
-- Idempotent. Safe to run multiple times. Run in the Supabase SQL editor.

-- =============================================================================
-- 1. DECISION TRACE  (append-only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.servicehub_agent_decisions (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       UUID,
    resource_id   UUID,
    agent_name    TEXT NOT NULL,
    decision_key  TEXT NOT NULL,
    confidence    REAL,
    decided_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS servicehub_agent_decisions_attribution_idx
    ON public.servicehub_agent_decisions(user_id, resource_id, decided_at DESC);

CREATE INDEX IF NOT EXISTS servicehub_agent_decisions_agent_idx
    ON public.servicehub_agent_decisions(agent_name, decision_key);

CREATE INDEX IF NOT EXISTS servicehub_agent_decisions_decided_at_idx
    ON public.servicehub_agent_decisions(decided_at);

ALTER TABLE public.servicehub_agent_decisions ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.servicehub_agent_decisions IS
    'Append-only trace of (agent, decision_key) made for a (user, resource). Closed by attribute_servicehub_reward when a rating arrives.';

-- =============================================================================
-- 2. RUNNING AGGREGATE  (the actual bandit table)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.servicehub_agent_outcomes (
    agent_name    TEXT NOT NULL,
    decision_key  TEXT NOT NULL,
    reward_sum    REAL NOT NULL DEFAULT 0,
    reward_count  INT  NOT NULL DEFAULT 0,
    last_seen     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (agent_name, decision_key)
);

CREATE INDEX IF NOT EXISTS servicehub_agent_outcomes_lookup_idx
    ON public.servicehub_agent_outcomes(agent_name, reward_count DESC);

ALTER TABLE public.servicehub_agent_outcomes ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.servicehub_agent_outcomes IS
    'Per-(agent, decision_key) reward aggregate. reward_avg = reward_sum/reward_count when reward_count > 0.';

-- =============================================================================
-- 3. ATTRIBUTE A REWARD TO ALL IN-WINDOW DECISIONS  (write path)
--
-- Called from the ratings POST route. Given a (user, resource, reward),
-- find every decision row touching that pair within the lookback window
-- and update the aggregate. Returns the number of decisions credited so
-- the caller can log / monitor.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.attribute_servicehub_reward(
    p_user_id     UUID,
    p_resource_id UUID,
    p_reward      REAL,
    p_window_days INTEGER DEFAULT 30
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows_credited INTEGER := 0;
BEGIN
    IF p_user_id IS NULL OR p_resource_id IS NULL THEN
        RETURN 0;
    END IF;

    -- Pure no-op when reward is exactly zero. Neutral ratings carry no
    -- learning signal and we don't want to inflate reward_count.
    IF p_reward IS NULL OR p_reward = 0 THEN
        RETURN 0;
    END IF;

    WITH credited AS (
        INSERT INTO public.servicehub_agent_outcomes
            (agent_name, decision_key, reward_sum, reward_count, last_seen)
        SELECT
            d.agent_name,
            d.decision_key,
            p_reward,
            1,
            now()
        FROM public.servicehub_agent_decisions d
        WHERE d.user_id = p_user_id
          AND d.resource_id = p_resource_id
          AND d.decided_at > now() - (p_window_days * INTERVAL '1 day')
        ON CONFLICT (agent_name, decision_key)
        DO UPDATE SET
            reward_sum   = public.servicehub_agent_outcomes.reward_sum + EXCLUDED.reward_sum,
            reward_count = public.servicehub_agent_outcomes.reward_count + 1,
            last_seen    = now()
        RETURNING 1
    )
    SELECT COUNT(*) INTO v_rows_credited FROM credited;

    RETURN v_rows_credited;
END;
$$;

GRANT EXECUTE ON FUNCTION public.attribute_servicehub_reward(UUID, UUID, REAL, INTEGER) TO authenticated, service_role;

COMMENT ON FUNCTION public.attribute_servicehub_reward(UUID, UUID, REAL, INTEGER) IS
    'Broadcast a reward to every (agent, decision_key) that touched (user, resource) within window_days.';

-- =============================================================================
-- 4. READ HELPER  (each agent calls this at decision time)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_servicehub_agent_scores(
    p_agent_name    TEXT,
    p_decision_keys TEXT[],
    p_min_samples   INTEGER DEFAULT 1
) RETURNS TABLE (
    decision_key TEXT,
    reward_avg   REAL,
    reward_count INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        o.decision_key,
        CASE WHEN o.reward_count > 0
             THEN (o.reward_sum / o.reward_count)::REAL
             ELSE 0::REAL
        END AS reward_avg,
        o.reward_count
    FROM public.servicehub_agent_outcomes o
    WHERE o.agent_name = p_agent_name
      AND o.decision_key = ANY(p_decision_keys)
      AND o.reward_count >= GREATEST(1, p_min_samples);
$$;

GRANT EXECUTE ON FUNCTION public.get_servicehub_agent_scores(TEXT, TEXT[], INTEGER) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_servicehub_agent_scores(TEXT, TEXT[], INTEGER) IS
    'Return reward_avg + reward_count for the given decision_keys of an agent. Used by all four ServiceHub agents at decision time.';


-- ==========================================================================
-- STEP 09 — servicehub-mvp/scripts/2026_community_tidbits.sql
-- ==========================================================================

-- ServiceHub: Tidbits community platform (Reddit x StackOverflow for barriers).
--
-- Fully-functional. No MVP cuts. Owned by ResourceHub (this app) with entry
-- points from goal-planning (Hare World pit-stop + milestone screens).
--
-- Requirements covered
-- ====================
--   * Opt-in community participation (users explicitly enable a community profile)
--   * Pseudonym always — real name never surfaces in community surfaces
--   * Public/private profile + per-field visibility (calendar, tasks, paths, posts)
--   * One-way follow when profile is public
--   * Threaded answers + votes + accepted-answer
--   * MANDATORY "Solved" line on accept: key_insight + tldr (1-3 sentences)
--   * Image uploads via Supabase Storage (existing `resource-images` bucket reused)
--   * Rich-text (markdown) posts + answers
--   * Badges/karma — both automatic (reputation events) and admin-grantable
--   * Admin lock/delete + flag/report queue (resolver workflow)
--   * Barrier tags (free-text) + category tags (enum) so posts are findable
--   * Search-friendly indexes (trigram on title/body, btree on activity)
--
-- Idempotent. Run once in the Supabase SQL editor.

-- pg_trgm is already enabled for the rest of ServiceHub (resources search). Be
-- defensive — CREATE EXTENSION IF NOT EXISTS is a no-op when already present.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =============================================================================
-- 1. COMMUNITY PROFILE  (one row per user who opts in)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_profiles (
    user_id            UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    pseudonym          TEXT NOT NULL UNIQUE,
    bio                TEXT,
    avatar_url         TEXT,
    is_public          BOOLEAN NOT NULL DEFAULT TRUE,
    -- Per-section visibility, only honored when is_public = TRUE.
    show_posts         BOOLEAN NOT NULL DEFAULT TRUE,
    show_answers      BOOLEAN NOT NULL DEFAULT TRUE,
    show_paths         BOOLEAN NOT NULL DEFAULT FALSE,
    show_tasks         BOOLEAN NOT NULL DEFAULT FALSE,
    show_calendar      BOOLEAN NOT NULL DEFAULT FALSE,
    -- Karma cache: maintained by triggers below. Computing on every read is
    -- too expensive once the platform scales.
    karma              INTEGER NOT NULL DEFAULT 0,
    -- Status flags.
    is_suspended       BOOLEAN NOT NULL DEFAULT FALSE,
    suspended_reason   TEXT,
    suspended_until    TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS community_profiles_karma_idx
    ON public.community_profiles(karma DESC);
CREATE INDEX IF NOT EXISTS community_profiles_pseudonym_lower_idx
    ON public.community_profiles(lower(pseudonym));

ALTER TABLE public.community_profiles ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 2. POSTS  (the question / problem)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_posts (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id          UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title              TEXT NOT NULL CHECK (length(title) BETWEEN 8 AND 250),
    body_markdown      TEXT NOT NULL CHECK (length(body_markdown) BETWEEN 20 AND 30000),
    -- Tags: free-text barriers + curated categories. Both arrays so a post
    -- can match multiple search filters.
    barrier_tags       TEXT[] NOT NULL DEFAULT '{}',
    category_tags      TEXT[] NOT NULL DEFAULT '{}',
    -- Image URLs uploaded via the existing /api/community/storage/upload route.
    image_urls         TEXT[] NOT NULL DEFAULT '{}',
    -- Vote / activity cache: maintained by triggers below.
    upvotes            INTEGER NOT NULL DEFAULT 0,
    downvotes          INTEGER NOT NULL DEFAULT 0,
    score              INTEGER GENERATED ALWAYS AS (upvotes - downvotes) STORED,
    answer_count       INTEGER NOT NULL DEFAULT 0,
    view_count         INTEGER NOT NULL DEFAULT 0,
    -- "Solved" workflow: only set when an answer is accepted. Both fields are
    -- mandatory when accepted_answer_id is non-null (enforced via CHECK).
    accepted_answer_id UUID,
    solved_tldr        TEXT CHECK (length(solved_tldr) <= 600),
    solved_key_insight TEXT CHECK (length(solved_key_insight) <= 280),
    -- Admin moderation.
    is_locked          BOOLEAN NOT NULL DEFAULT FALSE,
    locked_reason      TEXT,
    locked_by          UUID REFERENCES public.profiles(id),
    locked_at          TIMESTAMPTZ,
    is_deleted         BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_by         UUID REFERENCES public.profiles(id),
    deleted_at         TIMESTAMPTZ,
    -- Tracking.
    last_activity_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- "Solved" is all-or-nothing: if accepted, both TLDR + key_insight must
    -- be present and non-empty. This is the requirement from the spec.
    CONSTRAINT community_posts_solved_consistent CHECK (
        accepted_answer_id IS NULL
        OR (
            solved_tldr        IS NOT NULL AND length(trim(solved_tldr))        > 0
            AND solved_key_insight IS NOT NULL AND length(trim(solved_key_insight)) > 0
        )
    )
);

CREATE INDEX IF NOT EXISTS community_posts_author_idx
    ON public.community_posts(author_id, created_at DESC) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_recent_idx
    ON public.community_posts(last_activity_at DESC) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_top_idx
    ON public.community_posts(score DESC, last_activity_at DESC) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_unanswered_idx
    ON public.community_posts(created_at DESC) WHERE answer_count = 0 AND is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_solved_idx
    ON public.community_posts(last_activity_at DESC)
    WHERE accepted_answer_id IS NOT NULL AND is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_barrier_tags_idx
    ON public.community_posts USING GIN(barrier_tags);
CREATE INDEX IF NOT EXISTS community_posts_category_tags_idx
    ON public.community_posts USING GIN(category_tags);
CREATE INDEX IF NOT EXISTS community_posts_title_trgm_idx
    ON public.community_posts USING GIN(title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS community_posts_body_trgm_idx
    ON public.community_posts USING GIN(body_markdown gin_trgm_ops);

ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 3. ANSWERS  (threaded — answers can reply to answers)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_answers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id         UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
    -- Self-referential parent for threaded replies. NULL = top-level answer.
    parent_id       UUID REFERENCES public.community_answers(id) ON DELETE CASCADE,
    author_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    body_markdown   TEXT NOT NULL CHECK (length(body_markdown) BETWEEN 10 AND 30000),
    image_urls      TEXT[] NOT NULL DEFAULT '{}',
    upvotes         INTEGER NOT NULL DEFAULT 0,
    downvotes       INTEGER NOT NULL DEFAULT 0,
    score           INTEGER GENERATED ALWAYS AS (upvotes - downvotes) STORED,
    -- Accepted = this answer was chosen as THE solution. There is exactly
    -- one accepted answer per post, enforced via the partial unique index
    -- below + the accepted_answer_id pointer on the post.
    is_accepted     BOOLEAN NOT NULL DEFAULT FALSE,
    accepted_at     TIMESTAMPTZ,
    is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_by      UUID REFERENCES public.profiles(id),
    deleted_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS community_answers_post_idx
    ON public.community_answers(post_id, created_at) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_answers_parent_idx
    ON public.community_answers(parent_id, created_at) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_answers_author_idx
    ON public.community_answers(author_id, created_at DESC) WHERE is_deleted = FALSE;
-- Only one accepted answer per post.
CREATE UNIQUE INDEX IF NOT EXISTS community_answers_one_accepted_per_post_idx
    ON public.community_answers(post_id) WHERE is_accepted = TRUE;

ALTER TABLE public.community_answers ENABLE ROW LEVEL SECURITY;

-- Now that community_answers exists, wire the post -> accepted_answer FK.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_accepted_answer_fk'
    ) THEN
        ALTER TABLE public.community_posts
            ADD CONSTRAINT community_posts_accepted_answer_fk
            FOREIGN KEY (accepted_answer_id)
            REFERENCES public.community_answers(id)
            ON DELETE SET NULL;
    END IF;
END $$;

-- =============================================================================
-- 4. VOTES  (one row per (user, target). target = post OR answer)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_votes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voter_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    target_type  TEXT NOT NULL CHECK (target_type IN ('post', 'answer')),
    target_id    UUID NOT NULL,
    value        SMALLINT NOT NULL CHECK (value IN (-1, 1)),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- A given user has at most one vote per target.
    UNIQUE(voter_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS community_votes_target_idx
    ON public.community_votes(target_type, target_id);

ALTER TABLE public.community_votes ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 5. FOLLOWS  (one-way; follower -> followee, both must have profiles)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_follows (
    follower_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    followee_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);

CREATE INDEX IF NOT EXISTS community_follows_follower_idx
    ON public.community_follows(follower_id, created_at DESC);
CREATE INDEX IF NOT EXISTS community_follows_followee_idx
    ON public.community_follows(followee_id, created_at DESC);

ALTER TABLE public.community_follows ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 6. REPORTS  (flag queue for moderation)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_reports (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    target_type   TEXT NOT NULL CHECK (target_type IN ('post', 'answer', 'user')),
    target_id     UUID NOT NULL,
    reason        TEXT NOT NULL CHECK (length(reason) BETWEEN 5 AND 1000),
    status        TEXT NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'resolved_kept', 'resolved_removed', 'resolved_warned')),
    resolved_by   UUID REFERENCES public.profiles(id),
    resolution_note TEXT,
    resolved_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- A user can only report a given target once.
    UNIQUE(reporter_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS community_reports_open_idx
    ON public.community_reports(created_at DESC) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS community_reports_target_idx
    ON public.community_reports(target_type, target_id);

ALTER TABLE public.community_reports ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 7. BADGES  (catalog + grants)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.community_badges (
    slug          TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    description   TEXT NOT NULL,
    icon          TEXT NOT NULL,
    tier          TEXT NOT NULL CHECK (tier IN ('bronze', 'silver', 'gold')),
    -- Threshold-based auto-award. NULL = admin grant only.
    auto_metric   TEXT,                       -- e.g. 'karma', 'posts', 'accepted'
    auto_threshold INTEGER
);

ALTER TABLE public.community_badges ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.community_badge_grants (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    badge_slug    TEXT NOT NULL REFERENCES public.community_badges(slug) ON DELETE CASCADE,
    granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    granted_by    UUID REFERENCES public.profiles(id),  -- NULL = auto-granted
    UNIQUE(user_id, badge_slug)
);

CREATE INDEX IF NOT EXISTS community_badge_grants_user_idx
    ON public.community_badge_grants(user_id, granted_at DESC);

ALTER TABLE public.community_badge_grants ENABLE ROW LEVEL SECURITY;

-- Seed the default badge catalog. Idempotent via ON CONFLICT DO NOTHING.
INSERT INTO public.community_badges (slug, name, description, icon, tier, auto_metric, auto_threshold) VALUES
    ('first_post',      'First Post',      'Posted your first question',          '✍️', 'bronze', 'posts',    1),
    ('helpful',         'Helpful',         'Reached 25 helpful points',           '🙌', 'bronze', 'karma',    25),
    ('problem_solver',  'Problem Solver',  'Had an answer accepted as solved',    '🧩', 'silver', 'accepted', 1),
    ('mentor',          'Mentor',          '10 of your answers were accepted',    '🎓', 'gold',   'accepted', 10),
    ('community_pillar','Community Pillar','Reached 1,000 helpful points',        '🏛️', 'gold',   'karma',    1000),
    ('streak_starter',  'Streak Starter',  'Posted on 3 consecutive days',        '🔥', 'bronze', NULL,       NULL)
ON CONFLICT (slug) DO NOTHING;

-- =============================================================================
-- 8. TRIGGER MAINTENANCE  (keep caches in sync without RPC round-trips)
-- =============================================================================

-- 8a. updated_at bump on every UPDATE to community_profiles.
CREATE OR REPLACE FUNCTION public._community_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS community_profiles_touch ON public.community_profiles;
CREATE TRIGGER community_profiles_touch
BEFORE UPDATE ON public.community_profiles
FOR EACH ROW EXECUTE FUNCTION public._community_touch_updated_at();

DROP TRIGGER IF EXISTS community_posts_touch ON public.community_posts;
CREATE TRIGGER community_posts_touch
BEFORE UPDATE ON public.community_posts
FOR EACH ROW EXECUTE FUNCTION public._community_touch_updated_at();

DROP TRIGGER IF EXISTS community_answers_touch ON public.community_answers;
CREATE TRIGGER community_answers_touch
BEFORE UPDATE ON public.community_answers
FOR EACH ROW EXECUTE FUNCTION public._community_touch_updated_at();

-- 8b. Vote -> upvote/downvote caches on the target post or answer + karma
-- on the target's author.
CREATE OR REPLACE FUNCTION public._community_apply_vote()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    delta_up   INTEGER := 0;
    delta_down INTEGER := 0;
    delta_karma INTEGER := 0;
    target_author UUID;
BEGIN
    -- Compute deltas for INSERT / UPDATE / DELETE in one place.
    IF TG_OP = 'INSERT' THEN
        IF NEW.value = 1 THEN delta_up := 1; ELSE delta_down := 1; END IF;
        delta_karma := NEW.value;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.value = 1 THEN delta_up := -1; ELSE delta_down := -1; END IF;
        IF NEW.value = 1 THEN delta_up := delta_up + 1; ELSE delta_down := delta_down + 1; END IF;
        delta_karma := NEW.value - OLD.value;
    ELSE  -- DELETE
        IF OLD.value = 1 THEN delta_up := -1; ELSE delta_down := -1; END IF;
        delta_karma := -OLD.value;
    END IF;

    -- Apply to the target. Karma flows to the author of the target.
    IF (COALESCE(NEW.target_type, OLD.target_type)) = 'post' THEN
        UPDATE public.community_posts
           SET upvotes = upvotes + delta_up,
               downvotes = downvotes + delta_down,
               last_activity_at = now()
         WHERE id = COALESCE(NEW.target_id, OLD.target_id)
         RETURNING author_id INTO target_author;
    ELSE
        UPDATE public.community_answers
           SET upvotes = upvotes + delta_up,
               downvotes = downvotes + delta_down
         WHERE id = COALESCE(NEW.target_id, OLD.target_id)
         RETURNING author_id INTO target_author;
        -- Bubble activity up to the parent post.
        UPDATE public.community_posts
           SET last_activity_at = now()
         WHERE id = (
            SELECT post_id FROM public.community_answers
             WHERE id = COALESCE(NEW.target_id, OLD.target_id)
         );
    END IF;

    -- Karma update. Self-votes don't change karma (the voter == author case
    -- still passes through here, so we guard explicitly).
    IF target_author IS NOT NULL
       AND target_author <> COALESCE(NEW.voter_id, OLD.voter_id) THEN
        UPDATE public.community_profiles
           SET karma = karma + delta_karma
         WHERE user_id = target_author;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS community_votes_apply ON public.community_votes;
CREATE TRIGGER community_votes_apply
AFTER INSERT OR UPDATE OR DELETE ON public.community_votes
FOR EACH ROW EXECUTE FUNCTION public._community_apply_vote();

-- 8c. New answer -> bump answer_count + last_activity_at on the post.
CREATE OR REPLACE FUNCTION public._community_answer_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.community_posts
           SET answer_count = answer_count + 1,
               last_activity_at = now()
         WHERE id = NEW.post_id;
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' AND OLD.is_deleted = FALSE AND NEW.is_deleted = TRUE THEN
        UPDATE public.community_posts
           SET answer_count = GREATEST(answer_count - 1, 0)
         WHERE id = NEW.post_id;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.community_posts
           SET answer_count = GREATEST(answer_count - 1, 0)
         WHERE id = OLD.post_id;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS community_answers_count ON public.community_answers;
CREATE TRIGGER community_answers_count
AFTER INSERT OR UPDATE OR DELETE ON public.community_answers
FOR EACH ROW EXECUTE FUNCTION public._community_answer_change();

-- =============================================================================
-- 9. RPCs
-- =============================================================================

-- 9a. Accept an answer atomically. Marks the answer as accepted, clears any
-- prior accepted answer on the same post, sets the post's solved fields,
-- grants the karma bonus to the answer author, and grants the
-- problem_solver badge to both the asker (for accepting) and the answerer.
--
-- Solved metadata is MANDATORY — empty tldr/key_insight returns an error
-- so the spec's "Solved line" requirement can't be bypassed.
CREATE OR REPLACE FUNCTION public.community_accept_answer(
    p_post_id         UUID,
    p_answer_id       UUID,
    p_acting_user_id  UUID,
    p_tldr            TEXT,
    p_key_insight    TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_post_author    UUID;
    v_answer_author  UUID;
    v_answer_post_id UUID;
    v_is_admin       BOOLEAN;
BEGIN
    -- Validate solved metadata up front.
    IF p_tldr IS NULL OR length(trim(p_tldr)) = 0 THEN
        RAISE EXCEPTION 'Solved TLDR is required';
    END IF;
    IF p_key_insight IS NULL OR length(trim(p_key_insight)) = 0 THEN
        RAISE EXCEPTION 'Solved key insight is required';
    END IF;

    -- Load post + answer in a way that locks them for the duration of the txn.
    SELECT author_id INTO v_post_author
      FROM public.community_posts
     WHERE id = p_post_id AND is_deleted = FALSE
     FOR UPDATE;
    IF v_post_author IS NULL THEN
        RAISE EXCEPTION 'Post not found or deleted';
    END IF;

    SELECT author_id, post_id INTO v_answer_author, v_answer_post_id
      FROM public.community_answers
     WHERE id = p_answer_id AND is_deleted = FALSE
     FOR UPDATE;
    IF v_answer_author IS NULL OR v_answer_post_id <> p_post_id THEN
        RAISE EXCEPTION 'Answer not found, deleted, or does not belong to the post';
    END IF;

    -- Permission: post author OR admin.
    SELECT (role = 'admin') INTO v_is_admin
      FROM public.profiles WHERE id = p_acting_user_id;
    IF v_post_author <> p_acting_user_id AND COALESCE(v_is_admin, FALSE) = FALSE THEN
        RAISE EXCEPTION 'Only the post author or an admin can accept an answer';
    END IF;

    -- Clear any previously accepted answer on this post.
    UPDATE public.community_answers
       SET is_accepted = FALSE,
           accepted_at = NULL
     WHERE post_id = p_post_id AND is_accepted = TRUE AND id <> p_answer_id;

    -- Accept the new answer.
    UPDATE public.community_answers
       SET is_accepted = TRUE,
           accepted_at = now()
     WHERE id = p_answer_id;

    -- Stamp the post.
    UPDATE public.community_posts
       SET accepted_answer_id = p_answer_id,
           solved_tldr        = p_tldr,
           solved_key_insight = p_key_insight,
           last_activity_at   = now()
     WHERE id = p_post_id;

    -- Karma bonus for an accepted answer (StackOverflow convention: +15).
    IF v_answer_author <> v_post_author THEN
        UPDATE public.community_profiles
           SET karma = karma + 15
         WHERE user_id = v_answer_author;
    END IF;

    -- Auto-grant the problem_solver badge to the answerer (idempotent).
    INSERT INTO public.community_badge_grants (user_id, badge_slug, granted_by)
    VALUES (v_answer_author, 'problem_solver', NULL)
    ON CONFLICT (user_id, badge_slug) DO NOTHING;
END;
$$;

GRANT EXECUTE ON FUNCTION public.community_accept_answer(UUID, UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

-- 9b. Cast or change a vote. Self-votes return without effect.
CREATE OR REPLACE FUNCTION public.community_cast_vote(
    p_voter_id     UUID,
    p_target_type  TEXT,
    p_target_id    UUID,
    p_value        SMALLINT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_author UUID;
BEGIN
    IF p_value NOT IN (-1, 0, 1) THEN
        RAISE EXCEPTION 'Vote value must be -1, 0, or 1';
    END IF;

    -- Identify the target author so we can block self-votes early.
    IF p_target_type = 'post' THEN
        SELECT author_id INTO v_target_author
          FROM public.community_posts WHERE id = p_target_id;
    ELSIF p_target_type = 'answer' THEN
        SELECT author_id INTO v_target_author
          FROM public.community_answers WHERE id = p_target_id;
    ELSE
        RAISE EXCEPTION 'Invalid target_type %', p_target_type;
    END IF;
    IF v_target_author IS NULL THEN
        RAISE EXCEPTION 'Vote target not found';
    END IF;
    IF v_target_author = p_voter_id THEN
        -- Silent no-op: self-votes are a UX dead-end, not an error.
        RETURN;
    END IF;

    -- Upsert: 0 = retract the vote, +/-1 = set it.
    IF p_value = 0 THEN
        DELETE FROM public.community_votes
         WHERE voter_id = p_voter_id
           AND target_type = p_target_type
           AND target_id = p_target_id;
    ELSE
        INSERT INTO public.community_votes (voter_id, target_type, target_id, value)
        VALUES (p_voter_id, p_target_type, p_target_id, p_value)
        ON CONFLICT (voter_id, target_type, target_id)
        DO UPDATE SET value = EXCLUDED.value, created_at = now();
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.community_cast_vote(UUID, TEXT, UUID, SMALLINT) TO authenticated, service_role;

-- 9c. Award badges whose threshold has been crossed. Called after big events
-- (post created, answer accepted, karma change). Cheap re-runs are fine.
CREATE OR REPLACE FUNCTION public.community_award_threshold_badges(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_karma     INTEGER;
    v_posts     INTEGER;
    v_accepted  INTEGER;
    v_awarded   INTEGER := 0;
    v_badge     RECORD;
BEGIN
    SELECT karma INTO v_karma FROM public.community_profiles WHERE user_id = p_user_id;
    IF v_karma IS NULL THEN
        RETURN 0;
    END IF;
    SELECT COUNT(*) INTO v_posts FROM public.community_posts
     WHERE author_id = p_user_id AND is_deleted = FALSE;
    SELECT COUNT(*) INTO v_accepted FROM public.community_answers
     WHERE author_id = p_user_id AND is_accepted = TRUE AND is_deleted = FALSE;

    FOR v_badge IN
        SELECT slug, auto_metric, auto_threshold
          FROM public.community_badges
         WHERE auto_metric IS NOT NULL
           AND auto_threshold IS NOT NULL
    LOOP
        IF (v_badge.auto_metric = 'karma'    AND v_karma    >= v_badge.auto_threshold)
        OR (v_badge.auto_metric = 'posts'    AND v_posts    >= v_badge.auto_threshold)
        OR (v_badge.auto_metric = 'accepted' AND v_accepted >= v_badge.auto_threshold)
        THEN
            INSERT INTO public.community_badge_grants (user_id, badge_slug, granted_by)
            VALUES (p_user_id, v_badge.slug, NULL)
            ON CONFLICT (user_id, badge_slug) DO NOTHING;
            IF FOUND THEN
                v_awarded := v_awarded + 1;
            END IF;
        END IF;
    END LOOP;
    RETURN v_awarded;
END;
$$;

GRANT EXECUTE ON FUNCTION public.community_award_threshold_badges(UUID) TO authenticated, service_role;

-- =============================================================================
-- 10. RLS policies
--
-- Anonymous users can read public surfaces (feed + non-deleted posts/answers).
-- Authenticated users can read all and write their own. Service-role bypasses
-- RLS as always.
-- =============================================================================

-- Posts: anyone can SELECT non-deleted; only the author can UPDATE/DELETE
-- their own. Admin operations go through SECURITY DEFINER RPCs.
DROP POLICY IF EXISTS community_posts_select  ON public.community_posts;
CREATE POLICY community_posts_select  ON public.community_posts
    FOR SELECT USING (is_deleted = FALSE);

DROP POLICY IF EXISTS community_posts_insert  ON public.community_posts;
CREATE POLICY community_posts_insert  ON public.community_posts
    FOR INSERT WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS community_posts_update  ON public.community_posts;
CREATE POLICY community_posts_update  ON public.community_posts
    FOR UPDATE USING (auth.uid() = author_id) WITH CHECK (auth.uid() = author_id);

-- Answers — same shape as posts.
DROP POLICY IF EXISTS community_answers_select  ON public.community_answers;
CREATE POLICY community_answers_select  ON public.community_answers
    FOR SELECT USING (is_deleted = FALSE);

DROP POLICY IF EXISTS community_answers_insert  ON public.community_answers;
CREATE POLICY community_answers_insert  ON public.community_answers
    FOR INSERT WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS community_answers_update  ON public.community_answers;
CREATE POLICY community_answers_update  ON public.community_answers
    FOR UPDATE USING (auth.uid() = author_id) WITH CHECK (auth.uid() = author_id);

-- Votes: a user reads + writes their own only.
DROP POLICY IF EXISTS community_votes_owner  ON public.community_votes;
CREATE POLICY community_votes_owner  ON public.community_votes
    FOR ALL USING (auth.uid() = voter_id) WITH CHECK (auth.uid() = voter_id);

-- Follows: public who-follows-whom; only the follower can write their own row.
DROP POLICY IF EXISTS community_follows_select  ON public.community_follows;
CREATE POLICY community_follows_select  ON public.community_follows
    FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS community_follows_write  ON public.community_follows;
CREATE POLICY community_follows_write  ON public.community_follows
    FOR ALL USING (auth.uid() = follower_id) WITH CHECK (auth.uid() = follower_id);

-- Profiles: anyone reads public profiles; the owner reads/writes their own.
DROP POLICY IF EXISTS community_profiles_select  ON public.community_profiles;
CREATE POLICY community_profiles_select  ON public.community_profiles
    FOR SELECT USING (is_public = TRUE OR auth.uid() = user_id);

DROP POLICY IF EXISTS community_profiles_owner  ON public.community_profiles;
CREATE POLICY community_profiles_owner  ON public.community_profiles
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Reports: only the reporter sees their own report; service-role / admin
-- routes use the admin client (which bypasses RLS) for the moderation queue.
DROP POLICY IF EXISTS community_reports_owner  ON public.community_reports;
CREATE POLICY community_reports_owner  ON public.community_reports
    FOR ALL USING (auth.uid() = reporter_id) WITH CHECK (auth.uid() = reporter_id);

-- Badges + grants: world-readable.
DROP POLICY IF EXISTS community_badges_read  ON public.community_badges;
CREATE POLICY community_badges_read  ON public.community_badges
    FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS community_badge_grants_read  ON public.community_badge_grants;
CREATE POLICY community_badge_grants_read  ON public.community_badge_grants
    FOR SELECT USING (TRUE);

COMMENT ON TABLE public.community_profiles IS
    'Opt-in community identity layer. Pseudonym always shown — never real name. Per-section visibility honored when is_public = TRUE.';
COMMENT ON TABLE public.community_posts IS
    'Tidbits posts (questions/problems). solved_tldr + solved_key_insight are mandatory when accepted_answer_id is set.';
COMMENT ON TABLE public.community_answers IS
    'Threaded answers. Self-referential parent_id allows replies-to-replies. Exactly one accepted answer per post.';
COMMENT ON FUNCTION public.community_accept_answer(UUID, UUID, UUID, TEXT, TEXT) IS
    'Atomically accept an answer + set the post-level Solved line (TLDR + key insight). Rejects empty solved metadata.';


-- ==========================================================================
-- STEP 10 — servicehub-mvp/scripts/2026_post_unlocking_moment.sql
-- ==========================================================================

-- Author-highlighted "unlocking moment" on community posts (Odosa).
--
-- The key sentence / turning point of the story — what unlocked it for the
-- author. Distinct from the solved-answer fields (solved_tldr /
-- solved_key_insight), which only apply when an answer is accepted. Optional,
-- author-set. Run once against the shared Supabase project. Idempotent.

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS unlocking_moment TEXT
    CHECK (unlocking_moment IS NULL OR length(unlocking_moment) <= 280);


-- ==========================================================================
-- STEP 11 — servicehub-mvp/scripts/2026_post_what_didnt_work.sql
-- ==========================================================================

-- Author-highlighted "what didn't work" on community posts (Odosa).
--
-- The complement to unlocking_moment: things the author tried that did NOT
-- work, so readers can skip the dead ends. Optional, author-set, <=280 chars.
-- Run once against the shared Supabase project. Idempotent.

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS what_didnt_work TEXT
    CHECK (what_didnt_work IS NULL OR length(what_didnt_work) <= 280);


-- ==========================================================================
-- STEP 12 — servicehub-mvp/scripts/2026_rating_diagnostics.sql
-- ==========================================================================

-- Rater diagnostics on ratings — enables the nested Rating Breakdown (Odosa).
--
-- Denormalizes the RATER's own diagnostic features + severities onto their
-- rating (a map { barrier_type: severity 1-5 }, e.g. {"autism": 3, "adhd": 2}).
-- This lets us break area ratings (sensory, mobility…) down by diagnostic
-- feature + level WITHOUT reading other users' diagnostic profiles (blocked by
-- RLS). Set from the rater's own user_barriers at rating time.
--
-- Run once against the shared Supabase project. Idempotent.

ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS rater_diagnostics JSONB NOT NULL DEFAULT '{}';


-- ==========================================================================
-- STEP 13 — servicehub-mvp/scripts/2026_rater_trust.sql
-- ==========================================================================

-- ============================================================================
-- Rater trust & norm verification (Odosa).
--
-- Goal: make the norm-level rating breakdown ("rated by people with Autism
-- Level 3") trustworthy, WITHOUT collecting medical records.
--
-- Deliberately NOT storing diagnosis documents. Doing so would make us a
-- custodian of health information (PHIPA / PIPEDA / HIPAA / GDPR special
-- category) and would exclude self-diagnosed and undiagnosed people — who are
-- disproportionately the users this product exists to serve.
--
-- Instead:
--   1. Every norm carries an explicit verification_method, defaulting to
--      'self' (self-identified). This is shown honestly in the UI.
--   2. Trust is earned from real behaviour — rating volume, helpfulness,
--      community karma — computed by rater_trust() below.
--
-- Forward-compatible: professional attestation (phase 2) simply sets
-- verification_method='professional' + verified_at + verifier_type. Only that
-- metadata is ever stored — never the document, never diagnosis details.
--
-- Idempotent. Run once against the shared Supabase project.
-- ============================================================================

ALTER TABLE public.user_barriers
  ADD COLUMN IF NOT EXISTS verification_method TEXT NOT NULL DEFAULT 'self'
    CHECK (verification_method IN ('self', 'peer', 'professional')),
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  -- e.g. 'clinician', 'support_worker', 'educator'. Never the person's name,
  -- never the diagnosis, never the document.
  ADD COLUMN IF NOT EXISTS verifier_type TEXT;

CREATE INDEX IF NOT EXISTS user_barriers_verification_idx
  ON public.user_barriers (user_id, verification_method);

-- ---- Rater trust ------------------------------------------------------------
-- A rater's trust tier, derived entirely from behaviour we already record.
--   ratings_count  — how many resources they've rated
--   helpful_total  — total "helpful" marks their ratings received
--   karma          — community reputation (0 when they never opted in)
--
-- tier: 'new' | 'contributing' | 'trusted' | 'established'
CREATE OR REPLACE FUNCTION public.rater_trust(p_user_id UUID)
RETURNS TABLE (
  ratings_count INTEGER,
  helpful_total INTEGER,
  karma         INTEGER,
  tier          TEXT
)
LANGUAGE sql
STABLE
AS $$
  WITH r AS (
    SELECT
      COUNT(*)::INT                        AS ratings_count,
      COALESCE(SUM(helpful_count), 0)::INT AS helpful_total
    FROM public.ratings
    WHERE user_id = p_user_id
  ),
  k AS (
    SELECT COALESCE(
      (SELECT cp.karma FROM public.community_profiles cp WHERE cp.user_id = p_user_id),
      0
    )::INT AS karma
  )
  SELECT
    r.ratings_count,
    r.helpful_total,
    k.karma,
    CASE
      WHEN r.ratings_count >= 15 AND r.helpful_total >= 20 THEN 'established'
      WHEN r.ratings_count >= 5  AND r.helpful_total >= 5  THEN 'trusted'
      WHEN r.ratings_count >= 1                            THEN 'contributing'
      ELSE 'new'
    END AS tier
  FROM r, k;
$$;

GRANT EXECUTE ON FUNCTION public.rater_trust(UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.rater_trust(UUID) IS
  'Behaviour-derived rater trust tier. No medical data involved.';


-- ==========================================================================
-- STEP 14 — servicehub-mvp/scripts/2026_relationship_weighting.sql
-- ==========================================================================

-- ============================================================================
-- Relationship weighting: whose experience is this? (Odosa)
--
-- The identification problem, stated honestly: we cannot reliably PROVE that
-- someone is autistic, a visible minority, queer, or low-income. Documents are
-- forgeable (and now trivially so with AI image editing), facial recognition is
-- both defeatable and wildly inappropriate for these categories, and demanding
-- proof would exclude exactly the people this product exists for — the
-- undiagnosed, the self-diagnosed, and anyone for whom assessment is
-- unaffordable or unsafe.
--
-- So we stop trying to verify IDENTITY and instead make RELATIONSHIP explicit,
-- then weight by it. A rating from someone with lived experience of a norm
-- counts for more than one from a parent, which counts for more than one from
-- a professional who works with them, which counts for more than an ally.
-- Nobody is silenced; the signal is just weighted honestly and shown openly.
--
-- Tiers (Odosa's framing: members > direct support > indirect > allies):
--   lived            1.00  I have this norm
--   direct_support   0.60  parent, sibling, partner — shares daily life
--   indirect_support 0.35  educator, therapist, employer, researcher
--   ally             0.15  supporter with no direct connection
--
-- Goal Planning onboarding ALREADY asks this (connectionTypes: self / parent /
-- sibling / educator / employer / therapist / researcher / ally) but discarded
-- the per-norm answer. This gives it somewhere to live.
--
-- Idempotent. Applies to ratings and to Tidbits.
-- ============================================================================

-- ---- Per-norm relationship ---------------------------------------------------
ALTER TABLE public.user_barriers
  ADD COLUMN IF NOT EXISTS relationship TEXT NOT NULL DEFAULT 'lived'
    CHECK (relationship IN ('lived', 'direct_support', 'indirect_support', 'ally'));

CREATE INDEX IF NOT EXISTS user_barriers_relationship_idx
  ON public.user_barriers (user_id, relationship);

COMMENT ON COLUMN public.user_barriers.relationship IS
  'How this person relates to the norm: lived experience, direct support (family), indirect support (professional), or ally. Drives rating weight.';

-- ---- Snapshot on ratings -----------------------------------------------------
-- Same denormalisation pattern as rater_diagnostics / rater_org_ids: RLS blocks
-- reading other raters' profiles, so the relationship is captured at write time.
ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS rater_relationships JSONB NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.ratings.rater_relationships IS
  'Snapshot of { barrier_type: relationship } for the rater at rating time. Powers weighted averages without cross-user reads.';

-- ---- Weight lookup -----------------------------------------------------------
-- Kept in SQL as well as TS so reports/queries can weight consistently.
CREATE OR REPLACE FUNCTION public.relationship_weight(p_relationship TEXT)
RETURNS REAL
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_relationship
    WHEN 'lived'            THEN 1.00
    WHEN 'direct_support'   THEN 0.60
    WHEN 'indirect_support' THEN 0.35
    WHEN 'ally'             THEN 0.15
    ELSE 1.00   -- unknown/legacy rows are treated as lived, matching the default
  END::REAL;
$$;

GRANT EXECUTE ON FUNCTION public.relationship_weight(TEXT) TO authenticated, service_role;


-- ==========================================================================
-- STEP 15 — servicehub-mvp/scripts/2026_relationship_declared.sql
-- ==========================================================================

-- ============================================================================
-- Relationship declaration flag (Odosa follow-up).
--
-- relationship defaults to 'lived', which is the safe default for weighting —
-- it never silently demotes anyone. But it makes "I declared lived experience"
-- indistinguishable from "nobody ever asked me", so the badge would claim
-- lived experience for people who never said so.
--
-- This flag separates the two:
--   relationship_declared = FALSE  never asked  -> no badge, weight 1.0 (safe)
--   relationship_declared = TRUE   user chose   -> badge shown, weight applied
--
-- Existing rows are FALSE: nobody is retroactively credited with a claim they
-- didn't make.
--
-- Idempotent. Requires 2026_relationship_weighting.sql.
-- ============================================================================

ALTER TABLE public.user_barriers
  ADD COLUMN IF NOT EXISTS relationship_declared BOOLEAN NOT NULL DEFAULT FALSE;

-- Onboarding answers ARE a declaration, so backfill anyone who picked a
-- non-default relationship — only 'lived' is ambiguous with the column default.
UPDATE public.user_barriers
   SET relationship_declared = TRUE
 WHERE relationship IS NOT NULL
   AND relationship <> 'lived'
   AND relationship_declared = FALSE;

CREATE INDEX IF NOT EXISTS user_barriers_relationship_declared_idx
  ON public.user_barriers (user_id, relationship_declared);

COMMENT ON COLUMN public.user_barriers.relationship_declared IS
  'TRUE only when the person explicitly chose their relationship. Undeclared rows show no badge and are weighted as lived (safe default).';


-- ==========================================================================
-- STEP 16 — servicehub-mvp/scripts/2026_tidbits_relationship.sql
-- ==========================================================================

-- ============================================================================
-- Tidbits relationship weighting (Odosa).
--
-- The same question as ratings: whose experience is this? A "solved" answer
-- from someone who lives with the norm should outrank one from an ally who
-- read about it — while still letting allies contribute.
--
-- Two columns, because posts/answers need both display AND ordering:
--   author_relationships  full { barrier_type: relationship } map, for the badge
--   author_weight         the author's STRONGEST tie (0.15-1.00), for ranking
--
-- Snapshotted at write time, like ratings.rater_relationships — RLS blocks
-- reading other users' profiles at render time. It also means an answer keeps
-- the standing its author had when they wrote it.
--
-- Idempotent. Requires 2026_community_tidbits.sql + 2026_relationship_weighting.sql.
-- ============================================================================

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS author_relationships JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS author_weight REAL NOT NULL DEFAULT 1.0;

ALTER TABLE public.community_answers
  ADD COLUMN IF NOT EXISTS author_relationships JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS author_weight REAL NOT NULL DEFAULT 1.0;

-- Ranking index: accepted answers first, then lived experience, then score.
CREATE INDEX IF NOT EXISTS community_answers_weighted_rank_idx
  ON public.community_answers (post_id, is_accepted DESC, author_weight DESC, score DESC)
  WHERE is_deleted = FALSE;

COMMENT ON COLUMN public.community_answers.author_weight IS
  'Author''s strongest relationship tie at write time (lived 1.0 → ally 0.15). Ranks answers; never hides them.';


-- ==========================================================================
-- STEP 17 — servicehub-mvp/scripts/2026_organizations.sql
-- ==========================================================================

-- ============================================================================
-- Organizations & org-backed vouching (Odosa).
--
-- The insight: peer vouching scales through ORGANISATIONS, not individuals.
-- A leader at a community org (e.g. an autism coalition) vouches for their
-- members' norms. That is a far stronger signal than an anonymous peer, needs
-- no medical records, and gives community groups a concrete reason to partner:
-- they bring their members and become the trust anchor for them.
--
-- Still no health data: vouching records WHO vouched (an org) and WHEN —
-- never a diagnosis, never a document.
--
-- Idempotent. Requires 2026_rater_trust.sql (verification_method).
-- ============================================================================

-- ---- Organisations -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  website     TEXT,
  logo_url    TEXT,
  -- Set by app admins once a partnership is real. Only verified orgs confer
  -- an "Organisation-verified" badge, so a self-made org can't mint trust.
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  -- Rotatable join code. NULL disables self-join (invite-only).
  join_code   TEXT UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS organizations_verified_idx ON public.organizations (is_verified);

-- ---- Membership --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organization_members (
  org_id    UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 'leader' can vouch for members and manage membership. 'member' cannot.
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'leader')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE INDEX IF NOT EXISTS organization_members_user_idx ON public.organization_members (user_id);
CREATE INDEX IF NOT EXISTS organization_members_leader_idx
  ON public.organization_members (org_id, role);

-- ---- Extend verification with 'organization' ---------------------------------
-- The CHECK from 2026_rater_trust.sql only allowed self/peer/professional.
-- Replace it rather than assuming a constraint name.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.user_barriers'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%verification_method%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_barriers DROP CONSTRAINT %I', c.conname);
  END LOOP;

  ALTER TABLE public.user_barriers
    ADD CONSTRAINT user_barriers_verification_method_check
    CHECK (verification_method IN ('self', 'peer', 'organization', 'professional'));
END $$;

-- Which org vouched (only meaningful when verification_method='organization').
ALTER TABLE public.user_barriers
  ADD COLUMN IF NOT EXISTS verified_by_org_id UUID
    REFERENCES public.organizations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS user_barriers_org_idx
  ON public.user_barriers (verified_by_org_id);

-- ---- RLS ---------------------------------------------------------------------
ALTER TABLE public.organizations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

-- Orgs are a public directory, but the join_code must never be readable by
-- anyone except leaders — so the API selects explicit columns and this policy
-- is paired with column selection in code, never `select *` for anon.
DROP POLICY IF EXISTS organizations_read ON public.organizations;
CREATE POLICY organizations_read ON public.organizations
  FOR SELECT USING (true);

-- A user sees membership rows for orgs they belong to.
DROP POLICY IF EXISTS organization_members_read ON public.organization_members;
CREATE POLICY organization_members_read ON public.organization_members
  FOR SELECT USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organization_members m
       WHERE m.org_id = organization_members.org_id
         AND m.user_id = auth.uid()
    )
  );

-- Joining / vouching / role changes all go through the service-role API where
-- the rules are enforced, so no INSERT/UPDATE policies here.

COMMENT ON TABLE public.organizations IS
  'Community organisations that can vouch for their members. is_verified is set by app admins when a partnership is real.';
COMMENT ON TABLE public.organization_members IS
  'Org membership. Leaders can vouch for members norms — recording the org and date only, never a diagnosis or document.';


-- ==========================================================================
-- STEP 18 — servicehub-mvp/scripts/2026_rating_groups.sql
-- ==========================================================================

-- ============================================================================
-- Rating groups: "how <organisation>'s members rate this resource" (Odosa).
--
-- The payoff of organisations — an org's members often trust their own
-- community's ratings most. Same shape as the norm x level breakdown.
--
-- Why denormalise: RLS on organization_members only lets you see rows for orgs
-- YOU belong to, so we can't read other raters' memberships at read time.
-- Instead we snapshot the rater's org ids onto their rating when it's written
-- — exactly the pattern already used by ratings.rater_diagnostics.
--
-- Snapshot semantics are a feature, not a bug: the rating reflects who the
-- person was affiliated with WHEN they rated. Leaving an org later doesn't
-- rewrite history.
--
-- Idempotent. Requires 2026_organizations.sql.
-- ============================================================================

ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS rater_org_ids UUID[] NOT NULL DEFAULT '{}';

-- GIN so "ratings from members of org X" stays fast as volume grows.
CREATE INDEX IF NOT EXISTS ratings_rater_org_ids_idx
  ON public.ratings USING GIN (rater_org_ids);

COMMENT ON COLUMN public.ratings.rater_org_ids IS
  'Snapshot of the rater''s organisation ids at rating time. Powers the per-organisation rating breakdown without cross-user reads.';


-- ==========================================================================
-- STEP 19 — servicehub-mvp/scripts/2026_professional_verification.sql
-- ==========================================================================

-- ============================================================================
-- Professional attestation — phase 2 of norm verification (Odosa).
--
-- A clinician / support worker confirms a person's norm via a ONE-TIME LINK.
--
-- WHAT WE STORE:  verification_method='professional', verified_at, verifier_type
-- WHAT WE NEVER STORE: the diagnosis, any document, any file upload, the
--   verifier's name or credentials, or free-text clinical notes.
-- There is deliberately no upload path anywhere in this feature, so we never
-- become a custodian of health records (PHIPA / PIPEDA / HIPAA / GDPR).
--
-- Security model:
--   * The link contains a 32-byte random token. Only its SHA-256 hash is
--     stored, so a database leak cannot be used to forge a verification.
--   * Single use — completing a request marks it 'completed'.
--   * Expires (default 14 days).
--   * The verifier needs no account; the page is public but useless without
--     the token, and tokens are not enumerable.
--
-- Idempotent. Run once. Requires 2026_rater_trust.sql (verification_method).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.norm_verification_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Which norm is being attested (matches user_barriers.barrier_type).
  barrier_type  TEXT NOT NULL,
  -- SHA-256 of the one-time token. The raw token is shown to the user once
  -- and never persisted.
  token_hash    TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'completed', 'expired', 'revoked')),
  -- Set on completion. A ROLE only — never a name, licence number, or notes.
  verifier_type TEXT CHECK (
    verifier_type IS NULL
    OR verifier_type IN ('clinician', 'support_worker', 'educator')
  ),
  completed_at  TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS norm_verification_user_idx
  ON public.norm_verification_requests (user_id, status);

ALTER TABLE public.norm_verification_requests ENABLE ROW LEVEL SECURITY;

-- The requester can see and revoke their own requests. Token lookup and
-- completion go through the service-role API (which bypasses RLS), so the
-- public verifier page never needs a policy here.
DROP POLICY IF EXISTS norm_verification_own_select ON public.norm_verification_requests;
CREATE POLICY norm_verification_own_select ON public.norm_verification_requests
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS norm_verification_own_update ON public.norm_verification_requests;
CREATE POLICY norm_verification_own_update ON public.norm_verification_requests
  FOR UPDATE USING (user_id = auth.uid());

COMMENT ON TABLE public.norm_verification_requests IS
  'One-time professional attestation links. Stores only a hashed token and a verifier ROLE — never documents, diagnoses, or verifier identities.';


-- ==========================================================================
-- STEP 20 — servicehub-mvp/scripts/2026_shop_products.sql
-- ==========================================================================

-- ============================================================================
-- Shop: a real products catalog + commerce flow (Odosa).
--
-- Distinct from `resources` (services/places): purchasable goods — clothes,
-- books, toys, self-care, etc. — with images, variations, sensory details,
-- and an in-app cart → Stripe checkout → orders → returns → reviews flow.
-- No hardcoded/seeded products: the catalog is populated only by real
-- submissions. Stripe is wired later and gated on STRIPE_SECRET_KEY.
--
-- Idempotent. Run once against the shared Supabase project.
-- ============================================================================

-- ---- Catalog -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,                    -- food, toys, clothing, self-care, crafts, supplies, books, …
  price DECIMAL(10, 2) NOT NULL CHECK (price >= 0),
  compare_at_price DECIMAL(10, 2) CHECK (compare_at_price IS NULL OR compare_at_price >= 0),
  currency TEXT NOT NULL DEFAULT 'CAD',
  image_urls TEXT[] NOT NULL DEFAULT '{}',
  -- [{ "name": "Size", "options": ["S","M","L"] }, { "name": "Color", "options": ["Black"] }]
  variations JSONB NOT NULL DEFAULT '[]',
  -- { "texture": "Soft", "sound": "None", "visual": "Dark Colored", "material": "Rubber" }
  sensory_details JSONB NOT NULL DEFAULT '{}',
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),   -- NULL = not tracked / unlimited
  seller TEXT,
  status TEXT NOT NULL DEFAULT 'active',      -- 'draft' | 'active' | 'archived'
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS products_category_idx ON public.products(category);
CREATE INDEX IF NOT EXISTS products_status_idx ON public.products(status);

-- ---- Cart --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  -- selected variation, e.g. { "Size": "M", "Color": "Black" }
  variation JSONB NOT NULL DEFAULT '{}',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- one row per (user, product, exact variation) so quantities merge cleanly
  UNIQUE (user_id, product_id, variation)
);
CREATE INDEX IF NOT EXISTS cart_items_user_idx ON public.cart_items(user_id);

-- ---- Orders ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'processing',  -- processing | shipped | delivered | cancelled | returned
  subtotal DECIMAL(10, 2) NOT NULL DEFAULT 0,
  taxes DECIMAL(10, 2) NOT NULL DEFAULT 0,
  delivery DECIMAL(10, 2) NOT NULL DEFAULT 0,
  total DECIMAL(10, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CAD',
  shipping_address JSONB,
  payment_method TEXT,
  stripe_payment_intent_id TEXT,
  stripe_checkout_session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON public.orders(user_id);

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  -- snapshot of the product at purchase time (name/price/image can change later)
  name TEXT NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  image_url TEXT,
  variation JSONB NOT NULL DEFAULT '{}',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON public.order_items(order_id);

-- ---- Returns -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'return_started', -- return_started | dropped_off | received | refunded
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS order_returns_user_idx ON public.order_returns(user_id);

-- ---- Product reviews ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, user_id)
);
CREATE INDEX IF NOT EXISTS product_reviews_product_idx ON public.product_reviews(product_id);

-- ---- RLS ---------------------------------------------------------------------
ALTER TABLE public.products         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_returns    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_reviews  ENABLE ROW LEVEL SECURITY;

-- Products: anyone can read active products; authenticated users can submit;
-- authors can edit their own.
DROP POLICY IF EXISTS products_read ON public.products;
CREATE POLICY products_read ON public.products
  FOR SELECT USING (status = 'active' OR submitted_by = auth.uid());
DROP POLICY IF EXISTS products_insert ON public.products;
CREATE POLICY products_insert ON public.products
  FOR INSERT WITH CHECK (submitted_by = auth.uid());
DROP POLICY IF EXISTS products_update ON public.products;
CREATE POLICY products_update ON public.products
  FOR UPDATE USING (submitted_by = auth.uid());

-- Cart / orders / returns / reviews: owner-scoped.
DROP POLICY IF EXISTS cart_owner ON public.cart_items;
CREATE POLICY cart_owner ON public.cart_items
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS orders_owner ON public.orders;
CREATE POLICY orders_owner ON public.orders
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS order_items_owner ON public.order_items;
CREATE POLICY order_items_owner ON public.order_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
  );

DROP POLICY IF EXISTS returns_owner ON public.order_returns;
CREATE POLICY returns_owner ON public.order_returns
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Product reviews: world-readable, owner-writable.
DROP POLICY IF EXISTS product_reviews_read ON public.product_reviews;
CREATE POLICY product_reviews_read ON public.product_reviews
  FOR SELECT USING (true);
DROP POLICY IF EXISTS product_reviews_write ON public.product_reviews;
CREATE POLICY product_reviews_write ON public.product_reviews
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ==========================================================================
-- STEP 21 — backend/database/migrations/2026_generation_jobs.sql
-- ==========================================================================

-- ============================================================================
-- Async path generation jobs.
--
-- Path generation takes ~55s alone and ~160s with five people going at once.
-- Holding an HTTP connection open for that long is what actually caps
-- concurrency: a request ties up a worker for the whole run, the client has to
-- pick a timeout long enough for the worst case, and a dropped connection
-- loses work that already completed. Raising the timeout treats the symptom.
--
-- This table decouples the two. POST enqueues and returns immediately; a
-- background worker runs the pipeline and writes the outcome here; the client
-- polls. Concurrency becomes a function of worker capacity rather than of how
-- long a browser is willing to wait, and a disconnected client can pick its
-- job back up.
--
-- Idempotent. Safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.generation_jobs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL,
  status        TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  -- The onboarding request, kept so a job can be retried without the client
  -- having to resubmit anything.
  request       JSONB NOT NULL DEFAULT '{}',
  -- Set on success. The generated path lands in user_paths as before; this is
  -- the pointer to it.
  path_id       TEXT,
  -- Set on failure. A message safe to show a user, never a raw traceback.
  error         TEXT,
  -- Coarse progress for the waiting UI. The pipeline cannot report true
  -- percentage, so this is a stage label, not a number.
  stage         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ
);

-- "What is my latest job?" — the only query the client makes.
CREATE INDEX IF NOT EXISTS generation_jobs_user_idx
  ON public.generation_jobs (user_id, created_at DESC);

-- Reaper support: find jobs that started but never finished. A process restart
-- mid-run would otherwise leave a job 'running' forever and the user watching
-- a spinner with nothing behind it.
CREATE INDEX IF NOT EXISTS generation_jobs_stale_idx
  ON public.generation_jobs (started_at)
  WHERE status = 'running';

ALTER TABLE public.generation_jobs ENABLE ROW LEVEL SECURITY;

-- A user may read their own jobs. Writes go through the service-role API,
-- which is the only thing allowed to move a job between states.
DROP POLICY IF EXISTS generation_jobs_read_own ON public.generation_jobs;
CREATE POLICY generation_jobs_read_own ON public.generation_jobs
  FOR SELECT USING (user_id = auth.uid());

COMMENT ON TABLE public.generation_jobs IS
  'Async path-generation jobs. Decouples the ~55s pipeline from the HTTP request so concurrency is bounded by worker capacity, not by client timeouts.';

-- ==========================================================================
-- STEP 22 — backend/database/migrations/2026_social_tables_repoint.sql
-- ==========================================================================

-- ============================================================================
-- Repoint memes / messages / video_calls at public.profiles.
--
-- These three tables carry foreign keys to public.users — a legacy table from
-- the original Postgres schema that has ZERO rows in production, while
-- public.profiles (which mirrors auth.users) has every real account.
--
-- So the social features had two independent faults, and fixing either alone
-- would have left them broken:
--   1. the routes connected to localhost instead of Supabase (fixed in code)
--   2. every insert violated a foreign key into an empty table (this file)
--
-- The old code papered over (2) with a get_or_create_user() function that
-- inserted a row into public.users for whatever identifier arrived — including
-- the frontend's literal 'demo_user' fallback. That is why the constraint was
-- never noticed: the app minted a phantom account rather than failing.
--
-- Idempotent. Safe to re-run.
-- ============================================================================

-- Drop whatever FK currently points each column at public.users, without
-- assuming a constraint name.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname, rel.relname AS tbl
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_class ref ON ref.oid = con.confrelid
     WHERE con.contype = 'f'
       AND ref.relname = 'users'
       AND rel.relname IN ('memes', 'meme_likes', 'messages', 'video_calls', 'connections')
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c.tbl, c.conname);
    RAISE NOTICE 'dropped % on %', c.conname, c.tbl;
  END LOOP;
END $$;

-- Re-add them against profiles. ON DELETE CASCADE so removing an account takes
-- its social content with it rather than leaving orphans.
DO $$
BEGIN
  IF to_regclass('public.memes') IS NOT NULL THEN
    ALTER TABLE public.memes
      ADD CONSTRAINT memes_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.meme_likes') IS NOT NULL THEN
    ALTER TABLE public.meme_likes
      ADD CONSTRAINT meme_likes_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.messages') IS NOT NULL THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_sender_id_fkey
      FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_receiver_id_fkey
      FOREIGN KEY (receiver_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.video_calls') IS NOT NULL THEN
    ALTER TABLE public.video_calls
      ADD CONSTRAINT video_calls_caller_id_fkey
      FOREIGN KEY (caller_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    ALTER TABLE public.video_calls
      ADD CONSTRAINT video_calls_receiver_id_fkey
      FOREIGN KEY (receiver_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.connections') IS NOT NULL THEN
    ALTER TABLE public.connections
      ADD CONSTRAINT connections_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    ALTER TABLE public.connections
      ADD CONSTRAINT connections_connected_user_id_fkey
      FOREIGN KEY (connected_user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN
    RAISE NOTICE 'constraints already point at profiles — nothing to do';
END $$;

COMMENT ON TABLE public.memes IS
  'Meme sharing between connected users. FKs point at public.profiles, not the empty legacy public.users.';

-- ==========================================================================
-- STEP 23 — servicehub-mvp/scripts/2026_product_review_breakdown.sql
-- ==========================================================================

-- ============================================================================
-- Give product reviews the same depth as service ratings (Odosa).
--
-- "Add rating breakdown & community reviews & pattern insights & 'Based on
-- those who matched your Diagnostics profile' from services here."
--
-- public.ratings already carries a snapshot of who the rater was at rating
-- time — their diagnostics, their relationship to each norm, their
-- organisations. That snapshot is what makes the nested breakdown possible at
-- all: RLS blocks reading another user's profile at render time, so the facts
-- have to be written down when the rating is made.
--
-- product_reviews had none of it — only (rating, comment). These columns mirror
-- ratings exactly so the same breakdown component can render for a product.
--
-- Idempotent. Requires 2026_shop_products.sql.
-- ============================================================================

ALTER TABLE public.product_reviews
  -- { barrier_type: severity 1-5 } for the reviewer, e.g. {"autism": 3}
  ADD COLUMN IF NOT EXISTS rater_diagnostics JSONB NOT NULL DEFAULT '{}',
  -- { barrier_type: 'lived' | 'direct_support' | 'indirect_support' | 'ally' }
  -- Only DECLARED relationships are recorded, so an undeclared reviewer is
  -- weighted as lived (safe) but never badged as such.
  ADD COLUMN IF NOT EXISTS rater_relationships JSONB NOT NULL DEFAULT '{}',
  -- Organisations the reviewer belonged to when they reviewed. Snapshot
  -- semantics on purpose: leaving an org later does not rewrite history.
  ADD COLUMN IF NOT EXISTS rater_org_ids UUID[] NOT NULL DEFAULT '{}',
  -- Per-norm scores, e.g. {"sensory": 5, "mobility": 4} — the product
  -- equivalent of ratings.barrier_scores.
  ADD COLUMN IF NOT EXISTS barrier_scores JSONB NOT NULL DEFAULT '{}',
  -- Marked helpful by other people, same as ratings.helpful_count.
  ADD COLUMN IF NOT EXISTS helpful_count INTEGER NOT NULL DEFAULT 0;

-- "Reviews from members of org X" stays fast as volume grows.
CREATE INDEX IF NOT EXISTS product_reviews_rater_org_ids_idx
  ON public.product_reviews USING GIN (rater_org_ids);

-- Product reviews were readable but not writable: there was no INSERT policy
-- and no write route at all, which is why rating a product was impossible.
-- 2026_shop_products.sql created a FOR ALL owner policy; re-assert it here so
-- this file is sufficient on its own.
DROP POLICY IF EXISTS product_reviews_write ON public.product_reviews;
CREATE POLICY product_reviews_write ON public.product_reviews
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

COMMENT ON COLUMN public.product_reviews.rater_diagnostics IS
  'Snapshot of { barrier_type: severity } for the reviewer at review time. Powers the diagnostics breakdown without cross-user reads.';

-- =============================================================================
-- STEP 24 — servicehub-mvp/scripts/2026_peer_vouches.sql
-- =============================================================================
-- Peer vouching. verification_method='peer' has existed in the CHECK constraint
-- and had a full UI badge ("Other members who share this norm have vouched for
-- this person") since STEP 20, but nothing ever wrote it — so the badge could
-- never appear. This is the ledger that makes it real.
--
-- Why a ledger rather than a flag: a single vouch is weak, and the vouch must
-- be revocable and auditable. We need to count DISTINCT vouchers per norm, and
-- know who they were, to resist two accounts vouching for each other.
--
-- Deliberately stores no diagnosis, no document and no free text — the same
-- rule as organisation vouching. Only WHO vouched, for WHOM, on WHICH norm.
CREATE TABLE IF NOT EXISTS public.peer_vouches (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vouchee_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  barrier_type TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One vouch per person per norm. Re-vouching must not inflate the count.
  CONSTRAINT peer_vouches_unique UNIQUE (voucher_id, vouchee_id, barrier_type),
  -- Self-vouching would make the whole mechanism meaningless.
  CONSTRAINT peer_vouches_not_self CHECK (voucher_id <> vouchee_id)
);

CREATE INDEX IF NOT EXISTS peer_vouches_vouchee_idx
  ON public.peer_vouches (vouchee_id, barrier_type);
CREATE INDEX IF NOT EXISTS peer_vouches_voucher_idx
  ON public.peer_vouches (voucher_id);

ALTER TABLE public.peer_vouches ENABLE ROW LEVEL SECURITY;

-- Anyone signed in can see that a vouch exists (the badge is public), but only
-- the voucher can create or withdraw their own.
DROP POLICY IF EXISTS peer_vouches_read ON public.peer_vouches;
CREATE POLICY peer_vouches_read ON public.peer_vouches
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS peer_vouches_write ON public.peer_vouches;
CREATE POLICY peer_vouches_write ON public.peer_vouches
  FOR ALL USING (voucher_id = auth.uid()) WITH CHECK (voucher_id = auth.uid());

COMMENT ON TABLE public.peer_vouches IS
  'Members with lived experience of a norm vouching that another member shares it. No diagnosis, no documents — only who, for whom, on which norm.';

-- =============================================================================
-- STEP 25 — servicehub-mvp/scripts/2026_storage_and_portraits.sql
-- =============================================================================
-- The project had NO storage buckets, so all four upload paths that target
-- `resource-images` were failing silently, and ideal_self_portraits was
-- referenced by shipped code but never created.


-- ---- Storage bucket ---------------------------------------------------------
-- Public read: these are resource photos and community images meant to be
-- viewable without a session. Writes are still restricted by the policies
-- below, so "public" here means readable, not writable.
INSERT INTO storage.buckets (id, name, public)
VALUES ('resource-images', 'resource-images', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

DROP POLICY IF EXISTS "resource_images_public_read" ON storage.objects;
CREATE POLICY "resource_images_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'resource-images');

DROP POLICY IF EXISTS "resource_images_auth_insert" ON storage.objects;
CREATE POLICY "resource_images_auth_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'resource-images');

-- Overwriting matters: the portrait route upserts to a stable path
-- (ideal-self/<user>/portrait.png) so each person keeps exactly one.
DROP POLICY IF EXISTS "resource_images_auth_update" ON storage.objects;
CREATE POLICY "resource_images_auth_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'resource-images')
  WITH CHECK (bucket_id = 'resource-images');

DROP POLICY IF EXISTS "resource_images_owner_delete" ON storage.objects;
CREATE POLICY "resource_images_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'resource-images' AND owner = auth.uid());

-- ---- Ideal-self portraits ---------------------------------------------------
-- One portrait per person, replaced on regeneration.
CREATE TABLE IF NOT EXISTS public.ideal_self_portraits (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  image_url  TEXT NOT NULL,
  -- Path inside the bucket. NULL when the upload failed and we fell back to
  -- an inline data URL, which is worth being able to tell apart.
  image_path TEXT,
  prompt     TEXT,
  style      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ideal_self_portraits ENABLE ROW LEVEL SECURITY;

-- Your portrait is yours. Nothing here is public.
DROP POLICY IF EXISTS ideal_self_portraits_owner ON public.ideal_self_portraits;
CREATE POLICY ideal_self_portraits_owner ON public.ideal_self_portraits
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public._touch_ideal_self_portrait()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ideal_self_portraits_touch ON public.ideal_self_portraits;
CREATE TRIGGER ideal_self_portraits_touch
BEFORE UPDATE ON public.ideal_self_portraits
FOR EACH ROW EXECUTE FUNCTION public._touch_ideal_self_portrait();

COMMENT ON TABLE public.ideal_self_portraits IS
  'One AI portrait per user. image_path is NULL when the Storage upload failed and image_url holds an inline data URL instead.';

-- =============================================================================
-- STEP 26 — backend/database/migrations/2026_common_mistakes.sql
-- =============================================================================
-- ============================================================================
-- "Top mistakes at this stage" (Odosa).
--
-- Reflections already carry a real, keyword-detected `indicators` array
-- (task_avoidance, sleep_issues, social_withdrawal, sensory_overload,
-- energy_crash — see reflection_analysis_agent.py's pattern_indicators) and a
-- context_id. Milestone ids are structural — milestone_g{goal_idx}_{dim}_{i}
-- — so the SAME context_id is shared by every user whose Nth milestone in a
-- given life dimension is this one, which is exactly what "at this stage"
-- needs: real cross-user aggregation, not per-user noise.
--
-- No invented percentages. A stage with fewer than min_samples reflections
-- returns nothing, and the UI shows nothing rather than a number built on
-- two people.
--
-- Idempotent.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_common_mistakes(
  p_context_id  TEXT,
  min_samples   INT DEFAULT 5,
  max_results   INT DEFAULT 5
)
RETURNS TABLE (
  indicator   TEXT,
  pct         REAL,
  sample_size INT
)
LANGUAGE SQL
STABLE
AS $$
  WITH scoped AS (
    SELECT r.indicators
    FROM public.reflections r
    WHERE r.context_id = p_context_id
  ),
  total AS (
    SELECT COUNT(*)::INT AS n FROM scoped
  ),
  unnested AS (
    SELECT unnest(indicators) AS indicator
    FROM scoped
  ),
  counted AS (
    SELECT indicator, COUNT(*)::INT AS n
    FROM unnested
    -- Only genuinely negative indicators belong on a "what not to do" list.
    -- 'hyperfocus' is detected from the same pipeline but is not a mistake.
    WHERE indicator IN (
      'task_avoidance', 'sleep_issues', 'social_withdrawal',
      'sensory_overload', 'energy_crash', 'meal_skipping'
    )
    GROUP BY indicator
  )
  SELECT
    c.indicator,
    ROUND((c.n::REAL / t.n) * 100)::REAL AS pct,
    t.n AS sample_size
  FROM counted c, total t
  WHERE t.n >= min_samples
  ORDER BY c.n DESC
  LIMIT max_results;
$$;

GRANT EXECUTE ON FUNCTION public.get_common_mistakes(TEXT, INT, INT) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_common_mistakes(TEXT, INT, INT) IS
  'Real, cross-user "what not to do" list per milestone stage, from reflection indicators. Empty below min_samples — never a fabricated percentage.';

-- =============================================================================
-- STEP 27 — backend/database/migrations/2026_backlog_pathways.sql
-- =============================================================================
-- ============================================================================
-- New pathway categories from Odosa's feature list, and the "Model Jet"
-- named path model.
--
-- Category shells only (title/blurb/icon), matching the existing pattern for
-- 'creative' and 'travel' in 2026_path_categories.sql — status 'coming'
-- rather than 'live'. This is deliberately NOT full curricula: writing a
-- confident-looking 4-step program for something like addiction recovery
-- without real clinical input would be actively harmful misinformation, not
-- a shortcut. The category exists so it's visible and requestable; the real
-- milestones need the team's actual expertise before they go live.
--
-- Idempotent — ON CONFLICT DO NOTHING, so this never overwrites edits already
-- made in the dashboard.
-- ============================================================================

INSERT INTO public.path_categories
  (key, title, blurb, icon, tint, icon_tint, focus_category, examples, foundations_description, foundations_seed_goals, foundations_status, sort_order)
VALUES
  ('adulting', 'Adulting for Neurodivergent Adults',
   'The everyday logistics school never taught — bills, appointments, and keeping a routine that actually holds.',
   'ListChecks', 'from-teal-50 to-white border-teal-200', 'bg-teal-100 text-teal-600', 'other',
   '["Managing bills & subscriptions","Booking your own appointments","Building a routine that sticks","Grocery & meal logistics"]',
   NULL, '[]', 'coming', 9),

  ('recovery', 'Addiction & Recovery',
   'Support for recovery, at your own pace, alongside whatever else you are working on.',
   'LifeBuoy', 'from-slate-50 to-white border-slate-200', 'bg-slate-100 text-slate-600', 'health',
   '["Finding the right support","Managing triggers","Rebuilding routines","Staying connected"]',
   NULL, '[]', 'coming', 10),

  ('nutrition', 'Healthy Eating',
   'Building a relationship with food that works for your body, your budget, and your executive function.',
   'Apple', 'from-lime-50 to-white border-lime-200', 'bg-lime-100 text-lime-600', 'health',
   '["Meal planning that survives a bad week","Sensory-friendly food swaps","Budget-friendly nutrition","Eating on a routine"]',
   NULL, '[]', 'coming', 11),

  ('veganism', 'Plant-Based Living',
   'Going vegan or plant-based without it becoming one more thing to burn out on.',
   'Leaf', 'from-green-50 to-white border-green-200', 'bg-green-100 text-green-600', 'health',
   '["Getting started without overhauling everything","Nutrition basics","Easy staple meals","Finding community"]',
   NULL, '[]', 'coming', 12),

  ('entrepreneurship', 'Entrepreneurship & ADHD/Neurodivergence',
   'Building something of your own in a way that works with your brain, not against it.',
   'Rocket', 'from-orange-50 to-white border-orange-200', 'bg-orange-100 text-orange-600', 'career',
   '["Turning a hyperfocus into a business","Systems for the parts you avoid","Finding accountability","Pricing & admin without dread"]',
   NULL, '[]', 'coming', 13),

  ('public-health', 'Public Health & Healthcare Careers',
   'Undergrad vs. medical school, nursing vs. becoming a doctor, or public health more broadly — the early decision points.',
   'Stethoscope', 'from-cyan-50 to-white border-cyan-200', 'bg-cyan-100 text-cyan-600', 'education',
   '["Undergrad prerequisites vs. med school track","Nursing vs. MD/DO paths","Public health degrees","Choosing a specialty direction"]',
   NULL, '[]', 'coming', 14)
ON CONFLICT (key) DO NOTHING;

-- ---- "Model Jet" ------------------------------------------------------------
-- Odosa's own named path model for ADHD, OCD & Depression. Inserted as
-- 'pending', NOT 'approved' — the existing path_models workflow already
-- gates visibility on approval (see 2026_path_models.sql RLS: only approved
-- rows are publicly readable). Nothing here goes live until Odosa reviews
-- and either edits or approves it herself; the content below is a neutral,
-- widely-used starting template, not a claim about her personal experience.
-- path_models has no unique constraint on (category_key, name) — it is
-- user-submitted content where two people could reasonably pick the same
-- name, so adding one was not the right fix. Idempotency here comes from an
-- explicit existence check instead of ON CONFLICT.
INSERT INTO public.path_models (category_key, name, contributor, description, seed_goals, status)
SELECT
  'recovery',
  'Model Jet',
  'Odosa (draft — pending her review)',
  'A starting template for managing ADHD, OCD and depression together, rather than as separate tracks. Draft only — needs Odosa''s own milestones and edits before this represents her actual approach.',
  '["Build one routine that covers ADHD, OCD and mood together", "Reduce the friction between the three rather than treating them separately"]',
  'pending'
WHERE NOT EXISTS (
  SELECT 1 FROM public.path_models WHERE name = 'Model Jet' AND category_key = 'recovery'
);

-- =============================================================================
-- STEP 28 — backend/database/migrations/2026_role_model_galleria.sql
-- =============================================================================


CREATE TABLE IF NOT EXISTS public.role_models (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  bio            TEXT NOT NULL,
  photo_url      TEXT,
  -- Free-text categories rather than a fixed enum, matching how Tidbits tags
  -- already work — 'Black', 'Neurodivergent', 'Parent', 'Sibling',
  -- 'Young Leader', 'Visible Minority', etc. A closed list would fight the
  -- reality that a role model belongs to more than one at once.
  categories     TEXT[] NOT NULL DEFAULT '{}',
  -- Where the claim comes from — an interview, their own writing, a
  -- verified public statement. Not required (a submitter's own mentor may
  -- have no public source), but a review queue with no way to check a claim
  -- is worse than one that at least records where it came from.
  source_url     TEXT,
  submitted_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS role_models_status_idx ON public.role_models (status);
CREATE INDEX IF NOT EXISTS role_models_categories_idx ON public.role_models USING GIN (categories);

ALTER TABLE public.role_models ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS role_models_read_approved ON public.role_models;
CREATE POLICY role_models_read_approved ON public.role_models
  FOR SELECT USING (status = 'approved');

DROP POLICY IF EXISTS role_models_read_own ON public.role_models;
CREATE POLICY role_models_read_own ON public.role_models
  FOR SELECT USING (auth.uid() = submitted_by);

DROP POLICY IF EXISTS role_models_insert_own ON public.role_models;
CREATE POLICY role_models_insert_own ON public.role_models
  FOR INSERT WITH CHECK (auth.uid() = submitted_by AND status = 'pending');

-- Approval/rejection goes through the service-role admin path, same as
-- path_models — no UPDATE policy for anon/authenticated.

COMMENT ON TABLE public.role_models IS
  'Submitted role models for Hare World''s galleria. Nothing is visible until an admin approves it — no bio about a named person ships unreviewed.';

-- =============================================================================
-- STEP 29 — servicehub-mvp/scripts/2026_resource_badges.sql
-- =============================================================================
-- Missed on first write — appended after the fact so the combined runbook
-- stays complete. Trending/Rare/Highly-Requested badges.


-- STEP 34 redefines this function with two extra output columns
-- (trending_tier, first_party). CREATE OR REPLACE cannot narrow a
-- return shape back down, only widen or leave it alone -- Postgres
-- error 42P13 if the OUT-parameter row shape changes at all. Running
-- this file standalone against a database that already has STEP 34's
-- wider version applied would hit exactly that. Drop first, same as
-- STEP 34 already does before its own redefinition, so this file is
-- safe to (re)run regardless of what came before it.
DROP FUNCTION IF EXISTS public.get_resource_badges(UUID[]);

CREATE FUNCTION public.get_resource_badges(p_resource_ids UUID[])
RETURNS TABLE (
  resource_id       UUID,
  trending          BOOLEAN,
  highly_requested  BOOLEAN,
  rare              BOOLEAN,
  saves_recent      INTEGER,
  saves_total       INTEGER,
  category_count    INTEGER
)
LANGUAGE SQL
STABLE
AS $$
  WITH target AS (
    SELECT r.id, r.category
    FROM public.resources r
    WHERE r.id = ANY(p_resource_ids)
  ),
  recent AS (
    SELECT sr.resource_id, COUNT(*)::INT AS n
    FROM public.saved_resources sr
    WHERE sr.resource_id = ANY(p_resource_ids)
      AND sr.created_at > NOW() - INTERVAL '14 days'
    GROUP BY sr.resource_id
  ),
  total AS (
    SELECT sr.resource_id, COUNT(*)::INT AS n
    FROM public.saved_resources sr
    WHERE sr.resource_id = ANY(p_resource_ids)
    GROUP BY sr.resource_id
  ),
  cat_counts AS (
    SELECT category, COUNT(*)::INT AS n
    FROM public.resources
    WHERE status = 'approved'
    GROUP BY category
  )
  SELECT
    t.id,
    COALESCE(rc.n, 0) >= 3                    AS trending,
    COALESCE(tt.n, 0) >= 10                   AS highly_requested,
    COALESCE(cc.n, 999) < 3                   AS rare,
    COALESCE(rc.n, 0),
    COALESCE(tt.n, 0),
    COALESCE(cc.n, 0)
  FROM target t
  LEFT JOIN recent rc ON rc.resource_id = t.id
  LEFT JOIN total tt ON tt.resource_id = t.id
  LEFT JOIN cat_counts cc ON cc.category = t.category;
$$;

GRANT EXECUTE ON FUNCTION public.get_resource_badges(UUID[]) TO authenticated, anon, service_role;

COMMENT ON FUNCTION public.get_resource_badges(UUID[]) IS
  'Trending/rare/highly-requested badges from real saves and category scarcity. No resource is badged without meeting a real, fixed threshold.';

-- =============================================================================
-- STEP 30 — backend/database/migrations/2026_calendar_real_dates.sql
-- =============================================================================
-- Real dates for the calendar. Additive: scheduled_date NULL keeps the
-- existing weekly-template behaviour, a set date is a one-time task.


ALTER TABLE public.calendar_tasks
  ADD COLUMN IF NOT EXISTS scheduled_date   DATE,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER
    CHECK (duration_minutes IS NULL OR (duration_minutes > 0 AND duration_minutes <= 1440));

-- "What is on screen right now" — the only query the new views make.
CREATE INDEX IF NOT EXISTS calendar_tasks_user_date_idx
  ON public.calendar_tasks (user_id, scheduled_date);

-- Recurring rows are looked up by weekday instead.
CREATE INDEX IF NOT EXISTS calendar_tasks_user_recurring_idx
  ON public.calendar_tasks (user_id, day)
  WHERE scheduled_date IS NULL;

-- Backfill duration_minutes from the human-readable string already stored.
-- Only unambiguous forms are converted; anything else stays NULL rather than
-- being assigned a made-up length.
UPDATE public.calendar_tasks
   SET duration_minutes = CASE
     WHEN duration ~* '^\s*(\d+)\s*(min|mins|minute|minutes)\s*$'
       THEN (regexp_match(duration, '(\d+)'))[1]::INT
     WHEN duration ~* '^\s*(\d+)\s*(hr|hrs|hour|hours)\s*$'
       THEN (regexp_match(duration, '(\d+)'))[1]::INT * 60
     WHEN duration ~* '^\s*(\d+)\s*\.\s*5\s*(hr|hrs|hour|hours)\s*$'
       THEN (regexp_match(duration, '(\d+)'))[1]::INT * 60 + 30
     ELSE NULL
   END
 WHERE duration_minutes IS NULL
   AND duration IS NOT NULL;

COMMENT ON COLUMN public.calendar_tasks.scheduled_date IS
  'Real calendar date for a one-time task. NULL means the row recurs weekly on `day` — which is what the path-planning agents actually generate.';
COMMENT ON COLUMN public.calendar_tasks.duration_minutes IS
  'Length in minutes, for sizing a block on the time grid. Backfilled by parsing `duration`; NULL when that string was not unambiguously parseable.';

-- =============================================================================
-- STEP 31 — backend/database/migrations/2026_bulk_suggestions.sql
-- =============================================================================
-- Mass recommending. Milestones had no user-submission path at all before
-- this; resources already have one via public.resources.


CREATE TABLE IF NOT EXISTS public.milestone_suggestions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 3 AND 200),
  description   TEXT,
  -- Life dimension, matching what the path planner emits so an approved
  -- suggestion can slot straight into a generated path.
  dimension     TEXT NOT NULL DEFAULT 'education'
                  CHECK (dimension IN ('education', 'workplace', 'relationships', 'health', 'barrier')),
  -- Which Path Market life category this belongs under. Free text rather
  -- than a foreign key: path_categories is editable content, and a
  -- suggestion should not be destroyed because a category was renamed.
  category_key  TEXT,
  submitted_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- Groups everything from one paste, so a reviewer can accept or reject a
  -- batch together and a submitter can see what they sent as one unit.
  batch_id      UUID,
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS milestone_suggestions_status_idx
  ON public.milestone_suggestions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS milestone_suggestions_owner_idx
  ON public.milestone_suggestions (submitted_by);
CREATE INDEX IF NOT EXISTS milestone_suggestions_batch_idx
  ON public.milestone_suggestions (batch_id);

ALTER TABLE public.milestone_suggestions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS milestone_suggestions_read_approved ON public.milestone_suggestions;
CREATE POLICY milestone_suggestions_read_approved ON public.milestone_suggestions
  FOR SELECT USING (status = 'approved');

DROP POLICY IF EXISTS milestone_suggestions_read_own ON public.milestone_suggestions;
CREATE POLICY milestone_suggestions_read_own ON public.milestone_suggestions
  FOR SELECT USING (auth.uid() = submitted_by);

DROP POLICY IF EXISTS milestone_suggestions_insert_own ON public.milestone_suggestions;
CREATE POLICY milestone_suggestions_insert_own ON public.milestone_suggestions
  FOR INSERT WITH CHECK (auth.uid() = submitted_by AND status = 'pending');

-- Approval goes through the service-role admin path, same as path_models.

COMMENT ON TABLE public.milestone_suggestions IS
  'User-contributed milestones from the bulk import. Nothing is publicly visible until approved — a bulk paste is exactly how a half-formed list reaches a shared catalogue.';


-- =============================================================================
-- STEP 32 — backend/database/migrations/2026_llm_usage.sql
-- =============================================================================
-- LLM usage ledger for the model harness. Limits were counted in process
-- memory, so Render's free tier wiped them on every sleep: the usage panel
-- read 0 tokens however much a user had generated, and the daily cap reset
-- with it. Multiple workers each held their own count, making the real limit
-- limit × worker count.

CREATE TABLE IF NOT EXISTS public.llm_usage (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL = signed-out caller. Those share one bucket by design; without it a
  -- client could mint a new identity per request to reset its own limit.
  user_id           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  model_id          TEXT NOT NULL,
  agent_id          TEXT,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens      INTEGER GENERATED ALWAYS AS (prompt_tokens + completion_tokens) STORED,
  -- NULL when this model has no configured price. Not zero: zero would read as
  -- "this call was free", which is a different claim.
  cost_usd          NUMERIC(12, 6),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS llm_usage_user_time_idx
  ON public.llm_usage (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS llm_usage_time_idx
  ON public.llm_usage (created_at DESC);

ALTER TABLE public.llm_usage ENABLE ROW LEVEL SECURITY;

-- Writes go through the service role only: a client that could insert here
-- could also inflate someone else's spend.
DROP POLICY IF EXISTS llm_usage_read_own ON public.llm_usage;
CREATE POLICY llm_usage_read_own ON public.llm_usage
  FOR SELECT USING (auth.uid() = user_id);

COMMENT ON TABLE public.llm_usage IS
  'One row per LLM call, for spend limits that survive a restart. Daily totals are summed from rows rather than kept as a counter, so a lost write cannot corrupt an unrecoverable total.';
COMMENT ON COLUMN public.llm_usage.cost_usd IS
  'NULL when the model had no configured price in MODEL_PRICING. Never a guessed figure.';


-- =============================================================================
-- STEP 33 — backend/database/migrations/2026_commitment_stat.sql
-- =============================================================================
-- Commitment: a fifth Life Stat, and the only nullable one. It measures whether
-- someone keeps coming back over weeks, so it cannot be computed until an
-- account has history — and a new user must not be shown "Commitment 0/10" for
-- the crime of having just signed up. NULL means "not enough history yet",
-- which is a different statement from a low score.
--
-- Requires database/life_stats.sql to have been run first.

ALTER TABLE public.life_stats_snapshots
  ADD COLUMN IF NOT EXISTS commitment smallint
    CHECK (commitment IS NULL OR commitment BETWEEN 0 AND 100);

COMMENT ON COLUMN public.life_stats_snapshots.commitment IS
  'Consistency over a 28-day window. NULL when the account is too new to judge — not the same as a score of 0.';

-- =============================================================================
-- STEP 34 — backend/database/migrations/2026_resourcehub_filters.sql
-- =============================================================================
-- Connection Type to Norm, Age Range, Autinerary's Own, commentary source,
-- and time-tiered Trending. Each filter gets real data to stand on first.


-- ---- Connection Type to Norm ------------------------------------------------
-- Odosa asked for 12 granular connection types. The existing 4-tier
-- relationship weighting (lived 1.0 / direct 0.6 / indirect 0.35 / ally 0.15)
-- is NOT replaced — the granular type sits alongside it and maps onto a tier,
-- so all existing weighted averages keep working untouched.
--
-- Note "undiagnosed_identifying" and "undiagnosed_unsure" both map to `lived`.
-- That is deliberate and matches the standing rule: assessment is expensive
-- and often inaccessible, so self-identification is valid here and is never
-- weighted below a diagnosis.
ALTER TABLE public.user_barriers
  ADD COLUMN IF NOT EXISTS connection_type TEXT
    CHECK (connection_type IS NULL OR connection_type IN (
      'diagnosed', 'undiagnosed_identifying', 'undiagnosed_unsure',
      'parent_guardian', 'sibling', 'caretaker',
      'educator', 'employer', 'coworker', 'therapist', 'researcher',
      'ally'
    ));

CREATE INDEX IF NOT EXISTS user_barriers_connection_type_idx
  ON public.user_barriers (user_id, connection_type);

-- Backfill the granular type from the coarse tier already on the row, so
-- existing users are not blanked. Only the unambiguous mappings are set;
-- 'lived' stays NULL because we cannot tell diagnosed from self-identifying
-- retroactively, and guessing would put words in someone's mouth about their
-- own diagnosis.
UPDATE public.user_barriers
   SET connection_type = CASE relationship
     WHEN 'ally' THEN 'ally'
     ELSE NULL
   END
 WHERE connection_type IS NULL
   AND relationship = 'ally';

-- Which tier a granular type carries, so weighting stays single-sourced.
CREATE OR REPLACE FUNCTION public.connection_type_tier(p_type TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_type
    WHEN 'diagnosed'               THEN 'lived'
    WHEN 'undiagnosed_identifying' THEN 'lived'
    WHEN 'undiagnosed_unsure'      THEN 'lived'
    WHEN 'parent_guardian'         THEN 'direct_support'
    WHEN 'sibling'                 THEN 'direct_support'
    WHEN 'caretaker'               THEN 'direct_support'
    WHEN 'educator'                THEN 'indirect_support'
    WHEN 'employer'                THEN 'indirect_support'
    WHEN 'coworker'                THEN 'indirect_support'
    WHEN 'therapist'               THEN 'indirect_support'
    WHEN 'researcher'              THEN 'indirect_support'
    WHEN 'ally'                    THEN 'ally'
    ELSE 'lived'
  END;
$$;

GRANT EXECUTE ON FUNCTION public.connection_type_tier(TEXT) TO authenticated, anon, service_role;

-- Snapshot on ratings, same denormalisation reason as rater_relationships:
-- RLS blocks reading another rater's profile at render time.
ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS rater_connection_types JSONB NOT NULL DEFAULT '{}';

-- ---- Age Range --------------------------------------------------------------
-- Which age bands a resource actually serves. An array because most serve
-- several, and an empty array means "not stated" — which the UI must show as
-- unknown rather than quietly treating as "serves everyone".
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS age_ranges TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS resources_age_ranges_idx
  ON public.resources USING GIN (age_ranges);

COMMENT ON COLUMN public.resources.age_ranges IS
  'Age bands served: babies_0_4, children_5_8, preteens_9_12, teens_13_17, young_adults_18_30, adults_30_45, adults_45_65, seniors_65_plus. Empty = not stated, which is NOT the same as serves-everyone.';

-- ---- Autinerary's Own -------------------------------------------------------
-- First-party resources. Admin-set only: there is no user-facing write path,
-- because a self-applied "official" badge is worth nothing.
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS is_first_party BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS resources_first_party_idx
  ON public.resources (is_first_party) WHERE is_first_party = TRUE;

-- ---- Commentary provenance --------------------------------------------------
-- Odosa: commentaries need a source and a direct URL to the original post.
-- Without these a commentary is an unattributed quote, which is both less
-- useful and a credit problem.
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS source_type TEXT
    CHECK (source_type IS NULL OR source_type IN (
      'news',
      'reddit', 'twitter', 'facebook',
      'youtube', 'tiktok', 'instagram',
      'tidbits', 'other'
    )),
  ADD COLUMN IF NOT EXISTS source_url TEXT;

CREATE INDEX IF NOT EXISTS resources_source_type_idx
  ON public.resources (source_type) WHERE source_type IS NOT NULL;

-- ---- Special Tags: time-tiered trending -------------------------------------
-- Odosa asked for Trending split into Today (bronze), This week (silver),
-- This month (gold), This year (platinum). Longer sustained interest is the
-- rarer achievement, hence platinum at the top.
--
-- Replaces get_resource_badges from STEP 29, keeping its existing columns so
-- current callers do not break, and adding the tier. A resource returns ONE
-- trending tier — the highest it genuinely meets — rather than four badges.
--
-- Thresholds are fixed and real. Nothing is badged for merely existing.
-- Postgres refuses CREATE OR REPLACE when the OUT-parameter row shape
-- changes (here: adding trending_tier and first_party to STEP 29's
-- columns), so the old signature has to be dropped explicitly first.
-- IF EXISTS keeps this safe to re-run.
DROP FUNCTION IF EXISTS public.get_resource_badges(UUID[]);

CREATE FUNCTION public.get_resource_badges(p_resource_ids UUID[])
RETURNS TABLE (
  resource_id       UUID,
  trending          BOOLEAN,
  trending_tier     TEXT,
  highly_requested  BOOLEAN,
  rare              BOOLEAN,
  first_party       BOOLEAN,
  saves_recent      INTEGER,
  saves_total       INTEGER,
  category_count    INTEGER
)
LANGUAGE SQL
STABLE
AS $$
  WITH target AS (
    SELECT r.id, r.category, r.is_first_party
    FROM public.resources r
    WHERE r.id = ANY(p_resource_ids)
  ),
  windows AS (
    SELECT
      sr.resource_id,
      COUNT(*) FILTER (WHERE sr.created_at > NOW() - INTERVAL '1 day')::INT   AS d1,
      COUNT(*) FILTER (WHERE sr.created_at > NOW() - INTERVAL '7 days')::INT  AS d7,
      COUNT(*) FILTER (WHERE sr.created_at > NOW() - INTERVAL '30 days')::INT AS d30,
      COUNT(*) FILTER (WHERE sr.created_at > NOW() - INTERVAL '365 days')::INT AS d365,
      COUNT(*)::INT AS total
    FROM public.saved_resources sr
    WHERE sr.resource_id = ANY(p_resource_ids)
    GROUP BY sr.resource_id
  ),
  cat_counts AS (
    SELECT category, COUNT(*)::INT AS n
    FROM public.resources
    WHERE status = 'approved'
    GROUP BY category
  )
  SELECT
    t.id,
    -- Trending at all = meets the lowest tier.
    COALESCE(w.d1, 0) >= 3 OR COALESCE(w.d7, 0) >= 10
      OR COALESCE(w.d30, 0) >= 25 OR COALESCE(w.d365, 0) >= 100    AS trending,
    -- Highest tier genuinely met, hardest first.
    CASE
      WHEN COALESCE(w.d365, 0) >= 100 THEN 'platinum'
      WHEN COALESCE(w.d30, 0)  >= 25  THEN 'gold'
      WHEN COALESCE(w.d7, 0)   >= 10  THEN 'silver'
      WHEN COALESCE(w.d1, 0)   >= 3   THEN 'bronze'
      ELSE NULL
    END                                                            AS trending_tier,
    COALESCE(w.total, 0) >= 10                                     AS highly_requested,
    COALESCE(cc.n, 999) < 3                                        AS rare,
    COALESCE(t.is_first_party, FALSE)                              AS first_party,
    COALESCE(w.d7, 0),
    COALESCE(w.total, 0),
    COALESCE(cc.n, 0)
  FROM target t
  LEFT JOIN windows w ON w.resource_id = t.id
  LEFT JOIN cat_counts cc ON cc.category = t.category;
$$;

GRANT EXECUTE ON FUNCTION public.get_resource_badges(UUID[]) TO authenticated, anon, service_role;

COMMENT ON FUNCTION public.get_resource_badges(UUID[]) IS
  'Trending (tiered bronze/silver/gold/platinum by sustained saves), rare, highly-requested and first-party badges. Every tier has a fixed real threshold; nothing is badged for existing.';

-- =============================================================================
-- STEP 35 — backend/database/migrations/2026_tidbits_quoted_comments.sql
-- =============================================================================
-- "Comment on" a highlighted passage. Quote stored as text, not offsets.


ALTER TABLE public.community_answers
  -- The passage this reply is responding to. NULL = an ordinary reply to the
  -- whole post, which stays the default.
  ADD COLUMN IF NOT EXISTS quoted_text TEXT
    CHECK (quoted_text IS NULL OR length(trim(quoted_text)) BETWEEN 1 AND 1000);

CREATE INDEX IF NOT EXISTS community_answers_quoted_idx
  ON public.community_answers (post_id)
  WHERE quoted_text IS NOT NULL;

COMMENT ON COLUMN public.community_answers.quoted_text IS
  'The passage a reader highlighted and replied to. Stored as text, not offsets, so an author editing the post cannot silently repoint every quote at the wrong words.';


-- STEP 36 — backend/database/migrations/2026_helpful_votes.sql
-- ==================================================================

-- =====================================================================
-- One "Helpful" vote per person per review
--
-- ratings.helpful_count was a bare integer that any POST could increment.
-- A tester found they could hold down the Helpful button and drive a
-- review's count up without limit, which also skews "Most Helpful" sort
-- and the helpful_total in the badge rollups. There was no record of who
-- had voted, so there was nothing to check a second click against.
--
-- This adds that record. helpful_count stays and keeps its current
-- values -- existing counts are real signal we are not discarding, and
-- they cannot be attributed retroactively. From here the column is
-- maintained by trigger from the votes table, so it can only move by one
-- per person per review, in either direction.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.rating_helpful_votes (
  rating_id  UUID        NOT NULL REFERENCES public.ratings(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rating_id, user_id)
);

COMMENT ON TABLE public.rating_helpful_votes IS
  'One row per person per review marked helpful. The composite primary key is what makes the Helpful button unspammable.';

CREATE INDEX IF NOT EXISTS rating_helpful_votes_user_idx
  ON public.rating_helpful_votes (user_id);

-- ---------------------------------------------------------------
-- Keep ratings.helpful_count in step with the votes table.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_rating_helpful_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.ratings
       SET helpful_count = COALESCE(helpful_count, 0) + 1
     WHERE id = NEW.rating_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    -- GREATEST guards the floor: un-voting must never push a count
    -- negative, including against counts that predate this table.
    UPDATE public.ratings
       SET helpful_count = GREATEST(0, COALESCE(helpful_count, 0) - 1)
     WHERE id = OLD.rating_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS rating_helpful_votes_sync ON public.rating_helpful_votes;
CREATE TRIGGER rating_helpful_votes_sync
  AFTER INSERT OR DELETE ON public.rating_helpful_votes
  FOR EACH ROW EXECUTE FUNCTION public.sync_rating_helpful_count();

-- ---------------------------------------------------------------
-- Row-level security: everyone can see the tallies, you only control
-- your own vote.
-- ---------------------------------------------------------------
ALTER TABLE public.rating_helpful_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "helpful_votes_select_all" ON public.rating_helpful_votes;
CREATE POLICY "helpful_votes_select_all"
  ON public.rating_helpful_votes FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "helpful_votes_insert_own" ON public.rating_helpful_votes;
CREATE POLICY "helpful_votes_insert_own"
  ON public.rating_helpful_votes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "helpful_votes_delete_own" ON public.rating_helpful_votes;
CREATE POLICY "helpful_votes_delete_own"
  ON public.rating_helpful_votes FOR DELETE
  USING (auth.uid() = user_id);


-- STEP 37 — backend/database/migrations/2026_pending_request_identity.sql
-- ==================================================================

-- =====================================================================
-- You can see who is asking to connect with you
--
-- The profiles_read policy let you read a profile when it was yours,
-- when it was marked discoverable, or when you were already CONNECTED.
-- A pending request is none of those. So when someone with
-- discoverable = false sent a friend request, the recipient could not
-- read the requester's profile at all, and the inbox fell back to the
-- name stored on the connection row -- which is the name the requester
-- typed for the RECIPIENT. Testers saw their own name on the request.
--
-- Being asked to connect is itself consent to be identified to the
-- person you asked: you cannot sensibly accept or decline a request
-- from someone you are not allowed to see. This extends the policy to
-- pending rows in either direction, and no further -- a pending request
-- reveals a profile only to the two people in it.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

DROP POLICY IF EXISTS "profiles_read" ON public.profiles;
CREATE POLICY "profiles_read"
  ON public.profiles
  FOR SELECT
  USING (
    id = auth.uid()
    OR discoverable = true
    OR EXISTS (
      SELECT 1 FROM public.social_connections sc
      WHERE sc.status IN ('connected', 'pending')
        AND (
          (sc.owner_id = auth.uid() AND sc.target_user_id = profiles.id)
          OR (sc.target_user_id = auth.uid() AND sc.owner_id = profiles.id)
        )
    )
  );

COMMENT ON POLICY "profiles_read" ON public.profiles IS
  'Readable when it is yours, when it is discoverable, or when a connection row links you to it -- connected or pending. Pending is included so the person deciding on a friend request can see who sent it.';


-- ---------------------------------------------------------------
-- Backfill: clear the placeholder role on already-accepted rows.
--
-- `role` is a human-readable subtitle, but sending a request filled it
-- with the literal text 'Pending Request'. Accept only ever flipped
-- `status`, so connections that have been accepted for weeks still read
-- "Pending Request" on the card.
--
-- This clears that text on CONNECTED rows only, and only where it is
-- exactly one of the two placeholders the app writes. A role anybody
-- actually typed is left untouched, and no row is removed.
-- ---------------------------------------------------------------
UPDATE public.social_connections
   SET role = ''
 WHERE status = 'connected'
   AND trim(role) IN ('Pending Request', 'Pending Connection');


-- STEP 38 — backend/database/migrations/2026_sensory_scans.sql
-- ==================================================================

-- =====================================================================
-- Sensory scans: measured conditions at a physical venue
--
-- A phone already carries the sensors needed to measure the two parts
-- of sensory load that are objectively measurable: sound and light.
-- Everything here is DERIVED. No audio, no video and no image is ever
-- stored or transmitted; there is deliberately nowhere to put one. The
-- capture runs in the browser, produces a handful of numbers, and the
-- numbers are what travels.
--
-- The design point that matters: there is no "autism-friendly score"
-- column, and there must never be one. Sensory need is bidirectional.
-- One autistic person is hypersensitive to sound and another is
-- hyposensitive and seeks it out, so a low reading is good for one and
-- bad for the other. A single score would be confidently wrong for a
-- large share of users. Measurements are stored raw and interpreted
-- per person against their own profile at read time.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

-- -------------------------------------------------------------------
-- 1. What a person finds hard, so measurements can be interpreted
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_sensory_profile (
  user_id                 UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

  -- 'hyper' finds it too much, 'hypo' seeks more of it, 'neutral' unbothered.
  sound_sensitivity       TEXT NOT NULL DEFAULT 'neutral'
                            CHECK (sound_sensitivity IN ('hyper','neutral','hypo')),
  -- Separate from level, because unpredictability is its own problem.
  sudden_noise_difficulty BOOLEAN NOT NULL DEFAULT false,
  comfortable_db_max      SMALLINT CHECK (comfortable_db_max BETWEEN 30 AND 120),
  comfortable_db_min      SMALLINT CHECK (comfortable_db_min BETWEEN 0 AND 90),

  -- Nobody seeks out flicker, so this one is not bidirectional.
  flicker_sensitivity     TEXT NOT NULL DEFAULT 'neutral'
                            CHECK (flicker_sensitivity IN ('hyper','neutral')),
  brightness_sensitivity  TEXT NOT NULL DEFAULT 'neutral'
                            CHECK (brightness_sensitivity IN ('hyper','neutral','hypo')),
  comfortable_lux_max     INTEGER CHECK (comfortable_lux_max BETWEEN 10 AND 100000),
  comfortable_lux_min     INTEGER CHECK (comfortable_lux_min BETWEEN 0 AND 10000),

  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT sensible_db_range  CHECK (comfortable_db_min  IS NULL OR comfortable_db_max  IS NULL
                                       OR comfortable_db_min  < comfortable_db_max),
  CONSTRAINT sensible_lux_range CHECK (comfortable_lux_min IS NULL OR comfortable_lux_max IS NULL
                                       OR comfortable_lux_min < comfortable_lux_max)
);

COMMENT ON TABLE public.user_sensory_profile IS
  'How one person experiences sound and light. Used to interpret venue_scans for them. Never aggregated across users.';

-- -------------------------------------------------------------------
-- 2. One scan of one venue at one moment
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_scans (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id               UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id                   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scanned_at                TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Local wall-clock at the venue. A cafe at 08:00 and the same cafe at
  -- 13:00 are different places, so every reading is filed by when it was
  -- taken rather than averaged into one meaningless figure.
  local_hour                SMALLINT NOT NULL CHECK (local_hour BETWEEN 0 AND 23),
  day_of_week               SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  duration_seconds          SMALLINT NOT NULL CHECK (duration_seconds BETWEEN 5 AND 300),

  -- ---- Sound. Null when the scan was light-only. ----
  -- Percentile levels are the standard way to describe a soundscape:
  -- L90 is the floor you always hear, L10 is the level the loud moments
  -- reach. The gap between them is how spiky the room is, and the gap
  -- predicts distress better than the average does.
  sound_median_db           NUMERIC(5,2) CHECK (sound_median_db BETWEEN 0 AND 140),
  sound_l10_db              NUMERIC(5,2) CHECK (sound_l10_db    BETWEEN 0 AND 140),
  sound_l90_db              NUMERIC(5,2) CHECK (sound_l90_db    BETWEEN 0 AND 140),
  sound_peak_db             NUMERIC(5,2) CHECK (sound_peak_db   BETWEEN 0 AND 140),
  -- Sudden loud events per minute, and how abruptly sound arrives.
  sound_peak_events_per_min NUMERIC(6,2) CHECK (sound_peak_events_per_min >= 0),
  sound_onset_rate          NUMERIC(6,2) CHECK (sound_onset_rate >= 0),

  -- ---- Light. Null when the scan was sound-only. ----
  light_lux                 NUMERIC(9,2) CHECK (light_lux >= 0),
  -- Mains lighting flickers at 100 or 120 Hz. Modulation depth is how
  -- deep the dip is; shallow flicker is usually unnoticed, deep flicker
  -- is what causes headache and fatigue.
  flicker_hz                NUMERIC(6,2) CHECK (flicker_hz >= 0),
  flicker_modulation_pct    NUMERIC(5,2) CHECK (flicker_modulation_pct BETWEEN 0 AND 100),
  light_kelvin              INTEGER CHECK (light_kelvin BETWEEN 1000 AND 20000),

  -- ---- How much to trust this reading ----
  device_model              TEXT,
  calibration_offset_db     NUMERIC(5,2) NOT NULL DEFAULT 0,
  calibration_source        TEXT NOT NULL DEFAULT 'uncalibrated'
                              CHECK (calibration_source IN ('uncalibrated','model_table','user_calibrated')),
  confidence                NUMERIC(3,2) NOT NULL DEFAULT 0.5
                              CHECK (confidence BETWEEN 0 AND 1),
  notes                     TEXT CHECK (notes IS NULL OR length(notes) <= 500),

  -- A scan that measured nothing is not a scan.
  CONSTRAINT scan_measured_something CHECK (
    sound_median_db IS NOT NULL OR light_lux IS NOT NULL OR flicker_hz IS NOT NULL
  )
);

COMMENT ON TABLE public.venue_scans IS
  'Derived sound and light measurements for a venue. No raw audio, video or images are stored here or anywhere else; capture is on-device and only these numbers leave it.';

CREATE INDEX IF NOT EXISTS venue_scans_resource_idx
  ON public.venue_scans (resource_id, local_hour);
CREATE INDEX IF NOT EXISTS venue_scans_user_idx
  ON public.venue_scans (user_id, scanned_at DESC);

-- One person should not be able to flood a venue's average by standing
-- there scanning. At most one scan per person per venue per hour block.
-- date_trunc over a timestamptz is only STABLE, because the answer
-- depends on the session timezone, and an index expression has to be
-- IMMUTABLE. Pinning to UTC first yields a plain timestamp, which is.
CREATE UNIQUE INDEX IF NOT EXISTS venue_scans_one_per_hour
  ON public.venue_scans (resource_id, user_id, (date_trunc('hour', scanned_at AT TIME ZONE 'UTC')));

-- -------------------------------------------------------------------
-- 3. Row-level security
--
-- Scans are a shared public good: anyone can read them, because the
-- point is that other people benefit from your reading. But a sensory
-- profile is health-adjacent information about one person and is
-- readable only by them.
-- -------------------------------------------------------------------
ALTER TABLE public.venue_scans          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sensory_profile ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_scans_select_all ON public.venue_scans;
CREATE POLICY venue_scans_select_all
  ON public.venue_scans FOR SELECT USING (true);

DROP POLICY IF EXISTS venue_scans_insert_own ON public.venue_scans;
CREATE POLICY venue_scans_insert_own
  ON public.venue_scans FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS venue_scans_update_own ON public.venue_scans;
CREATE POLICY venue_scans_update_own
  ON public.venue_scans FOR UPDATE
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS venue_scans_delete_own ON public.venue_scans;
CREATE POLICY venue_scans_delete_own
  ON public.venue_scans FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS sensory_profile_own ON public.user_sensory_profile;
CREATE POLICY sensory_profile_own
  ON public.user_sensory_profile FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- -------------------------------------------------------------------
-- 4. Venue summary, bucketed by time of day
--
-- Returns one row per part of the day that actually has readings. The
-- scan_count travels with every row on purpose: the caller must be able
-- to say "from 2 scans" rather than presenting two readings with the
-- same confidence as fifty.
-- -------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_venue_sensory(UUID);
CREATE OR REPLACE FUNCTION public.get_venue_sensory(resource_id_in UUID)
RETURNS TABLE (
  time_bucket            TEXT,
  scan_count             INT,
  median_db              NUMERIC,
  l10_db                 NUMERIC,
  l90_db                 NUMERIC,
  peak_db                NUMERIC,
  peak_events_per_min    NUMERIC,
  onset_rate             NUMERIC,
  lux                    NUMERIC,
  flicker_hz             NUMERIC,
  flicker_modulation_pct NUMERIC,
  kelvin                 NUMERIC,
  last_scanned_at        TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN vs.local_hour >= 6  AND vs.local_hour < 11 THEN 'morning'
      WHEN vs.local_hour >= 11 AND vs.local_hour < 14 THEN 'midday'
      WHEN vs.local_hour >= 14 AND vs.local_hour < 17 THEN 'afternoon'
      WHEN vs.local_hour >= 17 AND vs.local_hour < 22 THEN 'evening'
      ELSE 'night'
    END                                                        AS time_bucket,
    COUNT(*)::INT                                              AS scan_count,
    -- Medians, not means: one passing motorbike should not redefine a cafe.
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.sound_median_db::DOUBLE PRECISION)::NUMERIC           AS median_db,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.sound_l10_db::DOUBLE PRECISION)::NUMERIC              AS l10_db,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.sound_l90_db::DOUBLE PRECISION)::NUMERIC              AS l90_db,
    MAX(vs.sound_peak_db)                                                     AS peak_db,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.sound_peak_events_per_min::DOUBLE PRECISION)::NUMERIC AS peak_events_per_min,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.sound_onset_rate::DOUBLE PRECISION)::NUMERIC          AS onset_rate,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.light_lux::DOUBLE PRECISION)::NUMERIC                 AS lux,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.flicker_hz::DOUBLE PRECISION)::NUMERIC                AS flicker_hz,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.flicker_modulation_pct::DOUBLE PRECISION)::NUMERIC    AS flicker_modulation_pct,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY vs.light_kelvin::DOUBLE PRECISION)::NUMERIC     AS kelvin,
    MAX(vs.scanned_at)                                                        AS last_scanned_at
  FROM public.venue_scans vs
  WHERE vs.resource_id = resource_id_in
  GROUP BY 1
  ORDER BY 1;
$$;

COMMENT ON FUNCTION public.get_venue_sensory(UUID) IS
  'Per-time-of-day sensory summary for one venue. Medians rather than means so a single passing lorry does not redefine the room. scan_count is returned so callers can disclose how thin the evidence is.';


-- STEP 39 — backend/database/migrations/2026_imported_venues.sql
-- ==================================================================

-- =====================================================================
-- Imported venues: provenance, de-duplication and freshness
--
-- ResourceHub can be seeded from open data rather than typed in by
-- hand. Three things have to be true before that is safe.
--
-- 1. Provenance. Every imported row has to say where it came from and
--    carry the credit its licence requires. OpenStreetMap is ODbL,
--    which means attribution is a condition of use, not a courtesy.
--
-- 2. De-duplication. An import that runs twice must not double the
--    directory, so the external identifier is unique.
--
-- 3. Freshness. This matters more here than in most products. Someone
--    plans a trip around a service, travels there, and finds it closed.
--    For the people this is built for that is not a minor annoyance, it
--    is a wasted day and a bad one. So an imported row records when it
--    was last confirmed against its source, and the interface can go
--    quiet about anything stale instead of pretending to know.
--
-- What is deliberately NOT imported: anything about how accessible or
-- autism-friendly a place is. A survey of 286 real venues in central
-- Toronto found names on 97% of them, wheelchair tags on 16%, and
-- hearing loops, quiet rooms or autism tags on none at all. That data
-- does not exist to import. Inventing it from an amenity type would be
-- fabrication of exactly the kind this product exists to replace, so
-- imported venues arrive as a place with an address and nothing more.
-- What it is like inside comes from ratings and sensory scans.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

-- Widen source_type to cover open data. The previous list only had
-- social and news origins, because until now everything came from a
-- person posting a link.
ALTER TABLE public.resources
  DROP CONSTRAINT IF EXISTS resources_source_type_check;

ALTER TABLE public.resources
  ADD CONSTRAINT resources_source_type_check
    CHECK (source_type IS NULL OR source_type IN (
      'news',
      'reddit', 'twitter', 'facebook',
      'youtube', 'tiktok', 'instagram',
      'tidbits',
      'openstreetmap', 'open_data', 'operator',
      'other'
    ));

ALTER TABLE public.resources
  -- Stable identifier at the source, e.g. 'osm:node/1234567'. Distinct
  -- from source_url because a site can reorganise its URLs without the
  -- underlying record changing identity.
  ADD COLUMN IF NOT EXISTS source_ref TEXT,
  -- The credit line the licence obliges us to display.
  ADD COLUMN IF NOT EXISTS source_attribution TEXT,
  -- Last time this row was confirmed to still match its source.
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

COMMENT ON COLUMN public.resources.source_ref IS
  'Stable identifier at the origin, e.g. osm:node/1234567. Unique, so re-running an import updates rather than duplicates.';
COMMENT ON COLUMN public.resources.source_attribution IS
  'Credit line required by the source licence. ODbL makes this a condition of use, not a courtesy.';
COMMENT ON COLUMN public.resources.last_verified_at IS
  'When this row was last confirmed against its source. Someone travelling to a service that closed is a wasted day, so the UI goes quiet on stale rows rather than pretending to know.';

-- One row per external record. This is what makes re-import idempotent.
CREATE UNIQUE INDEX IF NOT EXISTS resources_source_ref_key
  ON public.resources (source_ref) WHERE source_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS resources_last_verified_idx
  ON public.resources (last_verified_at) WHERE last_verified_at IS NOT NULL;


-- STEP 40 — backend/database/migrations/2026_source_ref_conflict_fix.sql
-- ==================================================================

-- =====================================================================
-- Fix: resources.source_ref could never actually be used as an upsert
-- conflict target
--
-- STEP 39 added a UNIQUE INDEX on source_ref, but made it PARTIAL:
--   CREATE UNIQUE INDEX ... ON resources (source_ref)
--     WHERE source_ref IS NOT NULL;
--
-- Postgres can only use a partial unique index for ON CONFLICT
-- inference when the INSERT statement's own ON CONFLICT clause repeats
-- that exact WHERE predicate. Supabase's JS client -- and PostgREST's
-- upsert() in general -- issues ON CONFLICT with a bare column list and
-- has no way to also supply a predicate, so it could never match this
-- index. The result: every venue-import upsert batch failed with
-- "there is no unique or exclusion constraint matching the ON CONFLICT
-- specification", and a real run over 20 cities found 9,620 usable
-- OpenStreetMap venues and wrote zero of them.
--
-- The partial predicate was never actually necessary. Standard SQL
-- uniqueness semantics already treat NULL as distinct from every other
-- NULL, so a PLAIN (non-partial) UNIQUE constraint on a nullable column
-- already allows unlimited rows with source_ref = NULL -- which is
-- every resource that was not imported from an external source. That
-- was the entire reason the index was made partial in the first place,
-- and it was redundant.
--
-- This drops the unusable partial index and replaces it with a real
-- UNIQUE constraint carrying the same name, so it is now a valid
-- inference target for ON CONFLICT (source_ref).
--
-- Idempotent from EITHER starting state: a bare partial index (never
-- run before) or an existing real constraint (already run once). See
-- the note below on why the order of the two DROPs matters -- getting
-- it backwards is what broke re-running this file at all.
-- =====================================================================

-- Constraint first, index second. A UNIQUE constraint is backed by an
-- index of the SAME NAME, and Postgres refuses `DROP INDEX` on an index
-- a constraint owns -- "cannot drop index ... because constraint ...
-- requires it, HINT: drop the constraint instead". That is exactly what
-- running this file a second time hit: the first run had already turned
-- resources_source_ref_key from a bare index into a real constraint, so
-- the DROP INDEX line that worked the first time failed the second.
-- Dropping the constraint first removes its backing index automatically,
-- so this now succeeds whichever shape the object is currently in --
-- and the second line's IF EXISTS makes it a no-op the rest of the time.
ALTER TABLE public.resources
  DROP CONSTRAINT IF EXISTS resources_source_ref_key;

DROP INDEX IF EXISTS public.resources_source_ref_key;

ALTER TABLE public.resources
  ADD CONSTRAINT resources_source_ref_key UNIQUE (source_ref);

COMMENT ON CONSTRAINT resources_source_ref_key ON public.resources IS
  'Real unique constraint, not a partial index -- PostgREST upsert(onConflict: "source_ref") can only target a plain constraint, and NULL source_ref values already do not collide with each other under normal SQL semantics, so no partial predicate was needed.';


-- STEP 41 — backend/database/migrations/2026_resource_photos.sql
-- ==================================================================

-- =====================================================================
-- Resource photos: real where one exists, honestly generic where not
--
-- A survey of 1,440 venues in the same categories this app imports
-- found direct OSM image tags on 0.1% of them -- essentially none.
-- But 9.4% carry a `wikidata` tag, and of those, 75.6% resolve to a
-- real photo via Wikidata's P18 (image) property, which is always
-- sourced from Wikimedia Commons under a free licence. Net: about 7%
-- of venues can get a genuine, correctly-licensed photo of the actual
-- building at zero cost. The other ~93% get nothing real to show,
-- because nothing real exists to show.
--
-- image_url already exists on resources and now carries either kind of
-- image. The two columns below are what keep the difference honest:
-- image_is_generic tells the UI whether it is looking at a photo of
-- THIS venue or a category illustration, and image_attribution carries
-- the credit a real photo's licence requires. Wikimedia Commons
-- licences (CC-BY-SA, CC-BY, and outright public domain) all permit
-- reuse, but several require attribution as a condition, so this is
-- not optional for the real-photo rows.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS image_is_generic BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS image_attribution TEXT;

COMMENT ON COLUMN public.resources.image_is_generic IS
  'TRUE when image_url is a category illustration, not a photo of this specific venue. The UI must never present a generic image as though it depicts the real place -- that would be the same fabrication this column exists to prevent.';
COMMENT ON COLUMN public.resources.image_attribution IS
  'Credit line for a real photo sourced from Wikimedia Commons. NULL for generic images, which need none. Several Commons licences make attribution a condition of reuse, not a courtesy.';

CREATE INDEX IF NOT EXISTS resources_image_generic_idx
  ON public.resources (image_is_generic);


-- STEP 42 — backend/database/migrations/2026_embedding_text_version.sql
-- ==================================================================

-- =====================================================================
-- Record which text each profile embedding was built from
--
-- Pattern Recognition used to embed the stringified onboarding dict,
-- email and user id included. It now embeds an anonymised summary built
-- by backend/core/embedding_privacy.py. Vectors built from the two texts
-- live in different parts of the embedding space and are not comparable:
-- cosine similarity between an old-text vector and a new-text vector
-- measures the difference in the text, not the difference in the people.
--
-- This column says which text a row came from, so the backfill script
-- can re-embed only the stale rows and the retrieval experiments can
-- refuse to mix versions.
--
--   NULL       built from the original raw text (every row before this)
--   'anon-v1'  built from build_embedding_text, first version
--
-- Nullable on purpose: existing rows genuinely do not have a version, and
-- inventing one for them would hide exactly the thing this column exists
-- to expose.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.pattern_user_embeddings
  ADD COLUMN IF NOT EXISTS embedding_text_version TEXT;

COMMENT ON COLUMN public.pattern_user_embeddings.embedding_text_version IS
  'Which outbound text the embedding was built from. NULL = legacy raw text (included email and id); anon-v1 = anonymised summary from core/embedding_privacy.py. Vectors from different versions are not comparable.';

CREATE INDEX IF NOT EXISTS pattern_user_embeddings_text_version_idx
  ON public.pattern_user_embeddings (embedding_text_version);


-- STEP 43 — backend/database/migrations/2026_pattern_field_embeddings.sql
-- ==================================================================

-- =====================================================================
-- Per-field profile embeddings (Pattern Recognition experiment, arm 4)
--
-- pattern_user_embeddings holds ONE vector per user, built from goals and
-- conditions joined into a single string. This table holds one vector per
-- user PER FIELD -- goals and conditions embedded separately -- so the two
-- approaches can be compared side by side. It adds to the existing table;
-- nothing reads or writes pattern_user_embeddings differently because of it.
--
-- Experiment-only. Production retrieval does not use this table, and
-- onboarding does not write to it: scripts/embed_pattern_fields.py fills
-- it, and is re-run before each experiment.
--
-- Two things the existing table lacks, added here on purpose:
--
--   * A foreign key with ON DELETE CASCADE. pattern_user_embeddings.user_id
--     has none, so nothing removes a vector when its account is deleted --
--     the orphaned-vector risk on the data-quality slide. This table does
--     not repeat that.
--
--   * text_sha256, a hash of the exact text that was embedded. Re-running
--     the generator skips unchanged rows and rebuilds changed ones, so a
--     profile edit cannot leave a stale vector here unnoticed -- the other
--     index-health problem on that slide.
--
-- No ANN index: at two rows per user an exact scan is instant, and an
-- ivfflat index on a table this small would return approximate results
-- for no benefit.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.pattern_user_field_embeddings (
  user_id                UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  field                  TEXT         NOT NULL CHECK (field IN ('goals', 'barriers')),
  embedding              VECTOR(1536) NOT NULL,
  embedding_text_version TEXT         NOT NULL,
  text_sha256            TEXT         NOT NULL,
  model                  TEXT         NOT NULL DEFAULT 'text-embedding-ada-002',
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, field)
);

-- Written only by the service-role script; no client ever reads it.
ALTER TABLE public.pattern_user_field_embeddings ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.pattern_user_field_embeddings IS
  'Experiment arm 4: goals and conditions embedded separately, from the anonymised per-field text in core/embedding_privacy.py. Not used by production retrieval.';
COMMENT ON COLUMN public.pattern_user_field_embeddings.text_sha256 IS
  'SHA-256 of the exact text embedded. Lets the generator skip unchanged rows and rebuild stale ones.';


-- STEP 44 — backend/database/migrations/2026_pattern_similarity_labels.sql
-- ==================================================================

-- =====================================================================
-- Human judgements of "are these two people genuinely similar?"
--
-- Pattern Recognition decides who counts as similar by cosine similarity
-- between embeddings. Nothing has ever checked that against a person's
-- judgement -- the open question on the deck. This table holds that
-- judgement: team members look at two de-identified profile summaries and
-- say similar or not similar. The experiment then asks which
-- representation (text, engineered features, concatenated, split) agrees
-- with them.
--
-- Negatives are stored as well as positives on purpose. With only
-- "similar" labels you can measure whether an arm finds those pairs, but
-- not whether it also rates dissimilar pairs highly; an arm that calls
-- everyone similar would score perfectly.
--
-- Pairs are stored in a canonical order (user_a < user_b) so (x, y) and
-- (y, x) are the same pair. Several team members may label the same pair,
-- which makes inter-rater agreement measurable; the same person labelling
-- it twice is prevented.
--
-- labeled_by is a team member's name or initials, not an account: the
-- labelling script runs with the service role. Nothing about the labelled
-- users beyond their ids is stored here.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.pattern_similarity_labels (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label       TEXT        NOT NULL CHECK (label IN ('similar', 'not_similar')),
  labeled_by  TEXT        NOT NULL CHECK (length(trim(labeled_by)) BETWEEN 1 AND 60),
  note        TEXT        CHECK (note IS NULL OR length(note) <= 500),
  -- How the pair was proposed (e.g. 'spread:high', 'disagree:text>features'),
  -- so a skew in what got labelled can be seen afterwards.
  source      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pattern_similarity_labels_ordered CHECK (user_a < user_b),
  CONSTRAINT pattern_similarity_labels_once UNIQUE (user_a, user_b, labeled_by)
);

-- Service role only. No policies: no client should read or write this.
ALTER TABLE public.pattern_similarity_labels ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.pattern_similarity_labels IS
  'Ground truth for Pattern Recognition: team judgements of whether two real users are genuinely similar. Used to test which representation tracks human judgement.';



-- STEP 45 — backend/database/migrations/2026_onboarding_funnel.sql
-- ==================================================================

-- =====================================================================
-- Onboarding funnel events and post-setup feedback
--
-- From Riipen Labs' onboarding review (Team 1, Sept 2026), "Implementation
-- considerations":
--   * analytics to track where users enter and leave the onboarding process
--   * success measures: the share of visitors who complete account creation,
--     users who return within 7 days, users who leave during onboarding
--   * surveys asking whether users got the right amount of information about
--     Autinerary before creating an account
--
-- onboarding_events answers the first two. One row per event; the funnel is
-- computed by backend/scripts/onboarding_funnel.py.
--
--   visitor_id  random UUID generated in the browser on first visit. It is
--               not linked to a person until that browser signs up, which
--               is what lets "visited the landing page" be joined to "made
--               an account" and to "came back within 7 days".
--   channel     utm_source of the first visit (e.g. 'tiktok', 'facebook'),
--               so acquisition channels can be compared.
--   step        the onboarding step id for onboarding_step_view.
--
-- Deliberately NOT stored: IP address, user agent, full URLs, anything a
-- person typed. Browsers sending Do Not Track or Global Privacy Control are
-- not counted at all (enforced in frontend/lib/funnel.ts).
--
-- onboarding_feedback holds the two-question survey shown after setup.
-- onboarding_version marks which version of onboarding someone went through,
-- so the revised flow can be compared with later revisions.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.onboarding_events (
  id                 BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  visitor_id         UUID        NOT NULL,
  user_id            UUID        REFERENCES auth.users(id) ON DELETE CASCADE,
  event              TEXT        NOT NULL CHECK (event IN (
                       'landing_view', 'signup_view', 'signup_complete',
                       'onboarding_step_view', 'onboarding_complete', 'app_open'
                     )),
  step               TEXT        CHECK (step IS NULL OR length(step) <= 40),
  channel            TEXT        CHECK (channel IS NULL OR length(channel) <= 40),
  campaign           TEXT        CHECK (campaign IS NULL OR length(campaign) <= 80),
  referrer_host      TEXT        CHECK (referrer_host IS NULL OR length(referrer_host) <= 120),
  onboarding_version TEXT        NOT NULL CHECK (length(onboarding_version) <= 40),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS onboarding_events_event_time_idx
  ON public.onboarding_events (event, created_at);
CREATE INDEX IF NOT EXISTS onboarding_events_visitor_idx
  ON public.onboarding_events (visitor_id);
CREATE INDEX IF NOT EXISTS onboarding_events_user_time_idx
  ON public.onboarding_events (user_id, created_at) WHERE user_id IS NOT NULL;

-- Written only by the server route (service role) after validating the
-- event; no client reads or writes it directly, so no policies.
ALTER TABLE public.onboarding_events ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.onboarding_events IS
  'Onboarding funnel: landing visit -> sign-up -> each setup step -> setup complete -> return visits. No IP, user agent, URLs or typed content. See backend/scripts/onboarding_funnel.py.';


CREATE TABLE IF NOT EXISTS public.onboarding_feedback (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- "Before you made an account, how much did you know about what
  -- Autinerary would do for you?"
  info_before_signup TEXT        CHECK (info_before_signup IN ('too_little', 'about_right', 'too_much')),
  -- "How easy was setup?" 1 = very hard ... 5 = very easy
  setup_ease         SMALLINT    CHECK (setup_ease BETWEEN 1 AND 5),
  comment            TEXT        CHECK (comment IS NULL OR length(comment) <= 1000),
  onboarding_version TEXT        NOT NULL CHECK (length(onboarding_version) <= 40),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT onboarding_feedback_once UNIQUE (user_id, onboarding_version),
  CONSTRAINT onboarding_feedback_answered CHECK (
    info_before_signup IS NOT NULL OR setup_ease IS NOT NULL OR comment IS NOT NULL
  )
);

ALTER TABLE public.onboarding_feedback ENABLE ROW LEVEL SECURITY;

-- People can submit and read back their own answers, nobody else's.
DROP POLICY IF EXISTS onboarding_feedback_insert_own ON public.onboarding_feedback;
CREATE POLICY onboarding_feedback_insert_own ON public.onboarding_feedback
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS onboarding_feedback_select_own ON public.onboarding_feedback;
CREATE POLICY onboarding_feedback_select_own ON public.onboarding_feedback
  FOR SELECT USING (auth.uid() = user_id);

COMMENT ON TABLE public.onboarding_feedback IS
  'Two-question survey after setup: was there enough information before sign-up, and how easy was setup. One response per user per onboarding version.';



-- STEP 46 — backend/database/migrations/2026_checkins.sql
-- ==================================================================

-- =====================================================================
-- Check-ins: why people stop, and whether active users find it useful
--
-- Riipen Labs, Group 2 ("Improving the Autinerary User Experience"):
--   * "Understand user drop-off ... send a very short survey to inactive
--     users"
--   * "Ask active users about usefulness and inactive users why they
--     disengaged"
--   * "Add email and notification opt-in so a check-in can reach users who
--     stop opening the app"
--
-- checkin_responses holds the answers, from three places:
--   inactive_email  the one-question email sent after two weeks away, only to
--                   people who opted in (profiles.preferences.checkin.optIn)
--   welcome_back    asked in the app when someone returns after two weeks
--   usefulness      asked in the app to active users, after the team's
--                   existing feedback form, never at the same time
--
-- checkin_state is what the daily email job needs, for opted-in people only:
--   last_seen_on  the last day they opened the app (written by
--                 /api/checkin/seen, so it works even when the browser blocks
--                 analytics with Do Not Track or Global Privacy Control)
--   last_sent_at  when a check-in email was last sent. One email per absence:
--                 nobody is emailed again unless they came back and then
--                 stopped again, and never twice within 60 days.
-- Written only by server routes (service role).
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.checkin_responses (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind               TEXT        NOT NULL CHECK (kind IN ('inactive_email', 'welcome_back', 'usefulness')),
  -- Why they stopped (inactive_email, welcome_back).
  reason             TEXT        CHECK (reason IN (
                       'too_much', 'not_what_i_needed', 'hard_to_find', 'no_time',
                       'not_useful_yet', 'just_exploring', 'other'
                     )),
  -- Is it useful so far (usefulness).
  usefulness         TEXT        CHECK (usefulness IN ('very', 'somewhat', 'not_yet')),
  comment            TEXT        CHECK (comment IS NULL OR length(comment) <= 1000),
  onboarding_version TEXT        CHECK (onboarding_version IS NULL OR length(onboarding_version) <= 40),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT checkin_responses_answered CHECK (reason IS NOT NULL OR usefulness IS NOT NULL OR comment IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS checkin_responses_kind_time_idx
  ON public.checkin_responses (kind, created_at);
CREATE INDEX IF NOT EXISTS checkin_responses_user_idx
  ON public.checkin_responses (user_id, created_at DESC);

ALTER TABLE public.checkin_responses ENABLE ROW LEVEL SECURITY;

-- In-app answers are written with the person's own session; email answers
-- come through the server route (service role) after the link's signature
-- has been checked. People can read back only their own.
DROP POLICY IF EXISTS checkin_responses_insert_own ON public.checkin_responses;
CREATE POLICY checkin_responses_insert_own ON public.checkin_responses
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS checkin_responses_select_own ON public.checkin_responses;
CREATE POLICY checkin_responses_select_own ON public.checkin_responses
  FOR SELECT USING (auth.uid() = user_id);

COMMENT ON TABLE public.checkin_responses IS
  'Why people stop using Autinerary (email check-in, welcome-back question) and whether active users find it useful. See backend/scripts/onboarding_funnel.py.';


CREATE TABLE IF NOT EXISTS public.checkin_state (
  user_id      UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_seen_on DATE,
  last_sent_at TIMESTAMPTZ,
  send_count   INTEGER     NOT NULL DEFAULT 0 CHECK (send_count >= 0)
);

-- Service role only (server routes). No policies.
ALTER TABLE public.checkin_state ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.checkin_state IS
  'For people who opted in to the check-in email: the last day they opened the app and when the email was last sent (one per absence, at most one in 60 days).';


-- STEP 47 — backend/database/migrations/2026_push_subscriptions.sql
-- ==================================================================

-- =====================================================================
-- Push notifications
--
-- Riipen Labs, Group 2: "add email and notification opt-in so a check-in can
-- reach users who stop opening the app". Email was STEP 46; this is the
-- notification half.
--
-- One row per device (browser) a person turned notifications on for, from
-- Settings or the page after setup (app/components/PushOptIn.tsx). The
-- endpoint is the device's address at its browser's push service; p256dh and
-- auth are the keys notifications are encrypted with, so the push service
-- cannot read them. A device that turns notifications on again, or changes
-- hands, replaces its row.
--
-- Sent by the inactive-user check-in (app/api/cron/inactive-checkin), plus
-- one confirmation when notifications are turned on. Rows the push service
-- reports as gone are deleted when a send fails.
--
-- Written only by server routes (service role): no policies.
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  endpoint     TEXT        PRIMARY KEY CHECK (length(endpoint) <= 1000),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  p256dh       TEXT        NOT NULL CHECK (length(p256dh) <= 200),
  auth         TEXT        NOT NULL CHECK (length(auth) <= 100),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.push_subscriptions IS
  'Devices a person turned notifications on for (Web Push). Used for the inactive-user check-in. Service role only.';

-- STEP 48 — backend/database/migrations/2026_start_here_events.sql
-- ==================================================================

-- =====================================================================
-- "Start here" funnel events
--
-- Riipen Labs, Group 4 recommended a guided "Start Here" (who you are here
-- for, what you need today, then a first pathway of resources) and measuring
-- it: completion ("select a role and goal, then reach a resource list"),
-- relevance ("users mark results as useful or save the path") and
-- confidence ("choose a next action"). These five events join the funnel's
-- vocabulary (STEP 45). The step column carries the answers chosen, never
-- anything typed:
--
--   start_role     chose who they are here for   step 'child'
--   start_pathway  saw a pathway                 step 'child.services'
--   start_open     opened one of its resources   step 'child.services.therapists'
--   start_useful   answered "Was this useful?"   step 'child.services.yes' or '.no'
--   start_save     pressed "Save this path"      step 'child.services'
--
-- Reported by backend/scripts/onboarding_funnel.py. Until this is applied
-- those events are dropped (the old check refuses them and /api/events
-- ignores the error); nothing else is affected.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

-- STEP 45's check on event has a generated name: drop whichever check lists
-- the events, then add the wider one under a fixed name.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save'
  ));

-- STEP 49 — backend/database/migrations/2026_feature_use_events.sql
-- ==================================================================

-- =====================================================================
-- Which parts of the app people use
--
-- Riipen Labs, Group 5 suggested tracking, after the beta, "drop-off points
-- and which features different user groups actually use". One event joins
-- the funnel's vocabulary (STEPS 45 and 48):
--
--   feature_use   opened a part of the app   step: 'calendar', 'tidbits', ...
--
-- At most once a day per part per browser, for signed-in people who have
-- finished setup; the parts are listed in frontend/lib/funnel.ts. Nothing
-- typed, no addresses. Reported by backend/scripts/onboarding_funnel.py,
-- split by who people are here for. Until this is applied those events are
-- dropped; nothing else is affected.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save',
    'feature_use'
  ));

-- STEP 50 — backend/database/migrations/2026_ask_later_events.sql
-- ==================================================================

-- =====================================================================
-- Questions asked later: are they answered?
--
-- Riipen Labs, Group 7 recommended asking optional setup questions later,
-- with an "assumption to test, not assume: users will actually engage ...
-- later if not asked upfront". The Path asks them one group at a time
-- (frontend/app/components/AskLaterCard.tsx). One event joins the funnel's
-- vocabulary (STEPS 45, 48 and 49):
--
--   ask_later   step 'shown.<group>'      the group was shown (once per browser)
--               step 'done.<question>'    a question was answered or opened
--               step 'closed.<group>'     the group was closed without answering
--
-- Groups and questions are listed in frontend/lib/askLater.ts. Nothing typed
-- is sent. Reported by backend/scripts/onboarding_funnel.py. Until this is
-- applied those events are dropped; nothing else is affected.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save',
    'feature_use', 'ask_later'
  ));

-- STEP 51 — backend/database/migrations/2026_resourcehub_events.sql
-- ==================================================================

-- =====================================================================
-- ResourceHub's first session: setup, first place opened, nearby results
--
-- Riipen Labs, Group 8 recommended a three-step ResourceHub setup (role,
-- one topic, a first place to start), results sorted by distance, and
-- prompts that ask for more later, measured by "onboarding completion
-- rate, time from landing to first resource viewed, and ... the
-- percentage of search results returned within the user's stated radius",
-- with each prompt validated "before adding more". ResourceHub sends these
-- to the funnel table (STEP 45) through its own /api/events
-- (servicehub-mvp/app/api/events/route.ts):
--
--   rh_visit            'first' | 'return'          first visit from this browser, or
--                                                   its first on a later day
--   rh_setup_step       'role' | 'topic' | 'first'  a setup step was shown
--   rh_setup_complete   'topic' | 'no_topic'        setup was saved
--   rh_first_resource   'setup' | 'browse'          first place opened, and from where
--   rh_search           '<near>/<shown>'            a search with a location, page 1
--   rh_prompt           '<shown|yes|no|later>.<sharpen|more_like_these|add_topic>'
--
-- This replaces STEP 50's list and keeps every event in it, so if STEP 50
-- was not applied, this alone is enough. Nothing typed is sent. Reported by
-- backend/scripts/onboarding_funnel.py. Until this is applied ResourceHub's
-- events are dropped; nothing else is affected.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save',
    'feature_use', 'ask_later',
    'rh_visit', 'rh_setup_step', 'rh_setup_complete', 'rh_first_resource',
    'rh_search', 'rh_prompt'
  ));

-- STEP 52 — backend/database/migrations/2026_stories_and_newsletter.sql
-- ==================================================================

-- =====================================================================
-- Stories people share, and the weekly email (STEP 52)
--
-- Riipen Labs, Group 11 recommended "lived-experience testimonials ...
-- shared with consent" and "a value-led newsletter ... and a soft email ask
-- after the preview: 'Want these saved and emailed to you?' Never a hard
-- email wall."
--
-- public.stories: a story someone chose to share, with the consent choices
-- from docs/beta/testimonials.md. The team shortens it if needed
-- (final_text) and sets status 'awaiting_approval'; the person approves that
-- exact text in the app (/share-your-story); the team then sets 'published'
-- and it can appear on the home page. The person can withdraw it at any
-- time. Deleting the account deletes their stories.
--
-- public.newsletter_subscribers: people who asked, without an account, for
-- the weekly email and/or their Start here list by email. Nothing is sent
-- until they confirm from the email itself (double opt-in), so a typed-in
-- address can never be signed up by someone else; the token in each link
-- confirms or unsubscribes. ip_hash is a salted hash, only for limiting
-- sign-ups from one place; it cannot be turned back into an address.
--
-- Both are read and written only by the app's server (service role), which
-- checks who is asking; RLS is on with no policies.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.stories (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story         TEXT        NOT NULL CHECK (length(story) BETWEEN 20 AND 1500),
  -- Written here; audio or video is recorded with the team afterwards.
  format        TEXT        NOT NULL DEFAULT 'text' CHECK (format IN ('text', 'audio', 'video')),
  role          TEXT        CHECK (role IN ('self', 'parent', 'sibling', 'family', 'professional', 'ally', 'other')),
  show_role     BOOLEAN     NOT NULL DEFAULT false,
  province      TEXT        CHECK (length(province) <= 40),
  show_province BOOLEAN     NOT NULL DEFAULT false,
  display_name  TEXT        CHECK (length(display_name) <= 40),
  name_display  TEXT        NOT NULL DEFAULT 'none' CHECK (name_display IN ('first_name', 'initials', 'none')),
  share_site    BOOLEAN     NOT NULL DEFAULT true,
  share_social  BOOLEAN     NOT NULL DEFAULT false,
  adult         BOOLEAN     NOT NULL CHECK (adult),
  status        TEXT        NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted', 'awaiting_approval', 'approved', 'published', 'declined', 'withdrawn')),
  -- The version the person approves and the site shows (the team may shorten it).
  final_text    TEXT        CHECK (length(final_text) <= 1500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  notified_at   TIMESTAMPTZ,
  approved_at   TIMESTAMPTZ,
  published_at  TIMESTAMPTZ,
  withdrawn_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS stories_user_idx ON public.stories (user_id);
CREATE INDEX IF NOT EXISTS stories_status_idx ON public.stories (status, published_at DESC);
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.stories IS
  'Stories people chose to share, with their consent choices (docs/beta/testimonials.md). Service role only.';

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT        NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  email_key       TEXT        NOT NULL UNIQUE CHECK (email_key = lower(email)),
  -- Their Start here answers, for what the emails pick (lib/startHere.ts).
  role            TEXT        CHECK (length(role) <= 20),
  need            TEXT        CHECK (length(need) <= 20),
  weekly          BOOLEAN     NOT NULL DEFAULT false,
  send_list       BOOLEAN     NOT NULL DEFAULT false,
  status          TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  token           TEXT        NOT NULL UNIQUE CHECK (length(token) >= 32),
  consent_text    TEXT        NOT NULL CHECK (length(consent_text) <= 500),
  ip_hash         TEXT        CHECK (length(ip_hash) <= 64),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirm_sent_at TIMESTAMPTZ,
  confirmed_at    TIMESTAMPTZ,
  list_sent_at    TIMESTAMPTZ,
  unsubscribed_at TIMESTAMPTZ,
  last_sent_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS newsletter_status_idx ON public.newsletter_subscribers (status, weekly);
CREATE INDEX IF NOT EXISTS newsletter_ip_idx ON public.newsletter_subscribers (ip_hash, created_at);
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.newsletter_subscribers IS
  'Weekly email and emailed Start here lists, double opt-in (app/api/newsletter). Service role only.';

-- STEP 53 — backend/database/migrations/2026_user_paths_is_legacy.sql
-- ==================================================================
-- =====================================================================
-- Flag paths written before the agents computed their own numbers (STEP 53)
--
-- Until 064801c (26 August 2026, "derive confidence from real signals") the
-- agents wrote fixed numbers into every path they generated: path planning's
-- confidence 0.85, calendar optimization's 0.82, pattern recognition's 0.80,
-- and pattern recognition's "patterns" carried a made-up success_rate of 0.82
-- (and 0.79). Those values describe the old code, not the person. Paths
-- generated since then compute them.
--
-- is_legacy marks the rows from before, so any evaluation that assumes real
-- computed values can leave them out. Nothing is deleted or changed: the
-- payload stays exactly as it was.
--
-- How a legacy row is recognised: the same change added `nameSource` to every
-- milestone, so a path none of whose milestones carries it was written by the
-- old code. Checked on 8 October 2026 against all 95 rows: it marks exactly
-- the 16 paths generated before 26 August, and none after. The fixed values
-- alone are not a safe test: pattern recognition's computed confidence can
-- legitimately round to 0.80, and does in 4 paths generated in September.
--
--   rule (fixed value present in the path)            paths
--   path planning confidence 0.85                        16
--   calendar optimization confidence 0.82                16
--   pattern recognition confidence 0.80                  16  (+4 later paths
--                                                             where 0.80 was
--                                                             computed: not flagged)
--   pattern recognition patterns[].success_rate 0.82    14
--   flagged in total (rows written before 064801c)       16
--
-- A boolean rather than a data_version column: it is the smaller change (one
-- column, no writer changes, since every new row is simply not legacy) and it
-- answers the only question asked of it, "can these numbers be trusted?".
-- A data_version would need every writer to stamp a version from now on.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.user_paths
  ADD COLUMN IF NOT EXISTS is_legacy BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.user_paths.is_legacy IS
  'true = generated before 064801c (26 Aug 2026): agent confidences and pattern success_rate in the payload are fixed values from the old code, not computed. Exclude from evaluations of those values.';

-- Every array function is wrapped in CASE: Postgres does not evaluate AND
-- left to right, so a type check beside it does not protect it.
UPDATE public.user_paths AS p
SET is_legacy = true
WHERE NOT p.is_legacy
  -- has milestones at all
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.payload::jsonb -> 'races') = 'array'
           THEN p.payload::jsonb -> 'races' ELSE '[]'::jsonb END
    ) AS r(race)
    WHERE CASE WHEN jsonb_typeof(r.race -> 'milestones') = 'array'
               THEN jsonb_array_length(r.race -> 'milestones') ELSE 0 END > 0
  )
  -- and none of them carries nameSource
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.payload::jsonb -> 'races') = 'array'
           THEN p.payload::jsonb -> 'races' ELSE '[]'::jsonb END
    ) AS r(race)
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(r.race -> 'milestones') = 'array'
           THEN r.race -> 'milestones' ELSE '[]'::jsonb END
    ) AS m(milestone)
    WHERE jsonb_typeof(m.milestone) = 'object' AND m.milestone ? 'nameSource'
  );

CREATE INDEX IF NOT EXISTS user_paths_is_legacy_idx
  ON public.user_paths (is_legacy) WHERE is_legacy;


-- STEP 54 — backend/database/migrations/2026_milestone_ratings.sql
-- ==================================================================
-- =====================================================================
-- Milestone ratings: how useful a step of someone's plan was (STEP 54)
--
-- There are 0 reflections and the ratings table holds ResourceHub's place
-- ratings, almost all from seed personas, so Reflection Analysis and
-- Adaptation have no real signal about plans. This starts collecting one: on
-- a milestone's page, "How useful was this step for you?" 1 to 5.
--
-- One row per rating, never updated: rating a step again adds a row, and the
-- latest one counts. The history stays, which is what a label set needs.
-- path_id is part of the key because milestone ids repeat across one
-- person's paths ('milestone_g0_education_0' exists in each of them).
--
-- path_rating_scores rolls the latest rating of each milestone up to a path
-- score in [0, 1]: (rating - 1) / 4, averaged over the rated milestones.
-- It is a security_invoker view, so it shows each person only their own rows.
--
-- Written by the backend (POST /api/milestone-ratings), which then re-embeds
-- the person's profile vector with the path score as its success_rate, the
-- same call a reflection makes (orchestrator.index_user).
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.milestone_ratings (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id      TEXT        NOT NULL CHECK (length(path_id) BETWEEN 1 AND 100),
  milestone_id TEXT        NOT NULL CHECK (length(milestone_id) BETWEEN 1 AND 200),
  rating       SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS milestone_ratings_latest_idx
  ON public.milestone_ratings (user_id, path_id, milestone_id, created_at DESC);

ALTER TABLE public.milestone_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read own milestone ratings" ON public.milestone_ratings;
CREATE POLICY "Read own milestone ratings" ON public.milestone_ratings
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Add own milestone ratings" ON public.milestone_ratings;
CREATE POLICY "Add own milestone ratings" ON public.milestone_ratings
  FOR INSERT WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.milestone_ratings IS
  'How useful a milestone was to the person (1-5). Append-only; the latest row per (user, path, milestone) counts.';

CREATE OR REPLACE VIEW public.path_rating_scores
WITH (security_invoker = true) AS
SELECT
  user_id,
  path_id,
  count(*)                                AS rated_milestones,
  round(avg((rating - 1) / 4.0), 3)       AS score,
  max(created_at)                         AS last_rated_at
FROM (
  SELECT DISTINCT ON (user_id, path_id, milestone_id)
         user_id, path_id, milestone_id, rating, created_at
  FROM public.milestone_ratings
  ORDER BY user_id, path_id, milestone_id, created_at DESC
) AS latest
GROUP BY user_id, path_id;

COMMENT ON VIEW public.path_rating_scores IS
  'Path score in [0,1] from the latest rating of each rated milestone: avg((rating-1)/4).';


-- STEP 55 — backend/database/migrations/2026_admin_users.sql
-- ==================================================================
-- =====================================================================
-- A real admin role (STEP 55)
--
-- There was no admin role. Admin work was done by holding the service_role
-- key, which bypasses every RLS policy, and ResourceHub and Tidbits treated
-- profiles.role = 'admin' as admin. profiles.role is also the "who are you"
-- answer people set themselves, and the profiles policy lets a signed-in
-- person update their own row, so nothing in the database stopped someone
-- setting their own role to 'admin' (0 profiles have it today).
--
-- 1. public.admin_users: who is an admin. Granted only in the SQL editor (no
--    policy lets the API add or change a row):
--      INSERT INTO public.admin_users (user_id, granted_by, note)
--      SELECT id, 'aayush', 'team' FROM auth.users WHERE email = '<their email>';
-- 2. public.is_admin(): whether the signed-in caller is one. Usable in RLS
--    policies and through the API (rpc('is_admin')). It answers only for the
--    caller, so it cannot be used to find out who the admins are.
-- 3. A guard on profiles: a signed-in session can no longer set role to
--    'admin'. Every remaining check on profiles.role = 'admin' (Tidbits
--    moderation, the moderation queue policy, ResourceHub's admin pages) is
--    therefore only as reachable as this table, until each moves to
--    is_admin(). The SQL editor and the service role are unaffected.
-- 4. The worked example: path model review. Admins may read every path
--    model and change only its status, through RLS, so approving no longer
--    needs the service_role key (frontend/app/api/path-models/[id]/approve).
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id    UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by TEXT,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note       TEXT
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- People can see whether they themselves are an admin; nothing else.
DROP POLICY IF EXISTS "See your own admin row" ON public.admin_users;
CREATE POLICY "See your own admin row" ON public.admin_users
  FOR SELECT USING (user_id = auth.uid());

COMMENT ON TABLE public.admin_users IS
  'Who may do admin work. Rows are added in the SQL editor only; is_admin() reads it for the signed-in caller.';

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 3. Nobody grants themselves role 'admin' on their profile.
CREATE OR REPLACE FUNCTION public.protect_profile_admin_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND NEW.role = 'admin'
     AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM 'admin') THEN
    RAISE EXCEPTION 'The admin role is granted by the team (public.admin_users), not from a profile.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS protect_profile_admin_role ON public.profiles;
CREATE TRIGGER protect_profile_admin_role
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_admin_role();

-- 4. Path model review through RLS: admins read everything and change status only.
DROP POLICY IF EXISTS "path_models_admin_read" ON public.path_models;
CREATE POLICY "path_models_admin_read" ON public.path_models
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS "path_models_admin_review" ON public.path_models;
CREATE POLICY "path_models_admin_review" ON public.path_models
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- The only column a signed-in session may change is status (and only admins
-- pass the policy above). Submitting stays as before (INSERT is untouched).
REVOKE UPDATE ON public.path_models FROM authenticated, anon;
GRANT UPDATE (status) ON public.path_models TO authenticated;


-- STEP 56 — backend/database/migrations/2026_vector_integrity.sql
-- ==================================================================
-- =====================================================================
-- Vector-store integrity: no orphaned vectors, no stale ones (STEP 56)
--
-- Orphaned vectors. pattern_user_embeddings.user_id had no foreign key, so
-- deleting an account left its vector behind. Counted before writing this
-- (8 October 2026): 0 of 72 rows point at an account that no longer exists.
-- The constraint is added checked when there are none, as now. If any appear
-- before this runs, it is added NOT VALID instead, which still applies to
-- every new or changed row and to future deletions, and the count is shown:
-- nothing is deleted here.
--
-- Stale vectors. A vector was rebuilt only at setup and after a reflection,
-- so a condition added later (in ResourceHub, for example) never reached it.
-- On 8 Oct 5 of 72 vectors lacked a condition the person has since added.
-- (The timestamp check on the deck said 11; only 2 of those differ in
-- content, because re-embedding never refreshed updated_at. Fixed below.)
--
--   * reindex_requested_at: set by a trigger whenever someone's conditions
--     change (user_barriers insert, delete, or a changed barrier_type), from
--     any app. The backend rebuilds those vectors with the same anonymiser
--     (core/pattern_reindex.py) and clears the mark. Goals change only when
--     a path is generated, which already rebuilds the vector.
--   * updated_at is now refreshed on every update, so it says when the
--     vector was last written.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

DO $$
DECLARE
  orphans integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.pattern_user_embeddings'::regclass
      AND conname = 'pattern_user_embeddings_user_id_fkey'
  ) THEN
    SELECT count(*) INTO orphans
    FROM public.pattern_user_embeddings e
    WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = e.user_id);

    IF orphans = 0 THEN
      ALTER TABLE public.pattern_user_embeddings
        ADD CONSTRAINT pattern_user_embeddings_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    ELSE
      ALTER TABLE public.pattern_user_embeddings
        ADD CONSTRAINT pattern_user_embeddings_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE NOT VALID;
      RAISE NOTICE 'pattern_user_embeddings: % orphaned row(s) kept; the foreign key is NOT VALID until they are reviewed', orphans;
    END IF;
  END IF;
END $$;

ALTER TABLE public.pattern_user_embeddings
  ADD COLUMN IF NOT EXISTS reindex_requested_at TIMESTAMPTZ;

COMMENT ON COLUMN public.pattern_user_embeddings.reindex_requested_at IS
  'Set when the person''s conditions change after the vector was built; the backend rebuilds it and clears this (core/pattern_reindex.py).';

CREATE INDEX IF NOT EXISTS pattern_user_embeddings_reindex_idx
  ON public.pattern_user_embeddings (reindex_requested_at)
  WHERE reindex_requested_at IS NOT NULL;

-- Mark a person's vector when their conditions change. SECURITY DEFINER:
-- ResourceHub writes user_barriers as the person, who cannot write here.
CREATE OR REPLACE FUNCTION public.request_pattern_reindex()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.pattern_user_embeddings
     SET reindex_requested_at = now()
   WHERE user_id = COALESCE(NEW.user_id, OLD.user_id);
  RETURN NULL;
END
$$;

-- Catch up: mark every vector whose stored conditions differ from the
-- person's current ones (ignoring case and surrounding spaces), so the first
-- sweep rebuilds the ones already stale: 5 of 72 on 8 Oct.
UPDATE public.pattern_user_embeddings AS e
   SET reindex_requested_at = now()
 WHERE e.reindex_requested_at IS NULL
   AND (SELECT coalesce(array_agg(DISTINCT lower(btrim(b.barrier_type)) ORDER BY lower(btrim(b.barrier_type))), '{}')
          FROM public.user_barriers AS b
         WHERE b.user_id = e.user_id AND btrim(b.barrier_type) <> '')
       IS DISTINCT FROM
       (SELECT coalesce(array_agg(DISTINCT lower(btrim(x)) ORDER BY lower(btrim(x))), '{}')
          FROM unnest(e.barriers) AS x
         WHERE btrim(x) <> '');

DROP TRIGGER IF EXISTS request_pattern_reindex ON public.user_barriers;
CREATE TRIGGER request_pattern_reindex
  AFTER INSERT OR DELETE OR UPDATE OF barrier_type, user_id ON public.user_barriers
  FOR EACH ROW EXECUTE FUNCTION public.request_pattern_reindex();

-- updated_at says when the vector was last written.
CREATE OR REPLACE FUNCTION public.touch_pattern_user_embeddings()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.embedding IS DISTINCT FROM OLD.embedding THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS touch_pattern_user_embeddings ON public.pattern_user_embeddings;
CREATE TRIGGER touch_pattern_user_embeddings
  BEFORE UPDATE ON public.pattern_user_embeddings
  FOR EACH ROW EXECUTE FUNCTION public.touch_pattern_user_embeddings();


-- STEP 57 — backend/database/migrations/2026_condition_vocabulary.sql
-- ==================================================================
-- =====================================================================
-- Normalised condition vocabulary (STEP 57)
--
-- user_barriers.barrier_type keeps what people chose or typed, as they wrote
-- it. On 8 Oct 2026 that was 92 distinct values (68 among real users) for 65
-- distinct meanings (55): "ADHD" and "adhd", "Autism" and "Autism spectrum
-- disorder" are the same condition. The Pattern Recognition filter already
-- normalises at query time with core/condition_taxonomy.py. This stores that
-- map's answer for every stored value, so SQL and reports can use it too.
--
--   condition_vocabulary       one row per distinct stored value: its kind
--                              (condition, placeholder or unmapped), canonical
--                              key, label and category. Written only by
--                              scripts/sync_condition_vocabulary.py from the
--                              same map, so it is that map's output, not a
--                              second map.
--   user_barriers_normalized   user_barriers with those columns joined on.
--
-- The raw values are not changed. Placeholders ("Prefer not to share", "No
-- current barriers") are their own kind, never a condition. A value the map
-- doesn't know is 'unmapped', for a person to decide on. A value written
-- after the last sync has no row yet (condition_kind is NULL in the view)
-- until the script runs again.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.condition_vocabulary (
  raw_value        TEXT        PRIMARY KEY,
  kind             TEXT        NOT NULL CHECK (kind IN ('condition', 'placeholder', 'unmapped')),
  canonical        TEXT,
  label            TEXT,
  category         TEXT,
  taxonomy_version TEXT        NOT NULL,
  synced_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT condition_vocabulary_canonical_check CHECK ((kind = 'unmapped') = (canonical IS NULL))
);

COMMENT ON TABLE public.condition_vocabulary IS
  'The condition map''s answer (core/condition_taxonomy.py) for each distinct stored condition value. Written by scripts/sync_condition_vocabulary.py.';

ALTER TABLE public.condition_vocabulary ENABLE ROW LEVEL SECURITY;

-- Mapped values are the app's own option labels, so anyone signed in may
-- read them. Unmapped ones are text someone typed; only the service role
-- sees those. Nobody but the service role writes.
DROP POLICY IF EXISTS "Read mapped condition vocabulary" ON public.condition_vocabulary;
CREATE POLICY "Read mapped condition vocabulary" ON public.condition_vocabulary
  FOR SELECT TO authenticated
  USING (kind <> 'unmapped');

REVOKE ALL ON public.condition_vocabulary FROM anon, authenticated;
GRANT SELECT ON public.condition_vocabulary TO authenticated;

-- security_invoker: whoever reads it sees only the user_barriers rows they
-- could read anyway (their own, under user_barriers' policies).
CREATE OR REPLACE VIEW public.user_barriers_normalized
WITH (security_invoker = true) AS
SELECT b.id,
       b.user_id,
       b.barrier_category,
       b.barrier_type,
       b.created_at,
       v.kind     AS condition_kind,
       v.canonical AS condition_key,
       v.label    AS condition_label,
       v.category AS condition_category
FROM public.user_barriers AS b
LEFT JOIN public.condition_vocabulary AS v ON v.raw_value = b.barrier_type;

COMMENT ON VIEW public.user_barriers_normalized IS
  'user_barriers with the normalised condition joined on (STEP 57). barrier_type is the raw value, unchanged.';

REVOKE ALL ON public.user_barriers_normalized FROM anon, authenticated;
GRANT SELECT ON public.user_barriers_normalized TO authenticated;


-- STEP 58 — backend/database/migrations/2026_admin_role_tidbits.sql
-- ==================================================================
-- =====================================================================
-- Tidbits admin actions without the service-role key (STEP 58)
--
-- Needs STEP 55 (public.admin_users and public.is_admin()).
--
-- ResourceHub's Tidbits admin routes checked profiles.role = 'admin' and then
-- wrote with the service-role key, which skips every policy. Each section
-- below lets one of them run as the signed-in admin instead, so the database
-- decides what an admin may change (docs/admin-role.md).
--
-- Every policy here is TO authenticated. is_admin() is granted only to
-- authenticated, and a signed-out reader must never evaluate it: a policy
-- that applied to anon would turn their reads into permission errors.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Lock or unlock a post (POST /api/community/posts/[id]/lock).
DROP POLICY IF EXISTS community_posts_admin_update ON public.community_posts;
CREATE POLICY community_posts_admin_update ON public.community_posts
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Edit a post (PATCH /api/community/posts/[id]). Nothing new: the author
--    edits under community_posts_update, an admin under the policy in 1.

-- 3. Edit an answer (PATCH /api/community/answers/[id]).
DROP POLICY IF EXISTS community_answers_admin_update ON public.community_answers;
CREATE POLICY community_answers_admin_update ON public.community_answers
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. Edit someone's community profile (PATCH /api/community/profiles/[id]).
--    An admin must see a private profile to update it. There is no admin
--    INSERT policy: an admin edits a profile, never creates one for someone
--    who has not opted in. Admins also see private profiles' pseudonyms
--    elsewhere now, as the moderation queue needs.
DROP POLICY IF EXISTS community_profiles_admin_read ON public.community_profiles;
CREATE POLICY community_profiles_admin_read ON public.community_profiles
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS community_profiles_admin_update ON public.community_profiles;
CREATE POLICY community_profiles_admin_update ON public.community_profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5. Soft-delete a post (DELETE /api/community/posts/[id]), for its author or
--    an admin. A policy is not enough: an UPDATE that filters on a column
--    must leave a row the caller can still read, and a deleted post fails
--    community_posts_select (is_deleted = FALSE). So a function does it,
--    checking who is asking itself.
CREATE OR REPLACE FUNCTION public.community_delete_post(p_post_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_author UUID;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Sign-in required' USING ERRCODE = '28000';
  END IF;
  SELECT author_id INTO v_author
    FROM public.community_posts
   WHERE id = p_post_id AND is_deleted = FALSE
   FOR UPDATE;
  IF v_author IS NULL THEN
    RAISE EXCEPTION 'Post not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_author <> v_caller AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not your post' USING ERRCODE = '42501';
  END IF;
  UPDATE public.community_posts
     SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
   WHERE id = p_post_id;
END
$$;

REVOKE ALL ON FUNCTION public.community_delete_post(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_delete_post(UUID) TO authenticated;

-- 6. Soft-delete an answer (DELETE /api/community/answers/[id]), for its
--    author or an admin. A function, as in 5. Run as the caller, the answer
--    count trigger could not update a post that isn't theirs: RLS would
--    skip that row and the count would drift. In here it runs as the
--    function's owner.
CREATE OR REPLACE FUNCTION public.community_delete_answer(p_answer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_author UUID;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Sign-in required' USING ERRCODE = '28000';
  END IF;
  SELECT author_id INTO v_author
    FROM public.community_answers
   WHERE id = p_answer_id AND is_deleted = FALSE
   FOR UPDATE;
  IF v_author IS NULL THEN
    RAISE EXCEPTION 'Answer not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_author <> v_caller AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not your answer' USING ERRCODE = '42501';
  END IF;
  UPDATE public.community_answers
     SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
   WHERE id = p_answer_id;
END
$$;

REVOKE ALL ON FUNCTION public.community_delete_answer(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_delete_answer(UUID) TO authenticated;

-- 7. The moderation queue (GET /api/community/admin/reports): every report,
--    and what each one points at, even when that post or answer is already
--    deleted. Private profiles' pseudonyms come from the policy in 4. Every
--    other read of posts with a person's session already filters out
--    deleted rows, so admins' ordinary browsing doesn't change.
DROP POLICY IF EXISTS community_reports_admin_read ON public.community_reports;
CREATE POLICY community_reports_admin_read ON public.community_reports
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS community_posts_admin_read ON public.community_posts;
CREATE POLICY community_posts_admin_read ON public.community_posts
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS community_answers_admin_read ON public.community_answers;
CREATE POLICY community_answers_admin_read ON public.community_answers
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 8. Resolve a report (POST /api/community/admin/reports/[id]/resolve), and
--    optionally remove what it points at or lock the post. The route made up
--    to three writes one after another and, if removing or locking failed,
--    logged it and resolved the report anyway. Here they happen together or
--    not at all, for an admin only.
CREATE OR REPLACE FUNCTION public.community_resolve_report(
  p_report_id     UUID,
  p_status        TEXT,
  p_note          TEXT DEFAULT NULL,
  p_remove_target BOOLEAN DEFAULT FALSE,
  p_lock_post     BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_report public.community_reports%ROWTYPE;
BEGIN
  IF v_caller IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('resolved_kept', 'resolved_removed', 'resolved_warned') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_report FROM public.community_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_report.status <> 'open' THEN
    RAISE EXCEPTION 'Report already resolved' USING ERRCODE = '55000';
  END IF;

  IF p_remove_target AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  ELSIF p_remove_target AND v_report.target_type = 'answer' THEN
    UPDATE public.community_answers
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  END IF;
  IF p_lock_post AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_locked = TRUE, locked_reason = left(p_note, 500), locked_by = v_caller, locked_at = now()
     WHERE id = v_report.target_id;
  END IF;

  UPDATE public.community_reports
     SET status = p_status, resolved_by = v_caller, resolved_at = now(),
         resolution_note = left(p_note, 1000)
   WHERE id = p_report_id;
END
$$;

REVOKE ALL ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- 9. Accept an answer (POST /api/community/posts/[id]/accept), for the post's
--    author or an admin. The function trusted p_acting_user_id, and any
--    signed-in person may execute it, so anyone could call it directly with
--    the author's id (readable on every post) and accept any answer, adding
--    karma and writing the "Solved" lines onto someone else's post. Now the
--    caller's session says who is acting. The id passed in counts only for
--    the service role, so the route still works while it changes over. The
--    signature is unchanged; admins come from admin_users.
CREATE OR REPLACE FUNCTION public.community_accept_answer(
    p_post_id         UUID,
    p_answer_id       UUID,
    p_acting_user_id  UUID,
    p_tldr            TEXT,
    p_key_insight    TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_post_author    UUID;
    v_answer_author  UUID;
    v_answer_post_id UUID;
    v_is_admin       BOOLEAN;
    -- Who is acting: the signed-in caller. p_acting_user_id counts only when
    -- the server calls with the service-role key (the route before STEP 58).
    v_actor          UUID := CASE WHEN auth.role() = 'service_role'
                                  THEN p_acting_user_id ELSE auth.uid() END;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Sign-in required' USING ERRCODE = '28000';
    END IF;

    -- Validate solved metadata up front.
    IF p_tldr IS NULL OR length(trim(p_tldr)) = 0 THEN
        RAISE EXCEPTION 'Solved TLDR is required';
    END IF;
    IF p_key_insight IS NULL OR length(trim(p_key_insight)) = 0 THEN
        RAISE EXCEPTION 'Solved key insight is required';
    END IF;

    -- Load post + answer in a way that locks them for the duration of the txn.
    SELECT author_id INTO v_post_author
      FROM public.community_posts
     WHERE id = p_post_id AND is_deleted = FALSE
     FOR UPDATE;
    IF v_post_author IS NULL THEN
        RAISE EXCEPTION 'Post not found or deleted';
    END IF;

    SELECT author_id, post_id INTO v_answer_author, v_answer_post_id
      FROM public.community_answers
     WHERE id = p_answer_id AND is_deleted = FALSE
     FOR UPDATE;
    IF v_answer_author IS NULL OR v_answer_post_id <> p_post_id THEN
        RAISE EXCEPTION 'Answer not found, deleted, or does not belong to the post';
    END IF;

    -- Permission: post author OR admin (public.admin_users, STEP 55).
    SELECT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_actor)
      INTO v_is_admin;
    IF v_post_author <> v_actor AND COALESCE(v_is_admin, FALSE) = FALSE THEN
        RAISE EXCEPTION 'Only the post author or an admin can accept an answer';
    END IF;

    -- Clear any previously accepted answer on this post.
    UPDATE public.community_answers
       SET is_accepted = FALSE,
           accepted_at = NULL
     WHERE post_id = p_post_id AND is_accepted = TRUE AND id <> p_answer_id;

    -- Accept the new answer.
    UPDATE public.community_answers
       SET is_accepted = TRUE,
           accepted_at = now()
     WHERE id = p_answer_id;

    -- Stamp the post.
    UPDATE public.community_posts
       SET accepted_answer_id = p_answer_id,
           solved_tldr        = p_tldr,
           solved_key_insight = p_key_insight,
           last_activity_at   = now()
     WHERE id = p_post_id;

    -- Karma bonus for an accepted answer (StackOverflow convention: +15).
    IF v_answer_author <> v_post_author THEN
        UPDATE public.community_profiles
           SET karma = karma + 15
         WHERE user_id = v_answer_author;
    END IF;

    -- Auto-grant the problem_solver badge to the answerer (idempotent).
    INSERT INTO public.community_badge_grants (user_id, badge_slug, granted_by)
    VALUES (v_answer_author, 'problem_solver', NULL)
    ON CONFLICT (user_id, badge_slug) DO NOTHING;
END;
$$;


-- STEP 59 — backend/database/migrations/2026_community_vote_identity.sql
-- ==================================================================
-- =====================================================================
-- Tidbits votes: the caller votes as themselves (STEP 59)
--
-- community_cast_vote(p_voter_id, ...) is SECURITY DEFINER, executable by
-- any signed-in person, and recorded the vote as whoever p_voter_id named.
-- So anyone could call it directly and vote as anyone else, once for every
-- account id they know (author ids show on every post). Shown on a local
-- Postgres with the repo's SQL on 8 Oct 2026; not yet verified against
-- production.
--
-- Now the vote is the signed-in caller's. p_voter_id counts only when the
-- server calls with the service-role key, which is how the vote routes call
-- it, so they keep working unchanged. Same signature, so grants stay.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.community_cast_vote(
    p_voter_id     UUID,
    p_target_type  TEXT,
    p_target_id    UUID,
    p_value        SMALLINT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_author UUID;
    -- Who is voting: the signed-in caller. p_voter_id counts only when the
    -- server calls with the service-role key, as the vote routes do.
    v_voter         UUID := CASE WHEN auth.role() = 'service_role'
                                 THEN p_voter_id ELSE auth.uid() END;
BEGIN
    IF v_voter IS NULL THEN
        RAISE EXCEPTION 'Sign-in required' USING ERRCODE = '28000';
    END IF;
    IF p_value NOT IN (-1, 0, 1) THEN
        RAISE EXCEPTION 'Vote value must be -1, 0, or 1';
    END IF;

    -- Identify the target author so we can block self-votes early.
    IF p_target_type = 'post' THEN
        SELECT author_id INTO v_target_author
          FROM public.community_posts WHERE id = p_target_id;
    ELSIF p_target_type = 'answer' THEN
        SELECT author_id INTO v_target_author
          FROM public.community_answers WHERE id = p_target_id;
    ELSE
        RAISE EXCEPTION 'Invalid target_type %', p_target_type;
    END IF;
    IF v_target_author IS NULL THEN
        RAISE EXCEPTION 'Vote target not found';
    END IF;
    IF v_target_author = v_voter THEN
        -- Silent no-op: self-votes are a UX dead-end, not an error.
        RETURN;
    END IF;

    -- Upsert: 0 = retract the vote, +/-1 = set it.
    IF p_value = 0 THEN
        DELETE FROM public.community_votes
         WHERE voter_id = v_voter
           AND target_type = p_target_type
           AND target_id = p_target_id;
    ELSE
        INSERT INTO public.community_votes (voter_id, target_type, target_id, value)
        VALUES (v_voter, p_target_type, p_target_id, p_value)
        ON CONFLICT (voter_id, target_type, target_id)
        DO UPDATE SET value = EXCLUDED.value, created_at = now();
    END IF;
END;
$$;


-- STEP 60 — backend/database/migrations/2026_similar_group_feedback.sql
-- ==================================================================
-- =====================================================================
-- Similar-group feedback: ground truth for Pattern Recognition (STEP 60)
--
-- There are 0 similarity labels (pattern_similarity_labels is unchanged by
-- this). When the feature is on (SIMILAR_GROUP_FEEDBACK_ENABLED), opening the
-- "Found N similar users" banner shows an anonymous summary of the group a
-- plan was matched with: its size, and the conditions at least 3 members
-- share (condition vocabulary, no placeholders, no free text). It then asks
-- "Does this sound like people in a situation similar to yours?". This
-- table keeps the answers (core/similar_group.py).
--
--   member_ids        who the summary described. The backend works this
--                     out from the stored plan; the browser never sends or
--                     sees it.
--   shown_conditions  the vocabulary keys the summary named
--   note              optional, at most 500 characters, for the team to
--                     read. Nothing sends it to an LLM.
--
-- Server-side only: RLS on and no policies, and anon and authenticated have
-- no grants. Only the service role (the backend, the experiment harness)
-- reads or writes it. One row per answer; answering again adds a row, and
-- the harness uses the latest per person and plan.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.similar_group_feedback (
  id               BIGSERIAL   PRIMARY KEY,
  user_id          UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id          TEXT        NOT NULL CHECK (length(path_id) BETWEEN 1 AND 100),
  answer           TEXT        NOT NULL CHECK (answer IN ('yes', 'somewhat', 'no')),
  note             TEXT        CHECK (note IS NULL OR length(note) <= 500),
  member_ids       UUID[]      NOT NULL,
  group_size       SMALLINT    NOT NULL CHECK (group_size >= 0),
  shown_conditions TEXT[]      NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS similar_group_feedback_user_idx
  ON public.similar_group_feedback (user_id, path_id, created_at DESC);

ALTER TABLE public.similar_group_feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.similar_group_feedback FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.similar_group_feedback_id_seq FROM anon, authenticated;

COMMENT ON TABLE public.similar_group_feedback IS
  'Answers to "Does this sound like people in a situation similar to yours?" about the group behind a plan. Server-side only (core/similar_group.py, STEP 60).';


-- STEP 61 — backend/database/migrations/2026_evaluation_runs.sql
-- ==================================================================
-- =====================================================================
-- Experiment run log for Pattern Recognition (STEP 61)
--
-- One row per run of the experiment harness (scripts/pattern_experiment.py,
-- core/evaluation_runs.py): the script, its git commit, when it started and
-- ended, and the inputs that decide its result:
--   * embeddings, and how many are stale;
--   * the anonymisation text version;
--   * a hash of the condition canonicalisation map;
--   * how many similarity labels there are;
--   * match_threshold, and the run's own settings.
-- Counts and settings only: no user ids, emails or free text.
--
-- Once this is applied, each run writes its row here, unless
-- EVALUATION_RUNS_DSN points it at another database. The run doesn't
-- change any other table. ended_at stays empty for a run that didn't finish.
--
-- Server-side only: RLS on, no policies, no grants to anon or authenticated.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.evaluation_runs (
  run_id      UUID        PRIMARY KEY,
  script      TEXT        NOT NULL CHECK (length(script) BETWEEN 1 AND 200),
  git_commit  TEXT        CHECK (git_commit IS NULL OR length(git_commit) <= 64),
  started_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ,
  inputs      JSONB       NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS evaluation_runs_started_idx
  ON public.evaluation_runs (script, started_at DESC);

ALTER TABLE public.evaluation_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.evaluation_runs FROM anon, authenticated;

COMMENT ON TABLE public.evaluation_runs IS
  'One row per Pattern Recognition experiment run: commit, times, and the inputs that decide its result. No user data (STEP 61).';


-- STEP 62 — backend/database/migrations/2026_onboarding_next_step.sql
-- ==================================================================

-- =====================================================================
-- "Do you know what to do next?" after setup (STEP 62)
--
-- Riipen Labs' cohort report (all 36 teams, September 2026) asked for "one
-- short qualitative question such as 'Did you know what to do next?'" and,
-- against mistaking completion for satisfaction, to "ask whether users
-- understood what to do next". The moderated sessions ask it; people using
-- the app on their own were never asked.
--
-- One more optional answer in the questions after setup (yes, not sure, no),
-- in the same row as the others. The app works before this is applied: the
-- answer is simply not kept (app/api/onboarding-feedback).
--
-- Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.onboarding_feedback
  ADD COLUMN IF NOT EXISTS next_step TEXT CHECK (next_step IN ('yes', 'not_sure', 'no'));

COMMENT ON COLUMN public.onboarding_feedback.next_step IS
  '"Do you know what to do next?" on the page after setup: yes, not_sure or no (STEP 62).';

-- A response may now be this answer alone.
ALTER TABLE public.onboarding_feedback DROP CONSTRAINT IF EXISTS onboarding_feedback_answered;
ALTER TABLE public.onboarding_feedback ADD CONSTRAINT onboarding_feedback_answered CHECK (
  info_before_signup IS NOT NULL OR setup_ease IS NOT NULL OR comment IS NOT NULL OR next_step IS NOT NULL
);

-- STEP 63 — backend/database/migrations/2026_badge_wording.sql
-- ==================================================================
-- =====================================================================
-- Tidbits badges say what earns them (STEP 63)
--
-- Riipen Labs, Group 34 found karma and up-votes unexplained. Tidbits now
-- calls karma "helpful points" and explains the rule (up-votes minus
-- down-votes, plus 15 for each accepted answer). Two badge descriptions
-- disagreed with how they are earned: "Helpful" said "Received 5 upvotes on
-- an answer" but is granted at 25 points, and "Community Pillar" said
-- "karma". Only these two rows change, and only while they still have the
-- old wording. The app works before this is applied: the old text shows.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

UPDATE public.community_badges
   SET description = 'Reached 25 helpful points'
 WHERE slug = 'helpful' AND description = 'Received 5 upvotes on an answer';

UPDATE public.community_badges
   SET description = 'Reached 1,000 helpful points'
 WHERE slug = 'community_pillar' AND description = 'Reached 1000 karma';

-- STEP 64 — backend/database/migrations/2026_profile_privacy.sql
-- ==================================================================
-- =====================================================================
-- Profiles: private by default, public fields through a view (STEP 64)
--
-- Found on 10 October 2026 while building Riipen Labs Group 34's profile
-- and friend card. The read rule on public.profiles ("profiles_read") let
-- anyone see the WHOLE row of a profile that was discoverable, or linked to
-- them by a connection or a pending request: email, date of birth,
-- preferences (which can hold a phone number for text reminders), location,
-- the app journey log and plan. A discoverable row was readable even
-- signed out, with the public key the website ships. The app's screens
-- never showed those fields, but the database API did.
--
-- 1. profiles: a person reads only their own row.
-- 2. public_profiles: what other people may see (name, picture, dream and
--    the new public fields below), for the same rows as before: your own,
--    discoverable ones, and anyone a connection or pending request links you
--    to. It runs with its owner's rights so it can read those rows, and
--    returns only these columns.
-- 3. search_profiles(q): Hare World's people search. Matches a display name
--    or username, or a WHOLE email address; it used to match any part of an
--    email, so searching "gmail" listed everyone discoverable with Gmail.
-- 4. New public profile fields for Group 34's profile page (slide 21) and
--    setup (slide 25): username, pronouns, bio, avatar_url (a photo).
-- 5. An "avatars" storage bucket for profile photos: 2 MB, PNG, JPEG or
--    WebP; each person can only write in, list and remove from their own
--    folder. Anyone with a photo's link can open it.
--
-- The app works before and after this is applied: it reads public_profiles
-- and search_profiles when they exist and falls back otherwise.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

-- 4. New public fields --------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username   TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS pronouns   TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio        TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_username_format;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_format
  CHECK (username IS NULL OR username ~ '^[a-z0-9_.]{3,20}$');
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_pronouns_length;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pronouns_length
  CHECK (pronouns IS NULL OR char_length(pronouns) <= 60);
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_bio_length;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_bio_length
  CHECK (bio IS NULL OR char_length(bio) <= 500);
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_avatar_url_length;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_url_length
  CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 500);

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_unique
  ON public.profiles (username) WHERE username IS NOT NULL;

COMMENT ON COLUMN public.profiles.username IS 'Optional @name other members see: 3-20 of a-z, 0-9, _ and . (STEP 64).';
COMMENT ON COLUMN public.profiles.pronouns IS 'Optional pronouns other members see (STEP 64).';
COMMENT ON COLUMN public.profiles.bio IS 'Optional short bio other members see, up to 500 characters (STEP 64).';
COMMENT ON COLUMN public.profiles.avatar_url IS 'Optional profile photo, in the avatars storage bucket (STEP 64).';

-- 1. Own row only -------------------------------------------------------
DROP POLICY IF EXISTS "profiles_read" ON public.profiles;
CREATE POLICY "profiles_read"
  ON public.profiles
  FOR SELECT
  USING (id = auth.uid());

COMMENT ON POLICY "profiles_read" ON public.profiles IS
  'Your own row only. Other people''s public fields come from public.public_profiles (STEP 64).';

-- 2. What other people may see -------------------------------------------
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT p.id,
       p.display_name,
       p.avatar_emoji,
       p.dream,
       p.full_name,
       p.role,
       p.discoverable,
       p.created_at,
       p.username,
       p.pronouns,
       p.bio,
       p.avatar_url
  FROM public.profiles p
 WHERE p.id = auth.uid()
    OR p.discoverable = TRUE
    OR EXISTS (
         SELECT 1 FROM public.social_connections sc
          WHERE sc.status IN ('connected', 'pending')
            AND (
                  (sc.owner_id = auth.uid() AND sc.target_user_id = p.id)
               OR (sc.target_user_id = auth.uid() AND sc.owner_id = p.id)
                )
       );

COMMENT ON VIEW public.public_profiles IS
  'The public part of a profile, for the rows profiles_read used to allow: your own, discoverable ones, and anyone a connected or pending connection links you to. Runs with its owner''s rights and returns only these columns (STEP 64).';

REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- 3. People search -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_profiles(q TEXT)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  avatar_emoji TEXT,
  dream TEXT,
  username TEXT,
  pronouns TEXT,
  avatar_url TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH term AS (
    SELECT ltrim(trim(coalesce(q, '')), '@') AS t
  ), pattern AS (
    SELECT t,
           replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') AS esc
      FROM term
  )
  SELECT p.id, p.display_name, p.avatar_emoji, p.dream, p.username, p.pronouns, p.avatar_url
    FROM public.profiles p, pattern
   WHERE auth.uid() IS NOT NULL
     AND char_length(pattern.t) >= 2
     AND p.discoverable = TRUE
     AND p.id <> auth.uid()
     AND (
           p.display_name ILIKE '%' || pattern.esc || '%'
        OR p.username ILIKE pattern.esc || '%'
        OR lower(p.email) = lower(pattern.t)
         )
   ORDER BY p.display_name NULLS LAST
   LIMIT 20
$$;

COMMENT ON FUNCTION public.search_profiles(TEXT) IS
  'Hare World people search: discoverable profiles by display name, username prefix, or a whole email address. Returns public fields only (STEP 64).';

REVOKE ALL ON FUNCTION public.search_profiles(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(TEXT) TO authenticated;

-- 5. Profile photos ------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', TRUE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "avatars_insert_own" ON storage.objects;
CREATE POLICY "avatars_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_update_own" ON storage.objects;
CREATE POLICY "avatars_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_delete_own" ON storage.objects;
CREATE POLICY "avatars_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Listing and removing your own photos need to read your own folder.
DROP POLICY IF EXISTS "avatars_read_own" ON storage.objects;
CREATE POLICY "avatars_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);


-- STEP 65 — backend/database/migrations/2026_blocks_and_account_deletion.sql
-- ==================================================================
-- =====================================================================
-- Blocking, "friends since", and deleting your own account (STEP 65)
--
-- Riipen Labs, Group 34: a person's card (slide 20) has Block and says how
-- long you have been connected; Your profile (slide 21) has Delete account.
--
-- 1. social_connections.connected_at: when a request was accepted. Rows
--    accepted before this stay empty (nobody recorded it), and the card
--    says when the request was sent instead. Set only by the database.
-- 2. user_blocks and block_user(target). Blocking someone removes every
--    connection and request between you, both ways; hides each of you from
--    the other (public_profiles, search_profiles); and refuses new requests
--    between you (a trigger). Only the person who blocked can see or undo
--    it, and the other person is not told. my_blocked_people() lists them
--    with names, since a block hides the blocked person's profile.
-- 3. delete_my_account(confirm): deletes the signed-in person's account and
--    everything linked to it, straight away. confirm must be 'DELETE';
--    anything else deletes nothing and answers 'not_confirmed', which the
--    app uses to check this is switched on. Team accounts (role admin or
--    moderator) answer 'staff' and are never deleted this way.
-- 4. Reading your own folder of the avatars bucket, which listing and
--    removing your own photos need. (Added to STEP 64 on 10 October too;
--    repeated here for a database that ran STEP 64 before then.)
--
-- Run after STEP 64. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. When you connected ---------------------------------------------------
ALTER TABLE public.social_connections ADD COLUMN IF NOT EXISTS connected_at TIMESTAMPTZ;

COMMENT ON COLUMN public.social_connections.connected_at IS
  'When the request was accepted (STEP 65). Empty for rows accepted before STEP 65, and for rows that are not connected.';

CREATE OR REPLACE FUNCTION public.stamp_connected_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'connected' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'connected' THEN
      NEW.connected_at := now();
    ELSE
      -- Nobody can rewrite when it happened.
      NEW.connected_at := OLD.connected_at;
    END IF;
  ELSE
    NEW.connected_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_connected_at ON public.social_connections;
CREATE TRIGGER trg_stamp_connected_at
  BEFORE INSERT OR UPDATE ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.stamp_connected_at();

-- 2. Blocking --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON public.user_blocks (blocked_id);

COMMENT ON TABLE public.user_blocks IS
  'Who blocked whom (STEP 65). Only the blocker can read or delete their rows; rows are added by block_user().';

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_blocks_read_own" ON public.user_blocks;
CREATE POLICY "user_blocks_read_own" ON public.user_blocks
  FOR SELECT TO authenticated
  USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS "user_blocks_delete_own" ON public.user_blocks;
CREATE POLICY "user_blocks_delete_own" ON public.user_blocks
  FOR DELETE TO authenticated
  USING (blocker_id = auth.uid());

REVOKE ALL ON public.user_blocks FROM anon;
REVOKE INSERT, UPDATE ON public.user_blocks FROM authenticated;
GRANT SELECT, DELETE ON public.user_blocks TO authenticated;

CREATE OR REPLACE FUNCTION public.block_user(target UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF target IS NULL OR target = me THEN
    RAISE EXCEPTION 'Choose someone else to block' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id)
  VALUES (me, target)
  ON CONFLICT DO NOTHING;

  DELETE FROM public.social_connections
   WHERE (owner_id = me AND target_user_id = target)
      OR (owner_id = target AND target_user_id = me);
END;
$$;

COMMENT ON FUNCTION public.block_user(UUID) IS
  'Block someone: removes every connection and request between you, both ways, and hides you from each other (STEP 65).';

REVOKE ALL ON FUNCTION public.block_user(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_blocked_people()
RETURNS TABLE (id UUID, display_name TEXT, avatar_emoji TEXT, blocked_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.blocked_id, p.display_name, p.avatar_emoji, b.created_at
    FROM public.user_blocks b
    LEFT JOIN public.profiles p ON p.id = b.blocked_id
   WHERE b.blocker_id = auth.uid()
   ORDER BY b.created_at DESC
$$;

COMMENT ON FUNCTION public.my_blocked_people() IS
  'The people you blocked, with their display name and picture, so you can unblock them (STEP 65).';

REVOKE ALL ON FUNCTION public.my_blocked_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_blocked_people() TO authenticated;

-- No new connection or request between two people when either blocked the
-- other. The hint says which, for the message the app shows.
CREATE OR REPLACE FUNCTION public.refuse_blocked_connection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.target_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_blocks
              WHERE blocker_id = NEW.owner_id AND blocked_id = NEW.target_user_id) THEN
    RAISE EXCEPTION 'You blocked this person' USING ERRCODE = 'P0001', HINT = 'blocked_by_you';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_blocks
              WHERE blocker_id = NEW.target_user_id AND blocked_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'This person can''t be added' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_refuse_blocked_connection ON public.social_connections;
CREATE TRIGGER trg_refuse_blocked_connection
  BEFORE INSERT OR UPDATE OF target_user_id, owner_id ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.refuse_blocked_connection();

-- What other people may see (STEP 64), now leaving out anyone either of you
-- blocked.
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT p.id,
       p.display_name,
       p.avatar_emoji,
       p.dream,
       p.full_name,
       p.role,
       p.discoverable,
       p.created_at,
       p.username,
       p.pronouns,
       p.bio,
       p.avatar_url
  FROM public.profiles p
 WHERE p.id = auth.uid()
    OR (
         NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = auth.uid() AND b.blocked_id = p.id)
               OR (b.blocker_id = p.id AND b.blocked_id = auth.uid())
         )
     AND (
           p.discoverable = TRUE
        OR EXISTS (
             SELECT 1 FROM public.social_connections sc
              WHERE sc.status IN ('connected', 'pending')
                AND (
                      (sc.owner_id = auth.uid() AND sc.target_user_id = p.id)
                   OR (sc.target_user_id = auth.uid() AND sc.owner_id = p.id)
                    )
           )
         )
       );

COMMENT ON VIEW public.public_profiles IS
  'The public part of a profile, for the rows profiles_read used to allow: your own, discoverable ones, and anyone a connected or pending connection links you to; never someone either of you blocked. Runs with its owner''s rights and returns only these columns (STEP 64, blocks STEP 65).';

REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.search_profiles(q TEXT)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  avatar_emoji TEXT,
  dream TEXT,
  username TEXT,
  pronouns TEXT,
  avatar_url TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH term AS (
    SELECT ltrim(trim(coalesce(q, '')), '@') AS t
  ), pattern AS (
    SELECT t,
           replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') AS esc
      FROM term
  )
  SELECT p.id, p.display_name, p.avatar_emoji, p.dream, p.username, p.pronouns, p.avatar_url
    FROM public.profiles p, pattern
   WHERE auth.uid() IS NOT NULL
     AND char_length(pattern.t) >= 2
     AND p.discoverable = TRUE
     AND p.id <> auth.uid()
     AND NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = auth.uid() AND b.blocked_id = p.id)
               OR (b.blocker_id = p.id AND b.blocked_id = auth.uid())
         )
     AND (
           p.display_name ILIKE '%' || pattern.esc || '%'
        OR p.username ILIKE pattern.esc || '%'
        OR lower(p.email) = lower(pattern.t)
         )
   ORDER BY p.display_name NULLS LAST
   LIMIT 20
$$;

COMMENT ON FUNCTION public.search_profiles(TEXT) IS
  'Hare World people search: discoverable profiles by display name, username prefix, or a whole email address, leaving out anyone either of you blocked. Returns public fields only (STEP 64, blocks STEP 65).';

REVOKE ALL ON FUNCTION public.search_profiles(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(TEXT) TO authenticated;

-- 3. Deleting your own account -------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_my_account(confirm TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  r RECORD;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND role IN ('admin', 'moderator')) THEN
    RETURN 'staff';
  END IF;
  IF confirm IS DISTINCT FROM 'DELETE' THEN
    RETURN 'not_confirmed';
  END IF;

  -- Tables that hold a person's id without a foreign key, so nothing below
  -- would reach them. Each only if it exists here.
  FOR r IN
    SELECT t.tbl, t.col
      FROM (VALUES
              ('reflections', 'user_id'),
              ('adaptation_outcomes', 'user_id'),
              ('calendar_outcomes', 'user_id'),
              ('pattern_user_embeddings', 'user_id'),
              ('pattern_user_feedback', 'query_user_id'),
              ('pattern_user_feedback', 'retrieved_user_id'),
              ('user_latest_context', 'user_id'),
              ('servicehub_agent_decisions', 'user_id'),
              ('generation_jobs', 'user_id'),
              ('agent_memory', 'user_id'),
              ('user_paths', 'user_id')
           ) AS t(tbl, col)
     WHERE EXISTS (SELECT 1 FROM information_schema.columns c
                    WHERE c.table_schema = 'public' AND c.table_name = t.tbl AND c.column_name = t.col)
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE %I = $1', r.tbl, r.col) USING me;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'user_latest_context' AND column_name = 'retrieved_user_ids') THEN
    EXECUTE 'UPDATE public.user_latest_context SET retrieved_user_ids = array_remove(retrieved_user_ids, $1) WHERE $1 = ANY (retrieved_user_ids)' USING me;
  END IF;

  -- References with no ON DELETE rule would stop the delete. Clear the
  -- optional ones (who locked, resolved or reviewed something), so other
  -- people's records stay; remove rows that can't exist without the person.
  FOR r IN
    SELECT con.conrelid::regclass AS tbl, att.attname AS col, att.attnotnull AS required
      FROM pg_constraint con
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
     WHERE con.contype = 'f'
       AND con.confrelid IN ('public.profiles'::regclass, 'auth.users'::regclass)
       AND con.confdeltype IN ('a', 'r')
       AND array_length(con.conkey, 1) = 1
       AND con.connamespace = 'public'::regnamespace
       AND con.conrelid <> 'public.profiles'::regclass
  LOOP
    IF r.required THEN
      EXECUTE format('DELETE FROM %s WHERE %I = $1', r.tbl, r.col) USING me;
    ELSE
      EXECUTE format('UPDATE %s SET %I = NULL WHERE %I = $1', r.tbl, r.col, r.col) USING me;
    END IF;
  END LOOP;

  -- The profile, and with it everything that cascades from it.
  DELETE FROM public.profiles WHERE id = me;

  -- The sign-in itself, and everything that cascades from it. Where this
  -- database role may not touch auth.users, the app finishes with the
  -- admin API.
  BEGIN
    DELETE FROM auth.users WHERE id = me;
  EXCEPTION WHEN insufficient_privilege THEN
    RETURN 'profile_deleted';
  END;
  RETURN 'deleted';
END;
$$;

COMMENT ON FUNCTION public.delete_my_account(TEXT) IS
  'Deletes the signed-in person''s account and everything linked to it when confirm = ''DELETE''; otherwise deletes nothing and answers not_confirmed. Team accounts answer staff (STEP 65).';

REVOKE ALL ON FUNCTION public.delete_my_account(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(TEXT) TO authenticated;

-- 4. Your own photos -----------------------------------------------------
DROP POLICY IF EXISTS "avatars_read_own" ON storage.objects;
CREATE POLICY "avatars_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);


-- STEP 66 — backend/database/migrations/2026_social_features.sql
-- ==================================================================
-- =====================================================================
-- Hare World's people features, with rules in the database (STEP 66)
--
-- Riipen Labs, Group 34 found that most of Hare World's people features
-- didn't work (slides 8, 19 and 20): messages went to the wrong person and
-- were never shown, the meme feed showed only your own, "Mentor call" was a
-- timer, and mentor tasks, notes of support and working on a race together
-- had nothing behind them. The app now reads and writes these tables as the
-- signed-in person, so the rules below are what keeps them private.
--
-- Everything here is only between two people a connection links (accepted,
-- either direction), never between people where either blocked the other
-- (STEP 65), and has a limit per hour or day against floods.
--
-- 1. messages: chat, and notes of support (kind = 'support'). Each person
--    reads their own conversations; sends as themselves; can unsend what
--    they sent; marks what they received as read (mark_conversation_read).
--    report_message() keeps a copy for the team to review.
-- 2. memes: an emoji or a short text with a caption, for your connections
--    (all of them, or the ones you pick). Likes are counted by the database.
-- 3. video_calls: a call booked with a time and a link to a video room.
--    Either person can cancel it or mark it done (set_call_status).
-- 4. mentor_tasks: someone who chose you as their mentor can be sent small
--    tasks; they accept, decline or tick them off (set_mentor_task_status).
-- 5. race_collabs: invite a connection to work on one of your goals
--    together; they accept or decline (respond_race_collab).
-- 6. block_user() also clears what was waiting between two people: calls
--    still booked, task suggestions and invitations.
--
-- Updates from your people need no table: connected people can already read
-- each other's progress (race_progress) and paths (user_paths).
--
-- The tables in 1 to 3 came from the first schema (database/schema.sql) and
-- were repointed at profiles in STEP 22. Whatever rules they had are removed
-- first, so only these apply.
--
-- Run after STEP 65. Idempotent. Safe to re-run.
-- =====================================================================

-- Helpers ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.connected_pair(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.social_connections sc
     WHERE sc.status = 'connected'
       AND ((sc.owner_id = a AND sc.target_user_id = b)
         OR (sc.owner_id = b AND sc.target_user_id = a))
  )
$$;

CREATE OR REPLACE FUNCTION public.blocked_pair(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks ub
     WHERE (ub.blocker_id = a AND ub.blocked_id = b)
        OR (ub.blocker_id = b AND ub.blocked_id = a)
  )
$$;

REVOKE ALL ON FUNCTION public.connected_pair(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.blocked_pair(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.connected_pair(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.blocked_pair(UUID, UUID) TO authenticated;

-- The check every new row between two people goes through.
CREATE OR REPLACE FUNCTION public.check_people_pair(a UUID, b UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF a IS NULL OR b IS NULL OR a = b THEN
    RAISE EXCEPTION 'Choose someone else' USING ERRCODE = 'P0001', HINT = 'not_connected';
  END IF;
  IF public.blocked_pair(a, b) THEN
    RAISE EXCEPTION 'Not available' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  IF NOT public.connected_pair(a, b) THEN
    RAISE EXCEPTION 'Only with people you are connected to' USING ERRCODE = 'P0001', HINT = 'not_connected';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_people_pair(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Start from no rules on the old tables.
DO $$
DECLARE
  p RECORD;
BEGIN
  FOR p IN
    SELECT policyname, tablename FROM pg_policies
     WHERE schemaname = 'public' AND tablename IN ('messages', 'memes', 'meme_likes', 'video_calls')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- 1. Messages and notes of support ---------------------------------------
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'message';
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('message', 'support'));

CREATE INDEX IF NOT EXISTS messages_sender_receiver_idx ON public.messages (sender_id, receiver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_receiver_unread_idx ON public.messages (receiver_id) WHERE read_at IS NULL;

COMMENT ON COLUMN public.messages.kind IS 'message: chat. support: a note of support (STEP 66).';

CREATE OR REPLACE FUNCTION public.check_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.sender_id, NEW.receiver_id);
  NEW.content := btrim(coalesce(NEW.content, ''));
  IF NEW.content = '' THEN
    RAISE EXCEPTION 'Write something first' USING ERRCODE = 'P0001', HINT = 'empty';
  END IF;
  IF char_length(NEW.content) > (CASE WHEN NEW.kind = 'support' THEN 300 ELSE 2000 END) THEN
    RAISE EXCEPTION 'Too long' USING ERRCODE = 'P0001', HINT = 'too_long';
  END IF;
  IF (SELECT count(*) FROM public.messages
       WHERE sender_id = NEW.sender_id AND created_at > (now() - interval '1 hour')) >= 120 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.created_at := now();
  NEW.read_at := NULL;
  NEW.deleted_at := NULL;
  -- Shown at once. Reports (report_message) go to the team.
  NEW.is_moderated := FALSE;
  NEW.moderation_status := 'approved';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_new_message ON public.messages;
CREATE TRIGGER trg_check_new_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.check_new_message();

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "messages_read_own" ON public.messages
  FOR SELECT TO authenticated
  USING (auth.uid() IN (sender_id, receiver_id) AND deleted_at IS NULL);

CREATE POLICY "messages_send_as_self" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid());

CREATE POLICY "messages_unsend_own" ON public.messages
  FOR DELETE TO authenticated
  USING (sender_id = auth.uid());

REVOKE ALL ON public.messages FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.messages TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(other UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  UPDATE public.messages
     SET read_at = now()
   WHERE receiver_id = auth.uid() AND sender_id = other AND read_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_conversation_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS public.message_reports (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id       UUID        REFERENCES public.messages(id) ON DELETE SET NULL,
  reporter_id      UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_user_id UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  content_snapshot TEXT,
  reason           TEXT        CHECK (reason IS NULL OR char_length(reason) <= 500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at      TIMESTAMPTZ,
  resolved_by      UUID        REFERENCES public.profiles(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.message_reports IS
  'Messages reported by the person who received them, with a copy of the text, for the team to review (STEP 66).';

ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reports_read" ON public.message_reports;
CREATE POLICY "message_reports_read" ON public.message_reports
  FOR SELECT TO authenticated
  USING (
    reporter_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = auth.uid() AND pr.role IN ('admin', 'moderator'))
  );

REVOKE ALL ON public.message_reports FROM anon, authenticated;
GRANT SELECT ON public.message_reports TO authenticated;

CREATE OR REPLACE FUNCTION public.report_message(message UUID, why TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m public.messages%ROWTYPE;
  report_id UUID;
BEGIN
  SELECT * INTO m FROM public.messages WHERE id = message AND receiver_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  INSERT INTO public.message_reports (message_id, reporter_id, reported_user_id, content_snapshot, reason)
  VALUES (m.id, auth.uid(), m.sender_id, m.content, left(nullif(btrim(coalesce(why, '')), ''), 500))
  RETURNING id INTO report_id;
  RETURN report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.report_message(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_message(UUID, TEXT) TO authenticated;

-- 2. Memes -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_new_meme()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  person UUID;
BEGIN
  IF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'No author' USING ERRCODE = 'P0001', HINT = 'empty';
  END IF;
  -- Pictures would need checking before others see them; emoji and words don't.
  IF NEW.content_type NOT IN ('emoji', 'text') THEN
    RAISE EXCEPTION 'Emoji or text only' USING ERRCODE = 'P0001', HINT = 'type';
  END IF;
  NEW.content := btrim(coalesce(NEW.content, ''));
  NEW.caption := nullif(btrim(coalesce(NEW.caption, '')), '');
  IF NEW.content = '' THEN
    RAISE EXCEPTION 'Write something first' USING ERRCODE = 'P0001', HINT = 'empty';
  END IF;
  IF char_length(NEW.content) > 300 OR char_length(coalesce(NEW.caption, '')) > 200 THEN
    RAISE EXCEPTION 'Too long' USING ERRCODE = 'P0001', HINT = 'too_long';
  END IF;
  NEW.shared_with := coalesce(NEW.shared_with, '{}');
  FOREACH person IN ARRAY NEW.shared_with LOOP
    PERFORM public.check_people_pair(NEW.user_id, person);
  END LOOP;
  IF (SELECT count(*) FROM public.memes
       WHERE user_id = NEW.user_id AND created_at > (now() - interval '1 hour')) >= 30 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.likes := 0;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_new_meme ON public.memes;
CREATE TRIGGER trg_check_new_meme
  BEFORE INSERT ON public.memes
  FOR EACH ROW EXECUTE FUNCTION public.check_new_meme();

ALTER TABLE public.memes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "memes_read" ON public.memes
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      public.connected_pair(auth.uid(), user_id)
      AND NOT public.blocked_pair(auth.uid(), user_id)
      AND (cardinality(coalesce(shared_with, '{}')) = 0 OR auth.uid() = ANY (shared_with))
    )
  );

CREATE POLICY "memes_post_as_self" ON public.memes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "memes_delete_own" ON public.memes
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.memes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.memes TO authenticated;

ALTER TABLE public.meme_likes ENABLE ROW LEVEL SECURITY;

-- A like is seen with a meme you can see (the memes rule applies inside).
CREATE POLICY "meme_likes_read" ON public.meme_likes
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.memes m WHERE m.id = meme_id));

CREATE POLICY "meme_likes_add_own" ON public.meme_likes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.memes m WHERE m.id = meme_id));

CREATE POLICY "meme_likes_remove_own" ON public.meme_likes
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.meme_likes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.meme_likes TO authenticated;

CREATE OR REPLACE FUNCTION public.count_meme_likes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target UUID := coalesce(NEW.meme_id, OLD.meme_id);
BEGIN
  UPDATE public.memes
     SET likes = (SELECT count(*) FROM public.meme_likes WHERE meme_id = target)
   WHERE id = target;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_count_meme_likes ON public.meme_likes;
CREATE TRIGGER trg_count_meme_likes
  AFTER INSERT OR DELETE ON public.meme_likes
  FOR EACH ROW EXECUTE FUNCTION public.count_meme_likes();

-- 3. Calls -------------------------------------------------------------------
ALTER TABLE public.video_calls ADD COLUMN IF NOT EXISTS room_url TEXT;
ALTER TABLE public.video_calls DROP CONSTRAINT IF EXISTS video_calls_room_url_check;
ALTER TABLE public.video_calls ADD CONSTRAINT video_calls_room_url_check
  CHECK (room_url IS NULL OR (room_url ~ '^https://[^[:space:]<>"]+$' AND char_length(room_url) <= 300));

COMMENT ON COLUMN public.video_calls.room_url IS 'The video room for the call: one the app made, or a link the person pasted (STEP 66).';

CREATE OR REPLACE FUNCTION public.check_new_call()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.caller_id, NEW.receiver_id);
  NEW.notes := nullif(btrim(coalesce(NEW.notes, '')), '');
  IF char_length(coalesce(NEW.notes, '')) > 500 THEN
    RAISE EXCEPTION 'Too long' USING ERRCODE = 'P0001', HINT = 'too_long';
  END IF;
  IF (SELECT count(*) FROM public.video_calls
       WHERE caller_id = NEW.caller_id AND created_at > (now() - interval '1 day')) >= 20 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.status := 'scheduled';
  NEW.scheduled_at := coalesce(NEW.scheduled_at, now());
  NEW.started_at := NULL;
  NEW.ended_at := NULL;
  NEW.duration := NULL;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_new_call ON public.video_calls;
CREATE TRIGGER trg_check_new_call
  BEFORE INSERT ON public.video_calls
  FOR EACH ROW EXECUTE FUNCTION public.check_new_call();

ALTER TABLE public.video_calls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "video_calls_read_own" ON public.video_calls
  FOR SELECT TO authenticated
  USING (auth.uid() IN (caller_id, receiver_id));

CREATE POLICY "video_calls_book_as_self" ON public.video_calls
  FOR INSERT TO authenticated
  WITH CHECK (caller_id = auth.uid());

REVOKE ALL ON public.video_calls FROM anon, authenticated;
GRANT SELECT, INSERT ON public.video_calls TO authenticated;

CREATE OR REPLACE FUNCTION public.set_call_status(call UUID, new_status TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF new_status NOT IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'Cancel it or mark it done' USING ERRCODE = '22023';
  END IF;
  UPDATE public.video_calls
     SET status = new_status,
         ended_at = CASE WHEN new_status = 'completed' THEN now() ELSE ended_at END
   WHERE id = call AND auth.uid() IN (caller_id, receiver_id) AND status = 'scheduled';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Call not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_call_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_call_status(UUID, TEXT) TO authenticated;

-- 4. Tasks from mentors --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mentor_tasks (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id  UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mentee_id  UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title      TEXT        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  note       TEXT        CHECK (note IS NULL OR char_length(note) <= 500),
  due_on     DATE,
  status     TEXT        NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested', 'accepted', 'done', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mentor_tasks_not_self CHECK (mentor_id <> mentee_id)
);

CREATE INDEX IF NOT EXISTS mentor_tasks_mentee_idx ON public.mentor_tasks (mentee_id, status);
CREATE INDEX IF NOT EXISTS mentor_tasks_mentor_idx ON public.mentor_tasks (mentor_id);

COMMENT ON TABLE public.mentor_tasks IS
  'Small tasks a mentor suggests to someone who chose them as a mentor; that person accepts, declines or ticks them off (STEP 66).';

CREATE OR REPLACE FUNCTION public.check_new_mentor_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.mentor_id, NEW.mentee_id);
  -- Only someone the mentee chose as their mentor.
  IF NOT EXISTS (
    SELECT 1 FROM public.social_connections sc
     WHERE sc.owner_id = NEW.mentee_id AND sc.target_user_id = NEW.mentor_id
       AND sc.category = 'mentors' AND sc.status = 'connected'
  ) THEN
    RAISE EXCEPTION 'Only for people who chose you as a mentor' USING ERRCODE = 'P0001', HINT = 'not_mentor';
  END IF;
  NEW.title := btrim(coalesce(NEW.title, ''));
  NEW.note := nullif(btrim(coalesce(NEW.note, '')), '');
  IF (SELECT count(*) FROM public.mentor_tasks
       WHERE mentor_id = NEW.mentor_id AND created_at > (now() - interval '1 day')) >= 30 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.status := 'suggested';
  NEW.created_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_new_mentor_task ON public.mentor_tasks;
CREATE TRIGGER trg_check_new_mentor_task
  BEFORE INSERT ON public.mentor_tasks
  FOR EACH ROW EXECUTE FUNCTION public.check_new_mentor_task();

ALTER TABLE public.mentor_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mentor_tasks_read_own" ON public.mentor_tasks;
CREATE POLICY "mentor_tasks_read_own" ON public.mentor_tasks
  FOR SELECT TO authenticated
  USING (auth.uid() IN (mentor_id, mentee_id));

DROP POLICY IF EXISTS "mentor_tasks_suggest_as_self" ON public.mentor_tasks;
CREATE POLICY "mentor_tasks_suggest_as_self" ON public.mentor_tasks
  FOR INSERT TO authenticated
  WITH CHECK (mentor_id = auth.uid());

DROP POLICY IF EXISTS "mentor_tasks_remove_own" ON public.mentor_tasks;
CREATE POLICY "mentor_tasks_remove_own" ON public.mentor_tasks
  FOR DELETE TO authenticated
  USING (auth.uid() IN (mentor_id, mentee_id));

REVOKE ALL ON public.mentor_tasks FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.mentor_tasks TO authenticated;

CREATE OR REPLACE FUNCTION public.set_mentor_task_status(task UUID, new_status TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF new_status NOT IN ('accepted', 'done', 'declined', 'suggested') THEN
    RAISE EXCEPTION 'Accept, decline or tick it off' USING ERRCODE = '22023';
  END IF;
  UPDATE public.mentor_tasks
     SET status = new_status, updated_at = now()
   WHERE id = task AND mentee_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_mentor_task_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_mentor_task_status(UUID, TEXT) TO authenticated;

-- 5. Goals together ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.race_collabs (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  partner_id   UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal         TEXT        NOT NULL CHECK (char_length(goal) BETWEEN 1 AND 200),
  note         TEXT        CHECK (note IS NULL OR char_length(note) <= 300),
  status       TEXT        NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted', 'declined')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  CONSTRAINT race_collabs_not_self CHECK (owner_id <> partner_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS race_collabs_once ON public.race_collabs (owner_id, partner_id, lower(goal));
CREATE INDEX IF NOT EXISTS race_collabs_partner_idx ON public.race_collabs (partner_id, status);

COMMENT ON TABLE public.race_collabs IS
  'One of your goals, worked on with a connection who accepted (STEP 66).';

CREATE OR REPLACE FUNCTION public.check_new_race_collab()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.owner_id, NEW.partner_id);
  NEW.goal := btrim(coalesce(NEW.goal, ''));
  NEW.note := nullif(btrim(coalesce(NEW.note, '')), '');
  IF (SELECT count(*) FROM public.race_collabs
       WHERE owner_id = NEW.owner_id AND created_at > (now() - interval '1 day')) >= 20 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.status := 'invited';
  NEW.responded_at := NULL;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_new_race_collab ON public.race_collabs;
CREATE TRIGGER trg_check_new_race_collab
  BEFORE INSERT ON public.race_collabs
  FOR EACH ROW EXECUTE FUNCTION public.check_new_race_collab();

ALTER TABLE public.race_collabs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "race_collabs_read_own" ON public.race_collabs;
CREATE POLICY "race_collabs_read_own" ON public.race_collabs
  FOR SELECT TO authenticated
  USING (auth.uid() IN (owner_id, partner_id));

DROP POLICY IF EXISTS "race_collabs_invite_as_self" ON public.race_collabs;
CREATE POLICY "race_collabs_invite_as_self" ON public.race_collabs
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "race_collabs_leave" ON public.race_collabs;
CREATE POLICY "race_collabs_leave" ON public.race_collabs
  FOR DELETE TO authenticated
  USING (auth.uid() IN (owner_id, partner_id));

REVOKE ALL ON public.race_collabs FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.race_collabs TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_race_collab(collab UUID, accept BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.race_collabs
     SET status = CASE WHEN accept THEN 'accepted' ELSE 'declined' END,
         responded_at = now()
   WHERE id = collab AND partner_id = auth.uid() AND status = 'invited';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_race_collab(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_race_collab(UUID, BOOLEAN) TO authenticated;

-- 6. Blocking clears what was waiting ----------------------------------------
CREATE OR REPLACE FUNCTION public.block_user(target UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF target IS NULL OR target = me THEN
    RAISE EXCEPTION 'Choose someone else to block' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id)
  VALUES (me, target)
  ON CONFLICT DO NOTHING;

  DELETE FROM public.social_connections
   WHERE (owner_id = me AND target_user_id = target)
      OR (owner_id = target AND target_user_id = me);

  -- What was waiting between the two of you (STEP 66).
  UPDATE public.video_calls SET status = 'cancelled'
   WHERE status = 'scheduled'
     AND ((caller_id = me AND receiver_id = target) OR (caller_id = target AND receiver_id = me));
  DELETE FROM public.mentor_tasks
   WHERE status = 'suggested'
     AND ((mentor_id = me AND mentee_id = target) OR (mentor_id = target AND mentee_id = me));
  DELETE FROM public.race_collabs
   WHERE status = 'invited'
     AND ((owner_id = me AND partner_id = target) OR (owner_id = target AND partner_id = me));
END;
$$;

COMMENT ON FUNCTION public.block_user(UUID) IS
  'Block someone: removes every connection and request between you, both ways, hides you from each other (STEP 65), and clears booked calls, task suggestions and invitations between you (STEP 66).';

REVOKE ALL ON FUNCTION public.block_user(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(UUID) TO authenticated;


-- STEP 67 — backend/database/migrations/2026_message_report_review.sql
-- ==================================================================
-- =====================================================================
-- Reviewing reported messages (STEP 67)
--
-- STEP 66 kept a copy of every reported message in message_reports, but
-- nobody could review them except in the database. ResourceHub's admin
-- area now has Reported messages (/admin/messages), where the team reads
-- each report, writes what was done, marks it resolved, and can ban the
-- sender from there.
--
-- 1. message_reports.resolution: what the team did, in a sentence.
-- 2. A banned account (profiles.role = 'banned', set in Admin, then Users)
--    can no longer message, send notes, share memes, book
--    calls, suggest tasks or invite people to goals, and nobody can do those
--    with them. Until now a ban only applied in ResourceHub.
--
-- Run after STEP 66. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. What was done ---------------------------------------------------------
ALTER TABLE public.message_reports ADD COLUMN IF NOT EXISTS resolution TEXT;
ALTER TABLE public.message_reports DROP CONSTRAINT IF EXISTS message_reports_resolution_length;
ALTER TABLE public.message_reports ADD CONSTRAINT message_reports_resolution_length
  CHECK (resolution IS NULL OR char_length(resolution) <= 500);

COMMENT ON COLUMN public.message_reports.resolution IS
  'What the team did about the report, written when it was resolved (STEP 67).';

CREATE INDEX IF NOT EXISTS message_reports_open_idx
  ON public.message_reports (created_at DESC) WHERE resolved_at IS NULL;

-- 2. A ban applies to Hare World too ---------------------------------------
CREATE OR REPLACE FUNCTION public.check_people_pair(a UUID, b UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF a IS NULL OR b IS NULL OR a = b THEN
    RAISE EXCEPTION 'Choose someone else' USING ERRCODE = 'P0001', HINT = 'not_connected';
  END IF;
  -- Banned by the team (STEP 67). Said the same way as a block, so the other
  -- person isn't told why.
  IF EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id IN (a, b) AND pr.role = 'banned') THEN
    RAISE EXCEPTION 'Not available' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  IF public.blocked_pair(a, b) THEN
    RAISE EXCEPTION 'Not available' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  IF NOT public.connected_pair(a, b) THEN
    RAISE EXCEPTION 'Only with people you are connected to' USING ERRCODE = 'P0001', HINT = 'not_connected';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_people_pair(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Memes shared with all your connections name nobody, so the check above
-- isn't reached; the meme check says it itself.
CREATE OR REPLACE FUNCTION public.check_new_meme()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  person UUID;
BEGIN
  IF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'No author' USING ERRCODE = 'P0001', HINT = 'empty';
  END IF;
  -- Banned by the team (STEP 67): no memes, even for all connections.
  IF EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = NEW.user_id AND pr.role = 'banned') THEN
    RAISE EXCEPTION 'Not available' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  -- Pictures would need checking before others see them; emoji and words don't.
  IF NEW.content_type NOT IN ('emoji', 'text') THEN
    RAISE EXCEPTION 'Emoji or text only' USING ERRCODE = 'P0001', HINT = 'type';
  END IF;
  NEW.content := btrim(coalesce(NEW.content, ''));
  NEW.caption := nullif(btrim(coalesce(NEW.caption, '')), '');
  IF NEW.content = '' THEN
    RAISE EXCEPTION 'Write something first' USING ERRCODE = 'P0001', HINT = 'empty';
  END IF;
  IF char_length(NEW.content) > 300 OR char_length(coalesce(NEW.caption, '')) > 200 THEN
    RAISE EXCEPTION 'Too long' USING ERRCODE = 'P0001', HINT = 'too_long';
  END IF;
  NEW.shared_with := coalesce(NEW.shared_with, '{}');
  FOREACH person IN ARRAY NEW.shared_with LOOP
    PERFORM public.check_people_pair(NEW.user_id, person);
  END LOOP;
  IF (SELECT count(*) FROM public.memes
       WHERE user_id = NEW.user_id AND created_at > (now() - interval '1 hour')) >= 30 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  NEW.likes := 0;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;


-- STEP 68 — backend/database/migrations/2026_security_hardening.sql
-- ==================================================================
-- =====================================================================
-- Security hardening (STEP 68)
--
-- Items from the October 2026 review that were left open, now closed.
--
-- 1. Connections need consent. The app always sent a request to a real
--    person as 'pending', but the database let a signed-in person insert a
--    row already 'connected' (or 'matched'), or set their own pending request
--    to 'connected', straight through the API. A connection opens the other
--    person's plan, calendar and progress (is_connected_to) and, since STEP
--    66, messages and calls. Now a request to a real person starts pending,
--    and only the person asked can accept it. Cards saved by name (no
--    account behind them) are unchanged. The server (service role) and the
--    SQL editor are trusted, as before.
-- 2. Roles are given by the team. profiles.role is also the "who are you"
--    answer people set in ResourceHub (self advocate, parent, caregiver, and
--    so on), and STEP 55 only stopped people giving themselves 'admin'. Now
--    nobody can give themselves 'admin', 'moderator' or 'banned', or change
--    their role once the team has set one of those: a ban sticks.
-- 3. One admin check. is_admin() was public.admin_users only, while
--    ResourceHub's admin area checked profiles.role = 'admin'. Now either
--    counts. With 2, role 'admin' can only be set by the team.
-- 4. Reported messages are read by admins (is_admin()), not by anyone with
--    role 'moderator', which people could give themselves until 2.
-- 5. Saved plans no longer hold other people. Each plan kept the people
--    Pattern Recognition matched it with (account ids, conditions, goals
--    summary, success rate), and plans are readable by their owner and by
--    connected people through the API. They move to public.plan_matches,
--    which only the server reads (the "people like you" feature, STEP 60);
--    the plan keeps how many there were (similar_users_count). The planning
--    service saves new plans the same way. Someone who deletes their account
--    is taken out of every match list.
--
-- Run after STEP 67. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Connections need consent --------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_connection_consent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  -- The server and the SQL editor are trusted.
  IF me IS NULL THEN
    RETURN NEW;
  END IF;
  -- A card saved by name has nobody to ask.
  IF NEW.target_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'A request to someone starts as pending' USING ERRCODE = 'P0001', HINT = 'pending_only';
    END IF;
    RETURN NEW;
  END IF;

  -- Pointing a row at someone else starts it over.
  IF (NEW.target_user_id IS DISTINCT FROM OLD.target_user_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id)
     AND NEW.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'A request to someone starts as pending' USING ERRCODE = 'P0001', HINT = 'pending_only';
  END IF;

  -- Only the person asked accepts, and only a pending request.
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('connected', 'matched') THEN
    IF OLD.status IS DISTINCT FROM 'pending' OR me IS DISTINCT FROM NEW.target_user_id THEN
      RAISE EXCEPTION 'Only the person asked can accept' USING ERRCODE = 'P0001', HINT = 'not_yours';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_connection_consent ON public.social_connections;
CREATE TRIGGER trg_guard_connection_consent
  BEFORE INSERT OR UPDATE ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.guard_connection_consent();

-- 2. Roles are given by the team ------------------------------------------
-- Same function and trigger as STEP 55, now covering every role the team
-- gives, and keeping it once given.
CREATE OR REPLACE FUNCTION public.protect_profile_admin_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.role IN ('admin', 'moderator', 'banned')
       AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM NEW.role) THEN
      RAISE EXCEPTION 'This role is given by the team, not from a profile.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF TG_OP = 'UPDATE'
       AND OLD.role IN ('admin', 'moderator', 'banned')
       AND NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'This role was set by the team and can only be changed by the team.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS protect_profile_admin_role ON public.profiles;
CREATE TRIGGER protect_profile_admin_role
  BEFORE INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_admin_role();

-- 3. One admin check -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
$$;

COMMENT ON FUNCTION public.is_admin() IS
  'Whether the signed-in caller is an admin: in public.admin_users, or profiles.role = ''admin'' (which only the team can set, STEP 68).';

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 4. Reported messages: admins only ---------------------------------------
DROP POLICY IF EXISTS "message_reports_read" ON public.message_reports;
CREATE POLICY "message_reports_read" ON public.message_reports
  FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin());

-- 5. Saved plans no longer hold other people ------------------------------
CREATE TABLE IF NOT EXISTS public.plan_matches (
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id            TEXT        NOT NULL,
  similar_users      JSONB       NOT NULL DEFAULT '[]'::jsonb,
  retrieved_user_ids JSONB       NOT NULL DEFAULT '[]'::jsonb,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, path_id)
);

COMMENT ON TABLE public.plan_matches IS
  'The people Pattern Recognition matched each plan with. Server only (no policies); the plan keeps only how many (STEP 68).';

ALTER TABLE public.plan_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_matches FROM anon, authenticated;

-- Move what the saved plans hold. Each step leaves alone anything that isn't
-- the shape it expects. Only plans whose account still exists are copied:
-- production has plans left by deleted accounts (5 on 11 October), and one
-- of them stopped the whole step. Those are still emptied below; there is
-- nobody to keep their matches for. One copy per plan, its last answer.
INSERT INTO public.plan_matches (user_id, path_id, similar_users, retrieved_user_ids)
SELECT DISTINCT ON (up.user_id, up.path_id)
       up.user_id,
       up.path_id,
       CASE WHEN jsonb_typeof(e.r->'result'->'similar_users') = 'array' THEN e.r->'result'->'similar_users' ELSE '[]'::jsonb END,
       CASE WHEN jsonb_typeof(e.r->'result'->'retrieved_user_ids') = 'array' THEN e.r->'result'->'retrieved_user_ids' ELSE '[]'::jsonb END
  FROM public.user_paths up
 CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(up.payload->'agentResponses') = 'array' THEN up.payload->'agentResponses' ELSE '[]'::jsonb END
       ) WITH ORDINALITY AS e(r, ord)
 WHERE up.path_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = up.user_id)
   AND e.r->>'agentId' = 'pattern_recognition'
   AND jsonb_typeof(e.r->'result') = 'object'
   AND (e.r->'result' ? 'similar_users' OR e.r->'result' ? 'retrieved_user_ids')
 ORDER BY up.user_id, up.path_id, e.ord DESC
ON CONFLICT (user_id, path_id) DO UPDATE
  SET similar_users = EXCLUDED.similar_users,
      retrieved_user_ids = EXCLUDED.retrieved_user_ids,
      updated_at = now();

UPDATE public.user_paths up
   SET payload = jsonb_set(
         up.payload,
         '{agentResponses}',
         (SELECT jsonb_agg(
                   CASE
                     WHEN r->>'agentId' = 'pattern_recognition' AND jsonb_typeof(r->'result') = 'object' THEN
                       jsonb_set(r, '{result}',
                         ((r->'result') - 'similar_users' - 'retrieved_user_ids')
                         || jsonb_build_object('similar_users_count',
                              CASE WHEN jsonb_typeof(r->'result'->'similar_users') = 'array'
                                   THEN jsonb_array_length(r->'result'->'similar_users')
                                   ELSE 0 END))
                     ELSE r
                   END
                   ORDER BY ord)
            FROM jsonb_array_elements(up.payload->'agentResponses') WITH ORDINALITY AS e(r, ord)))
 WHERE jsonb_typeof(up.payload->'agentResponses') = 'array'
   AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(up.payload->'agentResponses') AS r
          WHERE r->>'agentId' = 'pattern_recognition'
            AND jsonb_typeof(r->'result') = 'object'
            AND (r->'result' ? 'similar_users' OR r->'result' ? 'retrieved_user_ids'));

-- Someone who deletes their account leaves every match list too. Before
-- this, a deleted person's entry (conditions, goals summary) stayed inside
-- other people's saved plans.
CREATE OR REPLACE FUNCTION public.forget_in_plan_matches()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.plan_matches pm
     SET similar_users = coalesce((
           SELECT jsonb_agg(e) FROM jsonb_array_elements(pm.similar_users) AS e
            WHERE coalesce(e->>'user_id', e->>'userId', '') <> OLD.id::text), '[]'::jsonb),
         retrieved_user_ids = coalesce((
           SELECT jsonb_agg(x) FROM jsonb_array_elements(pm.retrieved_user_ids) AS x
            WHERE (x #>> '{}') <> OLD.id::text), '[]'::jsonb),
         updated_at = now()
   WHERE jsonb_typeof(pm.similar_users) = 'array'
     AND jsonb_typeof(pm.retrieved_user_ids) = 'array'
     AND (pm.similar_users::text LIKE '%' || OLD.id::text || '%'
       OR pm.retrieved_user_ids::text LIKE '%' || OLD.id::text || '%');
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_forget_in_plan_matches ON public.profiles;
CREATE TRIGGER trg_forget_in_plan_matches
  AFTER DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.forget_in_plan_matches();


-- STEP 69 — backend/database/migrations/2026_feedback_and_device.sql
-- ==================================================================
-- =====================================================================
-- Feedback at any time, and phone or computer (STEP 69)
--
-- Riipen Labs, Groups 31 to 33 (September 2026):
--
-- 1. Group 31: "allow first-time users to continue to submit more feedback
--    based off of their own experiences with the app", "what they liked/
--    found overwhelming"; Group 32: "their feedback directly shapes the
--    app". Until now that was an email address, or answering a check-in
--    when the app asked. The glossary (/help#tell-us) now has a short form
--    anyone signed in can use at any time. Its answers are kept with the
--    check-ins (STEP 46) as kind 'feedback', apart from the check-ins the
--    app asks for, so the share who find it useful is not skewed by people
--    who came to tell us something.
--
-- 2. Group 33: "mobile metrics", and setup that works the same on a phone.
--    The funnel's events (STEP 45) record whether the visit was on a phone,
--    a tablet or a computer (from the screen, nothing else), so the funnel
--    report can compare setup and returns by device.
--
-- Until this is applied, feedback is kept as a usefulness check-in and
-- events are kept without the device. Nothing else changes.
--
-- Run after STEP 68. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Feedback at any time ---------------------------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.checkin_responses'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%inactive_email%'
  LOOP
    EXECUTE format('ALTER TABLE public.checkin_responses DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.checkin_responses ADD CONSTRAINT checkin_responses_kind_check
  CHECK (kind IN ('inactive_email', 'welcome_back', 'usefulness', 'feedback'));

COMMENT ON COLUMN public.checkin_responses.kind IS
  'inactive_email and welcome_back: why they stopped; usefulness: the in-app question; feedback: sent from the glossary''s form at any time (STEP 69).';

-- 2. Phone, tablet or computer ---------------------------------------------
ALTER TABLE public.onboarding_events ADD COLUMN IF NOT EXISTS device TEXT;
ALTER TABLE public.onboarding_events DROP CONSTRAINT IF EXISTS onboarding_events_device_check;
ALTER TABLE public.onboarding_events ADD CONSTRAINT onboarding_events_device_check
  CHECK (device IS NULL OR device IN ('phone', 'tablet', 'computer'));

COMMENT ON COLUMN public.onboarding_events.device IS
  'phone, tablet or computer, from the screen width and a touch screen, for the funnel report (STEP 69).';



-- STEP 70 — backend/database/migrations/2026_express_setup.sql
-- ==================================================================
-- =====================================================================
-- Express setup: the tour's tasks, and "was making your account clear and
-- quick?" (STEP 70)
--
-- Riipen Labs, Groups 25 to 30 (September 2026):
--
-- 1. Group 27: the tour should have "prompts that have users complete a
--    task before moving to the next feature", and the employer should
--    "track onboarding completion, drop-off by step, and return usage".
--    The tour now asks for one small thing on each part (open your next
--    step, open the Calendar, pick today's energy, open Display) and sends
--    'tour' events: "start", "task.<id>" when done, "skip.<id>", "finish"
--    and "close". Nothing typed is sent.
--
-- 2. Group 25: "Autinerary could also directly ask beta testers if signup
--    felt clear and quick." One more optional answer in the questions after
--    setup (yes, mostly, no), in the same row as the others.
--
-- The "Complete your profile" card (Groups 29 and 30) needs nothing here:
-- it sends the ask_later events STEP 50 already allows.
--
-- This replaces STEP 51's list of events and keeps every event in it. Until
-- this is applied, tour events are dropped and the new answer is not kept;
-- nothing else changes (app/api/events, app/api/onboarding-feedback).
-- Reported by backend/scripts/onboarding_funnel.py.
--
-- Run after STEP 69. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. The tour's events -------------------------------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save',
    'feature_use', 'ask_later',
    'rh_visit', 'rh_setup_step', 'rh_setup_complete', 'rh_first_resource',
    'rh_search', 'rh_prompt',
    'tour'
  ));

-- 2. "Was making your account clear and quick?" -----------------------------
ALTER TABLE public.onboarding_feedback
  ADD COLUMN IF NOT EXISTS signup_clear TEXT CHECK (signup_clear IN ('yes', 'mostly', 'no'));

COMMENT ON COLUMN public.onboarding_feedback.signup_clear IS
  '"Was making your account clear and quick?" on the page after setup: yes, mostly or no (STEP 70).';

-- A response may now be this answer alone.
ALTER TABLE public.onboarding_feedback DROP CONSTRAINT IF EXISTS onboarding_feedback_answered;
ALTER TABLE public.onboarding_feedback ADD CONSTRAINT onboarding_feedback_answered CHECK (
  info_before_signup IS NOT NULL OR setup_ease IS NOT NULL OR comment IS NOT NULL
  OR next_step IS NOT NULL OR signup_clear IS NOT NULL
);



-- STEP 71 — backend/database/migrations/2026_paced_setup.sql
-- ==================================================================
-- =====================================================================
-- Paced setup: the energy check-in and Start here's optional questions
-- (STEP 71)
--
-- Riipen Labs, Groups 20 to 24 (September 2026):
--
-- 1. Group 23: "Introduce an initial question asking users to select their
--    current energy level ... so the setup length dynamically adapts to what
--    they can handle in that moment", and compare "completion, time-to-finish,
--    points of confusion, and early engagement" for the shorter and fuller
--    paths. Setup's first step now asks, optionally, how much energy someone
--    has for setting up today, and sends 'setup_energy' with the answer
--    (low, some or plenty).
--
-- 2. Group 21: "a short survey guide ... that asks users 5 targeted simple
--    multiple choice questions and directs them to the most relevant
--    section". Start here asks two; after the starter resources it now offers
--    three more, optional (where you are, how soon, how you like to start), and
--    sends 'start_refine' with the answer (for example "soon.today").
--
-- Nothing typed is sent. This replaces STEP 70's list of events and keeps
-- every event in it. Until this is applied, both new events are dropped and
-- nothing else changes (app/api/events always answers 204). Reported by
-- backend/scripts/onboarding_funnel.py.
--
-- Run after STEP 70. Idempotent. Safe to re-run.
-- =====================================================================

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.onboarding_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%landing_view%'
  LOOP
    EXECUTE format('ALTER TABLE public.onboarding_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.onboarding_events
  ADD CONSTRAINT onboarding_events_event_check CHECK (event IN (
    'landing_view', 'signup_view', 'signup_complete',
    'onboarding_step_view', 'onboarding_complete', 'app_open',
    'start_role', 'start_pathway', 'start_open', 'start_useful', 'start_save',
    'feature_use', 'ask_later',
    'rh_visit', 'rh_setup_step', 'rh_setup_complete', 'rh_first_resource',
    'rh_search', 'rh_prompt',
    'tour',
    'setup_energy', 'start_refine'
  ));


-- =====================================================================
-- STEP 72 — backend/database/migrations/2026_schedule_feedback.sql
-- =====================================================================
-- =====================================================================
-- Schedule feedback: "Did this schedule work for you?" (STEP 72)
--
-- Calendar Optimization has nothing to judge a week by: calendar_outcomes
-- and reflections have 0 rows, and the confidence it reported was 0.75 for
-- everyone (docs/reports/calendar-optimization-2026-10-13.md). This asks
-- the person, once per generated schedule, yes or no.
--
-- Same pattern as milestone_ratings (STEP 54): written by the backend
-- (POST /api/schedule-feedback), which checks the schedule is in the
-- person's own path; read back by GET /api/schedule-feedback/{pathId}.
--   * schedule_id: the calendar result's scheduleId, or 'path:<path_id>' for
--     a schedule generated before schedules had ids. path_id is kept too, so
--     an answer can be joined to its path.
--   * Once per schedule: one row per (user_id, schedule_id), never updated.
--     An answer given stands; there is no update policy.
--
-- Behind a flag, off by default: SCHEDULE_FEEDBACK_ENABLED=true on the
-- backend and NEXT_PUBLIC_SCHEDULE_FEEDBACK_ENABLED=true in the app. Until
-- this is applied the route answers that feedback isn't available, and the
-- app shows nothing.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.schedule_feedback (
  id           BIGSERIAL   PRIMARY KEY,
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id      TEXT        NOT NULL CHECK (length(path_id) BETWEEN 1 AND 100),
  schedule_id  TEXT        NOT NULL CHECK (length(schedule_id) BETWEEN 1 AND 120),
  answer       TEXT        NOT NULL CHECK (answer IN ('yes', 'no')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, schedule_id)
);

ALTER TABLE public.schedule_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Read own schedule feedback" ON public.schedule_feedback;
CREATE POLICY "Read own schedule feedback" ON public.schedule_feedback
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Add own schedule feedback" ON public.schedule_feedback;
CREATE POLICY "Add own schedule feedback" ON public.schedule_feedback
  FOR INSERT WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE public.schedule_feedback IS
  '"Did this schedule work for you?" yes or no, once per generated schedule (STEP 72).';


-- =====================================================================
-- STEP 73 — backend/database/migrations/2026_adaptation_offers.sql
-- =====================================================================
-- =====================================================================
-- Adaptation offers: a suggested change, offered and answered (STEP 73)
--
-- Adaptation never changed anyone's plan: its rules couldn't fire, and no
-- route applied one (8 October audit). It now suggests one change to one
-- milestone at a time, on the Path page, and only the person's Accept
-- changes their stored path (docs/reports/adaptation-2026-10-13.md).
--
-- Every offer and its answer is a row in adaptation_outcomes:
--   * path_id, milestone_id: the step it names (ids repeat across a
--     person's paths, so both);
--   * suggestion_id: fixed by rule, path and milestone, unique per person,
--     so a suggestion is offered once, whatever the answer;
--   * change: what it would change, and the words it was offered with;
--   * offered_at, accepted_at, dismissed_at ("Not now"): one answer at most.
-- rule_fired holds the rule's name, as for the rows before.
--
-- close_adaptation_loop credited every unresolved row of the last 14 days
-- with the next journal entry's reward. Offers are not fired adaptations,
-- so it now leaves them out.
--
-- Written by the backend only (api/routes/adaptations.py), as before: RLS
-- stays on with no policies. Off unless ADAPTATION_OFFERS_ENABLED=true on
-- the backend and NEXT_PUBLIC_ADAPTATION_OFFERS_ENABLED=true in the app;
-- until this is applied the route says offers aren't available.
--
-- Run after STEP 71. Independent of STEP 72 (schedule feedback), which may come
-- before or after it. Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.adaptation_outcomes
  ADD COLUMN IF NOT EXISTS path_id        TEXT,
  ADD COLUMN IF NOT EXISTS milestone_id   TEXT,
  ADD COLUMN IF NOT EXISTS suggestion_id  TEXT,
  ADD COLUMN IF NOT EXISTS change         JSONB,
  ADD COLUMN IF NOT EXISTS offered_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dismissed_at   TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS adaptation_outcomes_offer_once
  ON public.adaptation_outcomes (user_id, suggestion_id)
  WHERE suggestion_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS adaptation_outcomes_offers_by_path
  ON public.adaptation_outcomes (user_id, path_id)
  WHERE suggestion_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adaptation_outcomes_one_answer') THEN
    ALTER TABLE public.adaptation_outcomes
      ADD CONSTRAINT adaptation_outcomes_one_answer CHECK (accepted_at IS NULL OR dismissed_at IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adaptation_outcomes_offer_named') THEN
    ALTER TABLE public.adaptation_outcomes
      ADD CONSTRAINT adaptation_outcomes_offer_named
      CHECK (suggestion_id IS NULL OR (path_id IS NOT NULL AND milestone_id IS NOT NULL AND offered_at IS NOT NULL));
  END IF;
END $$;

-- The journal's reward loop: unchanged, except that offers are left out.
CREATE OR REPLACE FUNCTION public.close_adaptation_loop(
  user_id_in UUID,
  reward_in  REAL
)
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  affected INT;
BEGIN
  UPDATE public.adaptation_outcomes
     SET next_reflection_reward = reward_in,
         outcome_resolved_at    = NOW()
   WHERE user_id = user_id_in
     AND next_reflection_reward IS NULL
     AND suggestion_id IS NULL
     AND created_at > NOW() - INTERVAL '14 days';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

COMMENT ON COLUMN public.adaptation_outcomes.suggestion_id IS
  'An offered change (STEP 73): fixed by rule, path and milestone; offered once per person.';


-- =====================================================================
-- STEP 74 — backend/database/migrations/2026_adaptation_helped.sql
-- =====================================================================
-- =====================================================================
-- Adaptation offers: "Did that help?", twice (STEP 74)
--
-- After someone accepts a suggested change (STEP 73), the Path asks once,
-- yes or no, whether it helped; and once more on their first visit to the
-- Path at least 7 days after accepting. No scheduled job: the backend works
-- out which question is due when the Path asks for its suggestions
-- (api/routes/adaptations.py). Both answers are kept on the offer's row.
--
--   helped_first, helped_first_at    the answer after accepting
--   helped_second, helped_second_at  the answer 7 days or more later
--
-- Only an accepted offer can have an answer. Written by the backend only.
-- Off unless ADAPTATION_OFFERS_ENABLED=true and
-- NEXT_PUBLIC_ADAPTATION_OFFERS_ENABLED=true.
--
-- Run after STEP 73. Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.adaptation_outcomes
  ADD COLUMN IF NOT EXISTS helped_first      TEXT,
  ADD COLUMN IF NOT EXISTS helped_first_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS helped_second     TEXT,
  ADD COLUMN IF NOT EXISTS helped_second_at  TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adaptation_outcomes_helped_answers') THEN
    ALTER TABLE public.adaptation_outcomes
      ADD CONSTRAINT adaptation_outcomes_helped_answers
      CHECK ((helped_first IS NULL OR helped_first IN ('yes', 'no'))
         AND (helped_second IS NULL OR helped_second IN ('yes', 'no')));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adaptation_outcomes_helped_after_accept') THEN
    ALTER TABLE public.adaptation_outcomes
      ADD CONSTRAINT adaptation_outcomes_helped_after_accept
      CHECK ((helped_first IS NULL AND helped_second IS NULL) OR accepted_at IS NOT NULL);
  END IF;
END $$;

COMMENT ON COLUMN public.adaptation_outcomes.helped_second IS
  '"Did it help?" asked again on the first Path visit 7 or more days after accepting (STEP 74).';


-- =====================================================================
-- STEP 75 — backend/database/migrations/2026_tidbits_content_notes.sql
-- =====================================================================
-- =====================================================================
-- Tidbits: a content note on a post (STEP 75)
--
-- Riipen Labs, Group 15 (September 2026): "Visible safety signals in
-- community spaces: clear moderation policy, content warnings, and an easy
-- report path, especially for first-time posters".
--
-- A post about something hard can carry one note, from a fixed list
-- (servicehub-mvp/lib/community/contentNotes.ts). Readers see the note
-- first; the post and its answers open only when they choose, and the feed
-- shows the note instead of the post's first lines.
--
-- Posts are written by ResourceHub's server (service role), as before; RLS
-- is unchanged. Until this is applied, a post asked with a note is saved
-- without it, and nothing else changes.
--
-- STEPs 72 to 74 (schedule feedback, adaptation offers) came with the
-- agent work, merged on 15 October; this one does not depend on them.
-- Run after STEP 71. Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS content_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_content_note_check') THEN
    ALTER TABLE public.community_posts
      ADD CONSTRAINT community_posts_content_note_check
      CHECK (content_note IS NULL OR content_note IN ('self_harm', 'abuse', 'crisis', 'medical', 'food', 'loss', 'other'));
  END IF;
END $$;

COMMENT ON COLUMN public.community_posts.content_note IS
  'A content note the author chose (STEP 75): readers see it first and open the post when they choose.';

-- =====================================================================
-- STEP 76 — backend/database/migrations/2026_early_checkin.sql
-- =====================================================================
-- =====================================================================
-- The day-3 check-in (STEP 76)
--
-- Riipen Labs, Group 12 (September 2026): "Trigger quick micro-surveys on
-- Day 3 and Day 7 to gather actionable product feedback during the user's
-- initial 7-14 day experience." Day 7 is the existing usefulness question
-- (STEP 46). Day 3 is new: the Path asks, once, how it is going and what, if
-- anything, is in the way (components/CheckinPrompt.tsx), and offers a
-- change matched to the answer, as the other check-ins do (lib/checkin.ts).
--
-- Its answers are kept with the other check-ins (STEP 46) as kind 'early'.
-- Two of its answers are new: 'going_fine' ("It's going well") and
-- 'unclear_next' ("I'm not sure what to do next"). The rest are the stop
-- reasons already allowed.
--
-- Until this is applied, a day-3 answer is kept as a usefulness check-in
-- whose comment starts "Day 3 check-in:", and the funnel report counts it
-- as day 3. Nothing else changes.
--
-- Run after STEP 75. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. The kind ---------------------------------------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.checkin_responses'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%inactive_email%'
  LOOP
    EXECUTE format('ALTER TABLE public.checkin_responses DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.checkin_responses ADD CONSTRAINT checkin_responses_kind_check
  CHECK (kind IN ('inactive_email', 'welcome_back', 'usefulness', 'feedback', 'early'));

-- 2. The answers ------------------------------------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.checkin_responses'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%not_what_i_needed%'
  LOOP
    EXECUTE format('ALTER TABLE public.checkin_responses DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.checkin_responses ADD CONSTRAINT checkin_responses_reason_check
  CHECK (reason IN (
    'too_much', 'not_what_i_needed', 'hard_to_find', 'no_time',
    'not_useful_yet', 'just_exploring', 'other',
    'going_fine', 'unclear_next'
  ));

COMMENT ON COLUMN public.checkin_responses.kind IS
  'inactive_email, welcome_back, usefulness (asked in the app from day 7, or the day-14 email), feedback (the glossary form, STEP 69), early (asked in the app on days 3 to 6, STEP 76).';

-- =====================================================================
-- STEP 77 — backend/database/migrations/2026_resource_search_scale.sql
-- =====================================================================
-- =====================================================================
-- ResourceHub search for tens of thousands of places (STEP 77)
--
-- The team's planning note (October 2026), Goal 0: up to 50,000 more
-- services in Ontario, domain-specific (diagnosis, therapists, doctors,
-- riding and animal programs, swimming, job training and hiring) and
-- general (study spots, cafés, zoos, amusement parks, restaurants, hotels,
-- banks), shown on every ResourceHub that reads this database.
--
-- Search read every matching place into the app's server and sorted there,
-- capped at 20,000 matches in id order. With about 60,000 places a broad
-- search would have ranked and counted an arbitrary third of them, and
-- nearby places could have been missing. This moves the work into the
-- database:
--
--   1. search_resource_page(p jsonb): the same filters, the same order
--      (near first, then the chosen sort) and the same counts as
--      servicehub-mvp/lib/supabase/queries.ts, one page at a time. Runs
--      with the caller's rights, so row-level security still applies.
--   2. A trigram index over each approved place's name, description and
--      category, which the text filters use.
--   3. resource_categories(): the category list, every category however
--      many places there are (it was read 1,000 rows at a time, to 20,000).
--   4. resources.import_batch: which bulk import added a row, so a batch can
--      be found, checked and, if needed, hidden again (status 'rejected');
--      nothing is deleted.
--   5. resources.geo_lat, geo_lng and geo_province: the map point and the
--      province from the location, kept as columns the database works out
--      when a row is written, so distance is plain arithmetic at search time.
--   6. The team columns on saved_resources (calls_scheduled, contract_sent,
--      added_to_team_at), from servicehub-mvp/scripts/add-build-team-fields.sql,
--      which never reached this runbook. "Add to my team" and "Sign them on"
--      use them (the planning note's three clicks). Nothing if they are there.
--
-- Until this is applied, ResourceHub searches the way it did, and nothing
-- else changes. Run after STEP 76. Idempotent. Safe to re-run.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 4. The import batch -------------------------------------------------------
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS import_batch TEXT;

CREATE INDEX IF NOT EXISTS resources_import_batch_idx
  ON public.resources (import_batch)
  WHERE import_batch IS NOT NULL;

COMMENT ON COLUMN public.resources.import_batch IS
  'Which bulk import added this row (e.g. ontario-2026-10), so the batch can be found and, if needed, hidden again (STEP 77). Empty for everything else.';

-- 2. The text index ---------------------------------------------------------
-- The same expression search_resource_page() matches against, written the
-- same way, so the planner can use it.
CREATE INDEX IF NOT EXISTS resources_search_trgm_idx
  ON public.resources
  USING gin ((lower(coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(category, ''))) gin_trgm_ops)
  WHERE status = 'approved';

-- Provinces, as servicehub-mvp/lib/places/province.ts compares them:
-- "Ontario", "ON" and "on." are the same place. Defined before the columns
-- that use it.
CREATE OR REPLACE FUNCTION public.province_key(v TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN x IS NULL OR x = '' THEN NULL
    WHEN x IN ('ab', 'alberta') THEN 'AB'
    WHEN x IN ('bc', 'british columbia', 'colombie-britannique') THEN 'BC'
    WHEN x IN ('mb', 'manitoba') THEN 'MB'
    WHEN x IN ('nb', 'new brunswick', 'nouveau-brunswick') THEN 'NB'
    WHEN x IN ('nl', 'newfoundland and labrador', 'newfoundland', 'labrador', 'terre-neuve-et-labrador') THEN 'NL'
    WHEN x IN ('ns', 'nova scotia', 'nouvelle-écosse') THEN 'NS'
    WHEN x IN ('nt', 'northwest territories', 'territoires du nord-ouest') THEN 'NT'
    WHEN x IN ('nu', 'nunavut') THEN 'NU'
    WHEN x IN ('on', 'ontario') THEN 'ON'
    WHEN x IN ('pe', 'prince edward island', 'pei', 'île-du-prince-édouard') THEN 'PE'
    WHEN x IN ('qc', 'quebec', 'québec') THEN 'QC'
    WHEN x IN ('sk', 'saskatchewan') THEN 'SK'
    WHEN x IN ('yt', 'yukon', 'yukon territory') THEN 'YT'
    ELSE x
  END
  FROM (SELECT regexp_replace(lower(btrim(v)), '\.$', '') AS x) n
$$;

-- 5. The map point and province, worked out when a row is written ----------
-- A coordinate that is missing, not a number, or 0 counts as no point, as in
-- the app (calculateDistance is only used when lat and lng are set).
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS geo_lat DOUBLE PRECISION GENERATED ALWAYS AS (
    CASE WHEN (location->>'lat') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' THEN nullif((location->>'lat')::double precision, 0) END
  ) STORED,
  ADD COLUMN IF NOT EXISTS geo_lng DOUBLE PRECISION GENERATED ALWAYS AS (
    CASE WHEN (location->>'lng') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' THEN nullif((location->>'lng')::double precision, 0) END
  ) STORED,
  ADD COLUMN IF NOT EXISTS geo_province TEXT GENERATED ALWAYS AS (public.province_key(location->>'province')) STORED;

COMMENT ON COLUMN public.resources.geo_lat IS 'location.lat as a number, or empty when there is no usable point (STEP 77).';
COMMENT ON COLUMN public.resources.geo_lng IS 'location.lng as a number, or empty when there is no usable point (STEP 77).';
COMMENT ON COLUMN public.resources.geo_province IS 'location.province as a comparable key, ON for Ontario (STEP 77).';

-- 1. One page of search results ---------------------------------------------
-- p (all optional):
--   groups        [[term, ...], ...]  every group must match: any of its terms
--                                      in the name, description or category
--   soft          [term, ...]          count towards relevance only
--   categories    [text]               category, ignoring case
--   age_ranges    [text]               serves any of these
--   first_party   boolean              Autinerary's own
--   source_types  [text]
--   min_price, max_price
--   life          [keyword]            any of a life area's keywords
--   cond_keys     [text], cond_ids [uuid]   a condition: in the text, or rated for it
--   allowed       [uuid]               narrowed by ratings (minimum, norms, raters)
--   lat, lng, province, radius_km, max_km, near_first
--   sort          [{key, direction}]   relevance, rating, reviews, distance, newest, cost
--   offset, limit
-- Returns {total, near_count, rows: [{id, distance, avg, n}]}.
CREATE OR REPLACE FUNCTION public.search_resource_page(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  hay CONSTANT TEXT := 'lower(coalesce(r.name, '''') || '' '' || coalesce(r.description, '''') || '' '' || coalesce(r.category, ''''))';
  w TEXT[];
  g JSONB;
  t TEXT;
  ors TEXT[];
  all_terms TEXT[] := '{}';
  score TEXT := '0';
  ord TEXT[] := '{}';
  rule JSONB;
  dir TEXT;
  lat DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lat') = 'number' THEN (p->>'lat')::double precision END;
  lng DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lng') = 'number' THEN (p->>'lng')::double precision END;
  radius DOUBLE PRECISION := coalesce(CASE WHEN jsonb_typeof(p->'radius_km') = 'number' THEN (p->>'radius_km')::double precision END, 50);
  max_km DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'max_km') = 'number' THEN (p->>'max_km')::double precision END;
  prov TEXT := public.province_key(p->>'province');
  near_first BOOLEAN := coalesce((p->>'near_first')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL;
  lim INTEGER := least(greatest(coalesce((p->>'limit')::integer, 20), 1), 100);
  off INTEGER := least(greatest(coalesce((p->>'offset')::integer, 0), 0), 100000);
  categories TEXT[];
  ages TEXT[];
  sources TEXT[];
  cond_ids UUID[];
  allowed UUID[];
  min_price NUMERIC := CASE WHEN jsonb_typeof(p->'min_price') = 'number' THEN (p->>'min_price')::numeric END;
  max_price NUMERIC := CASE WHEN jsonb_typeof(p->'max_price') = 'number' THEN (p->>'max_price')::numeric END;
  result JSONB;

  -- A search term as the app cleans it (lib/search/words.ts): lower case,
  -- letters, digits, spaces, apostrophes, hyphens and underscores.
  clean TEXT;
BEGIN
  w := ARRAY[format('r.status = %L', CASE WHEN p->>'status' = 'pending' THEN 'pending' ELSE 'approved' END)];

  -- Text groups: each must match.
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'groups') = 'array' THEN p->'groups' ELSE '[]'::jsonb END)
  LOOP
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(g) = 'array' THEN g ELSE '[]'::jsonb END)
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
      all_terms := all_terms || clean;
    END LOOP;
    IF array_length(ors, 1) > 0 THEN
      w := w || ('(' || array_to_string(ors, ' OR ') || ')');
    END IF;
  END LOOP;

  FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'soft') = 'array' THEN p->'soft' ELSE '[]'::jsonb END)
  LOOP
    clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
    CONTINUE WHEN clean = '';
    all_terms := all_terms || clean;
  END LOOP;

  -- Relevance: each term in the name 10, in the description 5, as the app scores it.
  FOR t IN SELECT DISTINCT unnest(all_terms)
  LOOP
    score := score || format(' + (CASE WHEN lower(r.name) LIKE %1$L THEN 10 ELSE 0 END) + (CASE WHEN lower(coalesce(r.description, '''')) LIKE %1$L THEN 5 ELSE 0 END)', '%' || t || '%');
  END LOOP;

  IF jsonb_typeof(p->'categories') = 'array' AND jsonb_array_length(p->'categories') > 0 THEN
    SELECT array_agg(value) INTO categories FROM jsonb_array_elements_text(p->'categories');
    w := w || 'r.category ILIKE ANY ($3)'::text;
  END IF;
  IF jsonb_typeof(p->'age_ranges') = 'array' AND jsonb_array_length(p->'age_ranges') > 0 THEN
    SELECT array_agg(value) INTO ages FROM jsonb_array_elements_text(p->'age_ranges');
    w := w || 'r.age_ranges && $4'::text;
  END IF;
  IF coalesce((p->>'first_party')::boolean, false) THEN
    w := w || 'r.is_first_party'::text;
  END IF;
  IF jsonb_typeof(p->'source_types') = 'array' AND jsonb_array_length(p->'source_types') > 0 THEN
    SELECT array_agg(value) INTO sources FROM jsonb_array_elements_text(p->'source_types');
    w := w || 'r.source_type = ANY ($5)'::text;
  END IF;

  -- Price: a place with no price is shown unless a minimum above 0 is set.
  IF min_price IS NOT NULL AND min_price > 0 THEN
    w := w || format('r.price >= %s', min_price);
    IF max_price IS NOT NULL THEN w := w || format('r.price <= %s', max_price); END IF;
  ELSIF max_price IS NOT NULL THEN
    w := w || format('(r.price IS NULL OR r.price <= %s)', max_price);
  END IF;

  -- A life area: any of its keywords.
  IF jsonb_typeof(p->'life') = 'array' AND jsonb_array_length(p->'life') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'life')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- A condition: in the place's text, or among the norms it was rated for.
  IF jsonb_typeof(p->'cond_keys') = 'array' AND jsonb_array_length(p->'cond_keys') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'cond_keys')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF jsonb_typeof(p->'cond_ids') = 'array' AND jsonb_array_length(p->'cond_ids') > 0 THEN
      SELECT array_agg(value::uuid) INTO cond_ids FROM jsonb_array_elements_text(p->'cond_ids');
      ors := ors || 'r.id = ANY ($6)'::text;
    END IF;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- Narrowed by ratings. An empty list means nothing matches.
  IF jsonb_typeof(p->'allowed') = 'array' THEN
    SELECT coalesce(array_agg(value::uuid), '{}') INTO allowed FROM jsonb_array_elements_text(p->'allowed');
    w := w || 'r.id = ANY ($7)'::text;
  END IF;

  -- Order: near first when asked, then each sort rule, then id.
  IF near_first THEN
    ord := ord || 'near_group'::text || 'CASE WHEN near_group = 1 THEN no_province::int END'::text || 'distance ASC NULLS LAST'::text;
  END IF;
  FOR rule IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'sort') = 'array' THEN p->'sort' ELSE '[{"key": "relevance", "direction": "desc"}]'::jsonb END)
  LOOP
    dir := CASE WHEN rule->>'direction' = 'asc' THEN 'ASC' ELSE 'DESC' END;
    CASE rule->>'key'
      WHEN 'cost' THEN ord := ord || ('price ' || dir || ' NULLS LAST');
      WHEN 'rating' THEN ord := ord || ('avg_rating ' || dir) || 'n DESC'::text;
      WHEN 'reviews' THEN ord := ord || ('n ' || dir);
      WHEN 'distance' THEN ord := ord || (CASE WHEN dir = 'ASC' THEN 'distance ASC NULLS LAST' ELSE 'distance DESC NULLS FIRST' END);
      WHEN 'newest' THEN ord := ord || ('created_at ' || dir);
      ELSE ord := ord || ('score ' || dir) || 'n DESC'::text;
    END CASE;
  END LOOP;
  ord := ord || 'id'::text;

  EXECUTE format($q$
    WITH s AS (
      SELECT resource_id, avg(overall_score)::double precision AS avg_rating, count(*)::int AS n
      FROM public.ratings
      GROUP BY resource_id
    ),
    m AS (
      SELECT r.id,
             (%1$s) + coalesce(s.avg_rating, 0) AS score,
             coalesce(s.avg_rating, 0) AS avg_rating,
             coalesce(s.n, 0) AS n,
             r.price,
             r.created_at,
             d.distance,
             r.geo_province IS NULL AS no_province,
             CASE
               WHEN d.distance IS NOT NULL THEN CASE WHEN d.distance <= $8 THEN 0 ELSE 2 END
               WHEN r.geo_province IS NULL THEN 1
               WHEN $9::text IS NOT NULL AND r.geo_province = $9::text THEN 1
               ELSE 2
             END AS near_group
      FROM public.resources r
      LEFT JOIN s ON s.resource_id = r.id
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN $1::double precision IS NULL OR $2::double precision IS NULL OR r.geo_lat IS NULL OR r.geo_lng IS NULL THEN NULL
          ELSE 6371 * 2 * asin(least(1, sqrt(
            power(sin(radians((r.geo_lat - $1::double precision) / 2)), 2)
            + cos(radians($1::double precision)) * cos(radians(r.geo_lat))
              * power(sin(radians((r.geo_lng - $2::double precision) / 2)), 2)
          )))
        END AS distance
      ) d
      WHERE %2$s
    ),
    k AS (
      SELECT m.*, row_number() OVER (ORDER BY %3$s) AS ord
      FROM m
      WHERE $10::double precision IS NULL OR m.distance IS NULL OR m.distance <= $10::double precision
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM k),
      'near_count', (SELECT count(*) FROM k WHERE k.near_group = 0),
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', k.id, 'distance', k.distance, 'avg', k.avg_rating, 'n', k.n) ORDER BY k.ord)
        FROM k WHERE k.ord > $11 AND k.ord <= $11 + $12
      ), '[]'::jsonb)
    )
  $q$, score, array_to_string(w, ' AND '), array_to_string(ord, ', '))
  INTO result
  USING lat, lng, categories, ages, sources, cond_ids, allowed, radius, prov, max_km, off, lim;

  RETURN result;
END
$fn$;

COMMENT ON FUNCTION public.search_resource_page(JSONB) IS
  'One page of ResourceHub search results: the filters, near-first order and counts of servicehub-mvp/lib/supabase/queries.ts, done in the database for tens of thousands of places. Runs with the caller''s rights (STEP 77).';

GRANT EXECUTE ON FUNCTION public.search_resource_page(JSONB) TO anon, authenticated;

-- 3. The category list ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resource_categories()
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT category FROM public.resources
  WHERE status = 'approved' AND category IS NOT NULL AND category <> ''
  ORDER BY 1
$$;

COMMENT ON FUNCTION public.resource_categories() IS
  'Every category among approved places, for ResourceHub''s filter list (STEP 77).';

GRANT EXECUTE ON FUNCTION public.resource_categories() TO anon, authenticated;

-- 6. The team columns -------------------------------------------------------
ALTER TABLE public.saved_resources
  ADD COLUMN IF NOT EXISTS calls_scheduled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contract_sent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS added_to_team_at TIMESTAMPTZ;

COMMENT ON COLUMN public.saved_resources.calls_scheduled IS
  'A first meeting is booked, or to be booked: set by "Add to my team" or by hand in Build a Team (STEP 77).';
COMMENT ON COLUMN public.saved_resources.added_to_team_at IS
  'When they were signed on (status current) (STEP 77).';

-- =====================================================================
-- STEP 78 — backend/database/migrations/2026_service_directory_tags.sql
-- =====================================================================
-- =====================================================================
-- The service directory's tags and fields (STEP 78)
--
-- The team's planning note (October 2026), "Goal 1: Service Directory":
-- education levels from daycare to a PhD, free or paid on every service with
-- its cost in its own currency, "requires a diagnosis", "provides medical
-- diagnosis", funding resources, new to the country or city, the age of a
-- service, community groups (local, in person, online), charities, advocacy,
-- respite care, recreation, career levels, adulting, parenting; "already
-- read" for articles; "self-diagnosed" as a connection to a norm; and Spot
-- Guides, who review what the service-adding loop finds.
--
--   1. resources.tags: the tags, from one vocabulary
--      (servicehub-mvp/lib/filters/tags.ts), with an index.
--   2. resources.cost_type ('free' or 'paid'), cost_source ('listed': the
--      place or its operator says so; 'usual': what that kind of place
--      usually is), and currency (the price's currency, CAD in Canada).
--      price stays the amount.
--   3. resources.delivery ('in_person', 'online' or 'both') and started_on
--      (when the service began, when known).
--   4. Every existing place gets free or paid and its currency from its
--      category (and from its price when it has one), places on the map are
--      in person, and tags that their kind and name make plain (a daycare,
--      a secondary school, an employment service, a support group, a park).
--      Nothing else is changed, and a place that already has them is left.
--   5. resource_reads: which articles each person has opened, for "Already
--      read". Each person sees and writes only their own.
--   6. 'self_diagnosed' as a connection to a norm, weighed as lived
--      experience, like the others who are not formally diagnosed.
--   7. spot_guides and is_spot_guide(): who may review the places the
--      service-adding loop finds (admins may too).
--   8. search_resource_page() understands tags, free or paid, online, and the
--      age of a service.
--
-- Run after STEP 77. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Tags --------------------------------------------------------------------
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS resources_tags_idx ON public.resources USING gin (tags);

COMMENT ON COLUMN public.resources.tags IS
  'What the service is or offers, from servicehub-mvp/lib/filters/tags.ts (edu_daycare, funding, requires_diagnosis, ...). Never what it is like for someone with a norm: that comes from ratings (STEP 78).';

-- 2 and 3. Cost, currency, delivery, start -----------------------------------
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS cost_type TEXT,
  ADD COLUMN IF NOT EXISTS cost_source TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT,
  ADD COLUMN IF NOT EXISTS delivery TEXT,
  ADD COLUMN IF NOT EXISTS started_on DATE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resources_cost_type_check') THEN
    ALTER TABLE public.resources ADD CONSTRAINT resources_cost_type_check CHECK (cost_type IS NULL OR cost_type IN ('free', 'paid'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resources_cost_source_check') THEN
    ALTER TABLE public.resources ADD CONSTRAINT resources_cost_source_check CHECK (cost_source IS NULL OR cost_source IN ('listed', 'usual'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resources_delivery_check') THEN
    ALTER TABLE public.resources ADD CONSTRAINT resources_delivery_check CHECK (delivery IS NULL OR delivery IN ('in_person', 'online', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resources_currency_check') THEN
    ALTER TABLE public.resources ADD CONSTRAINT resources_currency_check CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS resources_cost_type_idx ON public.resources (cost_type) WHERE status = 'approved';

COMMENT ON COLUMN public.resources.cost_type IS 'free or paid (STEP 78). With cost_source: listed (the place says so) or usual (what that kind of place usually is).';
COMMENT ON COLUMN public.resources.currency IS 'The currency of price, ISO 4217 (CAD in Canada) (STEP 78).';
COMMENT ON COLUMN public.resources.delivery IS 'in_person, online or both (STEP 78).';
COMMENT ON COLUMN public.resources.started_on IS 'When the service began, when known; the age of a service falls back to when it was added (STEP 78).';

-- 4. What every existing place already makes plain ---------------------------
-- A price says it outright.
UPDATE public.resources SET cost_type = 'paid', cost_source = 'listed'
 WHERE cost_type IS NULL AND price > 0;
UPDATE public.resources SET cost_type = 'free', cost_source = 'listed'
 WHERE cost_type IS NULL AND price = 0;

-- Otherwise, what the kind of place usually is.
UPDATE public.resources
   SET cost_type = CASE
         WHEN category = 'School' AND name ~* '(universit|\mcollege\M|polytechnic|montessori|academy|private|preparatory|\mprep\M)' THEN 'paid'
         WHEN category IN ('Park', 'Community Center', 'Support Group', 'Employment', 'Food Support', 'Shelter',
                           'Social Services', 'School', 'Doctor', 'Funding & Benefits', 'Newcomer Services',
                           'Education Support', 'Legal & Future Planning', 'organization', 'Organization') THEN 'free'
         ELSE 'paid'
       END,
       cost_source = 'usual'
 WHERE cost_type IS NULL;

-- Canadian places are priced in Canadian dollars.
UPDATE public.resources SET currency = 'CAD'
 WHERE currency IS NULL
   AND (geo_province IN ('AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT')
        OR coalesce(location->>'country', 'Canada') IN ('Canada', 'CA'));

-- A place on the map is visited in person.
UPDATE public.resources SET delivery = 'in_person'
 WHERE delivery IS NULL AND geo_lat IS NOT NULL AND source_type = 'openstreetmap';

-- Tags the kind and name make plain. Each only adds a tag the place lacks.
UPDATE public.resources SET tags = array_append(tags, 'edu_daycare')
 WHERE NOT ('edu_daycare' = ANY (tags))
   AND (category = 'Child Care' OR name ~* '(day ?care|child ?care|early learning|nursery school)');
UPDATE public.resources SET tags = array_append(tags, 'edu_kindergarten')
 WHERE NOT ('edu_kindergarten' = ANY (tags)) AND name ~* '(kindergarten|preschool|pre-school)';
UPDATE public.resources SET tags = array_append(tags, 'edu_elementary')
 WHERE NOT ('edu_elementary' = ANY (tags)) AND category = 'School'
   AND name ~* '(public school|elementary|junior school|primary school|\mp\.s\.)' AND name !~* 'senior public school';
UPDATE public.resources SET tags = array_append(tags, 'edu_middle')
 WHERE NOT ('edu_middle' = ANY (tags)) AND category = 'School' AND name ~* '(middle school|senior public school|intermediate school)';
UPDATE public.resources SET tags = array_append(tags, 'edu_secondary')
 WHERE NOT ('edu_secondary' = ANY (tags)) AND category = 'School'
   AND name ~* '(secondary school|high school|collegiate|composite school|\ms\.s\.)';
UPDATE public.resources SET tags = array_append(tags, 'edu_university')
 WHERE NOT ('edu_university' = ANY (tags)) AND category = 'School' AND name ~* '(university|université)';
UPDATE public.resources SET tags = array_append(tags, 'edu_college')
 WHERE NOT ('edu_college' = ANY (tags)) AND category = 'School'
   AND name ~* '(algonquin|cambrian|canadore|centennial|boréal|boreal|conestoga|confederation college|durham college|fanshawe|fleming college|george brown|georgian college|humber|la cité|lambton college|loyalist college|mohawk college|niagara college|northern college|st\.? clair college|st\.? lawrence college|sault college|seneca|sheridan)';
UPDATE public.resources SET tags = array_append(tags, 'job_opportunities')
 WHERE NOT ('job_opportunities' = ANY (tags)) AND category = 'Employment';
UPDATE public.resources SET tags = array_append(tags, 'community_group')
 WHERE NOT ('community_group' = ANY (tags)) AND category = 'Support Group';
UPDATE public.resources SET tags = array_append(tags, 'recreation')
 WHERE NOT ('recreation' = ANY (tags))
   AND category IN ('Park', 'Recreation', 'Swimming', 'Horseback Riding', 'Zoo & Aquarium', 'Amusement Park', 'Museum');

-- 5. Articles read -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resource_reads (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, resource_id)
);

ALTER TABLE public.resource_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS resource_reads_own_read ON public.resource_reads;
CREATE POLICY resource_reads_own_read ON public.resource_reads
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS resource_reads_own_write ON public.resource_reads;
CREATE POLICY resource_reads_own_write ON public.resource_reads
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS resource_reads_own_delete ON public.resource_reads;
CREATE POLICY resource_reads_own_delete ON public.resource_reads
  FOR DELETE TO authenticated USING (user_id = auth.uid());

GRANT SELECT, INSERT, DELETE ON public.resource_reads TO authenticated;

COMMENT ON TABLE public.resource_reads IS
  'Articles each person has opened, for "Already read" (STEP 78). Only the person sees and writes their own.';

-- 6. Self-diagnosed ----------------------------------------------------------
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.user_barriers'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%undiagnosed_identifying%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_barriers DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.user_barriers ADD CONSTRAINT user_barriers_connection_type_check
  CHECK (connection_type IS NULL OR connection_type IN (
    'diagnosed', 'self_diagnosed', 'undiagnosed_identifying', 'undiagnosed_unsure',
    'parent_guardian', 'sibling', 'caretaker',
    'educator', 'employer', 'coworker', 'therapist', 'researcher',
    'ally'
  ));

CREATE OR REPLACE FUNCTION public.connection_type_tier(p_type TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_type
    WHEN 'diagnosed'               THEN 'lived'
    WHEN 'self_diagnosed'          THEN 'lived'
    WHEN 'undiagnosed_identifying' THEN 'lived'
    WHEN 'undiagnosed_unsure'      THEN 'lived'
    WHEN 'parent_guardian'         THEN 'direct_support'
    WHEN 'sibling'                 THEN 'direct_support'
    WHEN 'caretaker'               THEN 'direct_support'
    WHEN 'educator'                THEN 'indirect_support'
    WHEN 'employer'                THEN 'indirect_support'
    WHEN 'coworker'                THEN 'indirect_support'
    WHEN 'therapist'               THEN 'indirect_support'
    WHEN 'researcher'              THEN 'indirect_support'
    WHEN 'ally'                    THEN 'ally'
    ELSE 'lived'
  END;
$$;

-- 7. Spot Guides -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spot_guides (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_by TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.spot_guides ENABLE ROW LEVEL SECURITY;

-- No policies: rows are added in the SQL editor, like admin_users (STEP 55).
COMMENT ON TABLE public.spot_guides IS
  'People who review the places the service-adding loop finds (STEP 78). Rows are added only in the SQL editor.';

CREATE OR REPLACE FUNCTION public.is_spot_guide()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.spot_guides WHERE user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
$$;

REVOKE ALL ON FUNCTION public.is_spot_guide() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_spot_guide() TO authenticated;

COMMENT ON FUNCTION public.is_spot_guide() IS
  'Whether the signed-in caller is a Spot Guide or an admin (STEP 78). Answers only for the caller.';

-- The batches waiting for a Spot Guide, with how many places are pending,
-- approved and hidden in each. Only Spot Guides and admins get rows.
CREATE OR REPLACE FUNCTION public.spot_guide_batches()
RETURNS TABLE (batch TEXT, pending BIGINT, approved BIGINT, hidden BIGINT, first_added TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT import_batch,
         count(*) FILTER (WHERE status = 'pending'),
         count(*) FILTER (WHERE status = 'approved'),
         count(*) FILTER (WHERE status = 'rejected'),
         min(created_at)
  FROM public.resources
  WHERE import_batch IS NOT NULL AND public.is_spot_guide()
  GROUP BY import_batch
  ORDER BY min(created_at) DESC
$$;

REVOKE ALL ON FUNCTION public.spot_guide_batches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.spot_guide_batches() TO authenticated;

COMMENT ON FUNCTION public.spot_guide_batches() IS
  'The import and loop batches with their pending, approved and hidden counts, for Spot Guides and admins only (STEP 78).';

-- 8. Search with tags, cost, delivery and age (replaces STEP 77's) -----------
-- p as in STEP 77, and:
--   tag_groups    [[tag, ...], ...]   every group, any of its tags
--   cost_type     'free' | 'paid'
--   delivery      'online' | 'in_person'   (each includes 'both')
--   started_after 'YYYY-MM-DD'        started, or was added, on or after
CREATE OR REPLACE FUNCTION public.search_resource_page(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  hay CONSTANT TEXT := 'lower(coalesce(r.name, '''') || '' '' || coalesce(r.description, '''') || '' '' || coalesce(r.category, ''''))';
  w TEXT[];
  g JSONB;
  t TEXT;
  ors TEXT[];
  all_terms TEXT[] := '{}';
  score TEXT := '0';
  ord TEXT[] := '{}';
  rule JSONB;
  dir TEXT;
  lat DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lat') = 'number' THEN (p->>'lat')::double precision END;
  lng DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lng') = 'number' THEN (p->>'lng')::double precision END;
  radius DOUBLE PRECISION := coalesce(CASE WHEN jsonb_typeof(p->'radius_km') = 'number' THEN (p->>'radius_km')::double precision END, 50);
  max_km DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'max_km') = 'number' THEN (p->>'max_km')::double precision END;
  prov TEXT := public.province_key(p->>'province');
  near_first BOOLEAN := coalesce((p->>'near_first')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL;
  lim INTEGER := least(greatest(coalesce((p->>'limit')::integer, 20), 1), 100);
  off INTEGER := least(greatest(coalesce((p->>'offset')::integer, 0), 0), 100000);
  categories TEXT[];
  ages TEXT[];
  sources TEXT[];
  cond_ids UUID[];
  allowed UUID[];
  min_price NUMERIC := CASE WHEN jsonb_typeof(p->'min_price') = 'number' THEN (p->>'min_price')::numeric END;
  max_price NUMERIC := CASE WHEN jsonb_typeof(p->'max_price') = 'number' THEN (p->>'max_price')::numeric END;
  result JSONB;

  -- A search term as the app cleans it (lib/search/words.ts): lower case,
  -- letters, digits, spaces, apostrophes, hyphens and underscores.
  clean TEXT;
BEGIN
  w := ARRAY[format('r.status = %L', CASE WHEN p->>'status' = 'pending' THEN 'pending' ELSE 'approved' END)];

  -- Text groups: each must match.
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'groups') = 'array' THEN p->'groups' ELSE '[]'::jsonb END)
  LOOP
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(g) = 'array' THEN g ELSE '[]'::jsonb END)
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
      all_terms := all_terms || clean;
    END LOOP;
    IF array_length(ors, 1) > 0 THEN
      w := w || ('(' || array_to_string(ors, ' OR ') || ')');
    END IF;
  END LOOP;

  FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'soft') = 'array' THEN p->'soft' ELSE '[]'::jsonb END)
  LOOP
    clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
    CONTINUE WHEN clean = '';
    all_terms := all_terms || clean;
  END LOOP;

  -- Relevance: each term in the name 10, in the description 5, as the app scores it.
  FOR t IN SELECT DISTINCT unnest(all_terms)
  LOOP
    score := score || format(' + (CASE WHEN lower(r.name) LIKE %1$L THEN 10 ELSE 0 END) + (CASE WHEN lower(coalesce(r.description, '''')) LIKE %1$L THEN 5 ELSE 0 END)', '%' || t || '%');
  END LOOP;

  IF jsonb_typeof(p->'categories') = 'array' AND jsonb_array_length(p->'categories') > 0 THEN
    SELECT array_agg(value) INTO categories FROM jsonb_array_elements_text(p->'categories');
    w := w || 'r.category ILIKE ANY ($3)'::text;
  END IF;
  IF jsonb_typeof(p->'age_ranges') = 'array' AND jsonb_array_length(p->'age_ranges') > 0 THEN
    SELECT array_agg(value) INTO ages FROM jsonb_array_elements_text(p->'age_ranges');
    w := w || 'r.age_ranges && $4'::text;
  END IF;
  IF coalesce((p->>'first_party')::boolean, false) THEN
    w := w || 'r.is_first_party'::text;
  END IF;
  IF jsonb_typeof(p->'source_types') = 'array' AND jsonb_array_length(p->'source_types') > 0 THEN
    SELECT array_agg(value) INTO sources FROM jsonb_array_elements_text(p->'source_types');
    w := w || 'r.source_type = ANY ($5)'::text;
  END IF;

  -- Price: a place with no price is shown unless a minimum above 0 is set.
  IF min_price IS NOT NULL AND min_price > 0 THEN
    w := w || format('r.price >= %s', min_price);
    IF max_price IS NOT NULL THEN w := w || format('r.price <= %s', max_price); END IF;
  ELSIF max_price IS NOT NULL THEN
    w := w || format('(r.price IS NULL OR r.price <= %s)', max_price);
  END IF;

  -- A life area: any of its keywords.
  IF jsonb_typeof(p->'life') = 'array' AND jsonb_array_length(p->'life') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'life')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- A condition: in the place's text, or among the norms it was rated for.
  IF jsonb_typeof(p->'cond_keys') = 'array' AND jsonb_array_length(p->'cond_keys') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'cond_keys')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF jsonb_typeof(p->'cond_ids') = 'array' AND jsonb_array_length(p->'cond_ids') > 0 THEN
      SELECT array_agg(value::uuid) INTO cond_ids FROM jsonb_array_elements_text(p->'cond_ids');
      ors := ors || 'r.id = ANY ($6)'::text;
    END IF;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- Narrowed by ratings. An empty list means nothing matches.
  IF jsonb_typeof(p->'allowed') = 'array' THEN
    SELECT coalesce(array_agg(value::uuid), '{}') INTO allowed FROM jsonb_array_elements_text(p->'allowed');
    w := w || 'r.id = ANY ($7)'::text;
  END IF;

  -- Tags (STEP 78): every group, any of its tags. The app adds the tags
  -- under a chosen one ("Kindergarten" finds junior and senior kindergarten).
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'tag_groups') = 'array' THEN p->'tag_groups' ELSE '[]'::jsonb END)
  LOOP
    IF jsonb_typeof(g) = 'array' AND jsonb_array_length(g) > 0 THEN
      w := w || format('r.tags && %L::text[]', (
        SELECT array_agg(value) FROM jsonb_array_elements_text(g) WHERE value ~ '^[a-z0-9_]{1,60}$'
      ));
    END IF;
  END LOOP;

  -- Free or paid, online or in person, and how long ago it started (STEP 78).
  IF p->>'cost_type' IN ('free', 'paid') THEN
    w := w || format('r.cost_type = %L', p->>'cost_type');
  END IF;
  IF p->>'delivery' = 'online' THEN
    w := w || 'r.delivery IN (''online'', ''both'')'::text;
  ELSIF p->>'delivery' = 'in_person' THEN
    w := w || 'r.delivery IN (''in_person'', ''both'')'::text;
  END IF;
  IF coalesce(p->>'started_after', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN
    w := w || format('coalesce(r.started_on, r.created_at::date) >= %L::date', p->>'started_after');
  END IF;

  -- Order: near first when asked, then each sort rule, then id.
  IF near_first THEN
    ord := ord || 'near_group'::text || 'CASE WHEN near_group = 1 THEN no_province::int END'::text || 'distance ASC NULLS LAST'::text;
  END IF;
  FOR rule IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'sort') = 'array' THEN p->'sort' ELSE '[{"key": "relevance", "direction": "desc"}]'::jsonb END)
  LOOP
    dir := CASE WHEN rule->>'direction' = 'asc' THEN 'ASC' ELSE 'DESC' END;
    CASE rule->>'key'
      WHEN 'cost' THEN ord := ord || ('price ' || dir || ' NULLS LAST');
      WHEN 'rating' THEN ord := ord || ('avg_rating ' || dir) || 'n DESC'::text;
      WHEN 'reviews' THEN ord := ord || ('n ' || dir);
      WHEN 'distance' THEN ord := ord || (CASE WHEN dir = 'ASC' THEN 'distance ASC NULLS LAST' ELSE 'distance DESC NULLS FIRST' END);
      WHEN 'newest' THEN ord := ord || ('created_at ' || dir);
      ELSE ord := ord || ('score ' || dir) || 'n DESC'::text;
    END CASE;
  END LOOP;
  ord := ord || 'id'::text;

  EXECUTE format($q$
    WITH s AS (
      SELECT resource_id, avg(overall_score)::double precision AS avg_rating, count(*)::int AS n
      FROM public.ratings
      GROUP BY resource_id
    ),
    m AS (
      SELECT r.id,
             (%1$s) + coalesce(s.avg_rating, 0) AS score,
             coalesce(s.avg_rating, 0) AS avg_rating,
             coalesce(s.n, 0) AS n,
             r.price,
             r.created_at,
             d.distance,
             r.geo_province IS NULL AS no_province,
             CASE
               WHEN d.distance IS NOT NULL THEN CASE WHEN d.distance <= $8 THEN 0 ELSE 2 END
               WHEN r.geo_province IS NULL THEN 1
               WHEN $9::text IS NOT NULL AND r.geo_province = $9::text THEN 1
               ELSE 2
             END AS near_group
      FROM public.resources r
      LEFT JOIN s ON s.resource_id = r.id
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN $1::double precision IS NULL OR $2::double precision IS NULL OR r.geo_lat IS NULL OR r.geo_lng IS NULL THEN NULL
          ELSE 6371 * 2 * asin(least(1, sqrt(
            power(sin(radians((r.geo_lat - $1::double precision) / 2)), 2)
            + cos(radians($1::double precision)) * cos(radians(r.geo_lat))
              * power(sin(radians((r.geo_lng - $2::double precision) / 2)), 2)
          )))
        END AS distance
      ) d
      WHERE %2$s
    ),
    k AS (
      SELECT m.*, row_number() OVER (ORDER BY %3$s) AS ord
      FROM m
      WHERE $10::double precision IS NULL OR m.distance IS NULL OR m.distance <= $10::double precision
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM k),
      'near_count', (SELECT count(*) FROM k WHERE k.near_group = 0),
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', k.id, 'distance', k.distance, 'avg', k.avg_rating, 'n', k.n) ORDER BY k.ord)
        FROM k WHERE k.ord > $11 AND k.ord <= $11 + $12
      ), '[]'::jsonb)
    )
  $q$, score, array_to_string(w, ' AND '), array_to_string(ord, ', '))
  INTO result
  USING lat, lng, categories, ages, sources, cond_ids, allowed, radius, prov, max_km, off, lim;

  RETURN result;
END
$fn$;

COMMENT ON FUNCTION public.search_resource_page(JSONB) IS
  'One page of ResourceHub search results: the filters, near-first order and counts of servicehub-mvp/lib/supabase/queries.ts, done in the database. Runs with the caller''s rights (STEP 77; tags, cost, delivery and age, STEP 78).';

GRANT EXECUTE ON FUNCTION public.search_resource_page(JSONB) TO anon, authenticated;

-- =====================================================================
-- STEP 79 — backend/database/migrations/2026_terms_ratings_community_choice.sql
-- =====================================================================
-- =====================================================================
-- Terms, meetings, trusted ratings and Community's Choice (STEP 79)
--
-- The team's planning note (October 2026), Goal 2 ("Contracting System")
-- and Goal 5 ("Recommendation Nomination System"):
--
--   1. terms_acceptances: who accepted which version of the Terms and
--      Conditions, and when (at sign-up, or from the notice to people who
--      joined before there were terms).
--   2. saved_resources.meeting: a team member's first meeting (video call,
--      phone or in person; when; the link or the place), kept with the
--      person's own team, which only they can read. The calendar keeps the
--      time only: connections can read a calendar.
--   3. Rating only from experience. A person may rate a service when it is
--      in their team (a meeting arranged, signed on, or completed), when they
--      recommended it (resource_recommendations; whoever submitted it
--      recommended it), or when they used it before joining and sent proof
--      (prior_use_claims, approved by an admin). Ratings already given stay,
--      and can still be edited.
--   4. resource_comments: anyone signed in may comment on a service at any
--      time.
--   5. The rating sweep: service_standing, service_email_optouts and
--      rating_sweep(). Under 4.0 a service is warned; at 3.5 or under it has
--      two months' probation; still there after two months, it is hidden
--      (status 'hidden', nothing deleted), and it comes back as soon as its
--      ratings rise above 3.5. Only services with at least five ratings are
--      judged.
--   6. Community's Choice: nominations through the month, a ballot of the
--      most nominated in the newsletter's last week, one vote per person per
--      kind (service, product, article), winners tagged community_choice.
--      products.tags, for the badge on shop items.
--   7. The free_first_visit tag on the one listing whose page offers a free
--      first meeting.
--
-- Run after STEP 78. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Terms and Conditions ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.terms_acceptances (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version TEXT NOT NULL CHECK (version ~ '^\d{4}-\d{2}-\d{2}$'),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  via TEXT NOT NULL DEFAULT 'notice' CHECK (via IN ('signup', 'notice')),
  PRIMARY KEY (user_id, version)
);

ALTER TABLE public.terms_acceptances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS terms_acceptances_own_read ON public.terms_acceptances;
CREATE POLICY terms_acceptances_own_read ON public.terms_acceptances
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS terms_acceptances_own_notice ON public.terms_acceptances;
CREATE POLICY terms_acceptances_own_notice ON public.terms_acceptances
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND via = 'notice');

GRANT SELECT, INSERT ON public.terms_acceptances TO authenticated;

-- The time is the server's, whoever writes the row.
CREATE OR REPLACE FUNCTION public.terms_acceptances_stamp()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.accepted_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS terms_acceptances_stamp ON public.terms_acceptances;
CREATE TRIGGER terms_acceptances_stamp BEFORE INSERT ON public.terms_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.terms_acceptances_stamp();

COMMENT ON TABLE public.terms_acceptances IS
  'Who accepted which Terms and Conditions (frontend/app/terms), when, and how: at sign-up (written by the server) or from the notice (STEP 79). Never updated or deleted, except with the account.';

-- 2. A team member's first meeting -------------------------------------------
ALTER TABLE public.saved_resources ADD COLUMN IF NOT EXISTS meeting JSONB;

COMMENT ON COLUMN public.saved_resources.meeting IS
  'The first meeting with a team member: {type: video|phone|in_person, date, time, at (ISO), link, place, free_first_visit}. Only the person reads it; the calendar task has the time only (STEP 79).';

-- 3. Rating only from experience ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.resource_recommendations (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, resource_id)
);

ALTER TABLE public.resource_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS resource_recommendations_own_read ON public.resource_recommendations;
CREATE POLICY resource_recommendations_own_read ON public.resource_recommendations
  FOR SELECT TO authenticated USING (user_id = auth.uid());
-- Written by ResourceHub's Recommend form (the service role), not directly:
-- recommending is what lets someone rate, so it takes the form.
GRANT SELECT ON public.resource_recommendations TO authenticated;

COMMENT ON TABLE public.resource_recommendations IS
  'Who recommended a service through "Recommend" (one already listed, too), so they may rate it (STEP 79). Whoever submitted a service recommended it.';

-- Whoever submitted a service recommended it.
INSERT INTO public.resource_recommendations (user_id, resource_id, created_at)
SELECT r.submitted_by, r.id, coalesce(r.created_at, now())
FROM public.resources r
WHERE r.submitted_by IS NOT NULL
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.submitted_by)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.prior_use_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (user_id, resource_id)
);

CREATE INDEX IF NOT EXISTS prior_use_claims_pending_idx ON public.prior_use_claims (created_at) WHERE status = 'pending';

ALTER TABLE public.prior_use_claims ENABLE ROW LEVEL SECURITY;

-- People read their own; claim_prior_use() writes them; admins review them
-- with the service role (ResourceHub's admin page).
DROP POLICY IF EXISTS prior_use_claims_own_read ON public.prior_use_claims;
CREATE POLICY prior_use_claims_own_read ON public.prior_use_claims
  FOR SELECT TO authenticated USING (user_id = auth.uid());

GRANT SELECT ON public.prior_use_claims TO authenticated;

COMMENT ON TABLE public.prior_use_claims IS
  'People who used a service before joining, waiting for or given leave to rate it once an admin has seen their proof (emailed to heydevs@autinerary.ca with the code) (STEP 79).';

-- Whether the caller may rate this service.
CREATE OR REPLACE FUNCTION public.can_rate(p_resource UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.saved_resources s
            WHERE s.user_id = auth.uid() AND s.resource_id = p_resource
              AND (s.status IN ('current', 'past') OR coalesce(s.calls_scheduled, false)))
    OR EXISTS (SELECT 1 FROM public.resources r WHERE r.id = p_resource AND r.submitted_by = auth.uid())
    OR EXISTS (SELECT 1 FROM public.resource_recommendations rr WHERE rr.user_id = auth.uid() AND rr.resource_id = p_resource)
    OR EXISTS (SELECT 1 FROM public.prior_use_claims c WHERE c.user_id = auth.uid() AND c.resource_id = p_resource AND c.status = 'approved')
    OR EXISTS (SELECT 1 FROM public.ratings ra WHERE ra.user_id = auth.uid() AND ra.resource_id = p_resource)
  )
$$;

REVOKE ALL ON FUNCTION public.can_rate(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_rate(UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.can_rate(UUID) IS
  'Whether the signed-in caller may rate this service: in their team (meeting arranged, signed on or completed), recommended by them, used before joining (approved proof), or already rated by them (STEP 79).';

-- Each way, for the rating button and its explanation.
CREATE OR REPLACE FUNCTION public.rating_access(p_resource UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'signed_in', auth.uid() IS NOT NULL,
    'team', EXISTS (SELECT 1 FROM public.saved_resources s
                    WHERE s.user_id = auth.uid() AND s.resource_id = p_resource
                      AND (s.status IN ('current', 'past') OR coalesce(s.calls_scheduled, false))),
    'wishlist', EXISTS (SELECT 1 FROM public.saved_resources s
                        WHERE s.user_id = auth.uid() AND s.resource_id = p_resource
                          AND s.status = 'wishlist' AND NOT coalesce(s.calls_scheduled, false)),
    'recommended', EXISTS (SELECT 1 FROM public.resources r WHERE r.id = p_resource AND r.submitted_by = auth.uid())
                   OR EXISTS (SELECT 1 FROM public.resource_recommendations rr WHERE rr.user_id = auth.uid() AND rr.resource_id = p_resource),
    'used_before', EXISTS (SELECT 1 FROM public.prior_use_claims c WHERE c.user_id = auth.uid() AND c.resource_id = p_resource AND c.status = 'approved'),
    'rated', EXISTS (SELECT 1 FROM public.ratings ra WHERE ra.user_id = auth.uid() AND ra.resource_id = p_resource),
    'claim', (SELECT jsonb_build_object('code', c.code, 'status', c.status, 'created_at', c.created_at)
              FROM public.prior_use_claims c WHERE c.user_id = auth.uid() AND c.resource_id = p_resource),
    'can_rate', public.can_rate(p_resource)
  )
$$;

REVOKE ALL ON FUNCTION public.rating_access(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rating_access(UUID) TO authenticated, service_role;

-- "I used it before joining": a claim with a code to put in the email with
-- the proof. Only for a service that is not in the person's wishlist or team
-- and that they did not recommend.
CREATE OR REPLACE FUNCTION public.claim_prior_use(p_resource UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me UUID := auth.uid();
  claim RECORD;
BEGIN
  IF me IS NULL THEN
    RETURN jsonb_build_object('error', 'signed_out');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resources r WHERE r.id = p_resource AND r.status IN ('approved', 'hidden')) THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;
  IF EXISTS (SELECT 1 FROM public.saved_resources s WHERE s.user_id = me AND s.resource_id = p_resource)
     OR EXISTS (SELECT 1 FROM public.resources r WHERE r.id = p_resource AND r.submitted_by = me)
     OR EXISTS (SELECT 1 FROM public.resource_recommendations rr WHERE rr.user_id = me AND rr.resource_id = p_resource) THEN
    RETURN jsonb_build_object('error', 'not_needed');
  END IF;
  INSERT INTO public.prior_use_claims (user_id, resource_id, note)
  VALUES (me, p_resource, nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  ON CONFLICT (user_id, resource_id) DO NOTHING;
  SELECT c.code, c.status, c.created_at INTO claim
  FROM public.prior_use_claims c WHERE c.user_id = me AND c.resource_id = p_resource;
  RETURN jsonb_build_object('code', claim.code, 'status', claim.status, 'created_at', claim.created_at);
END $$;

REVOKE ALL ON FUNCTION public.claim_prior_use(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_prior_use(UUID, TEXT) TO authenticated;

-- Ratings: a new one only from someone who may rate; one's own may be
-- edited, but stays one's own. Every other INSERT policy goes, or it would
-- let anyone in (policies add up).
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT polname FROM pg_policy WHERE polrelid = 'public.ratings'::regclass AND polcmd = 'a'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.ratings', p.polname);
  END LOOP;
END $$;

CREATE POLICY ratings_insert_from_experience ON public.ratings
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.can_rate(resource_id));

-- A FOR ALL policy would let people insert too: say so.
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT polname FROM pg_policy WHERE polrelid = 'public.ratings'::regclass AND polcmd = '*'
  LOOP
    RAISE NOTICE 'ratings has a FOR ALL policy, %, which also lets anyone insert a rating: check it.', p.polname;
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Users can update own ratings" ON public.ratings;
CREATE POLICY "Users can update own ratings" ON public.ratings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. Comments, at any time ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resource_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS resource_comments_resource_idx
  ON public.resource_comments (resource_id, created_at DESC) WHERE status = 'visible';

ALTER TABLE public.resource_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS resource_comments_read ON public.resource_comments;
CREATE POLICY resource_comments_read ON public.resource_comments
  FOR SELECT USING (status = 'visible' OR user_id = auth.uid());
DROP POLICY IF EXISTS resource_comments_write ON public.resource_comments;
CREATE POLICY resource_comments_write ON public.resource_comments
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() AND status = 'visible'
    AND EXISTS (SELECT 1 FROM public.resources r WHERE r.id = resource_id AND r.status = 'approved')
  );
DROP POLICY IF EXISTS resource_comments_own_delete ON public.resource_comments;
CREATE POLICY resource_comments_own_delete ON public.resource_comments
  FOR DELETE TO authenticated USING (user_id = auth.uid());

GRANT SELECT ON public.resource_comments TO anon, authenticated;
GRANT INSERT, DELETE ON public.resource_comments TO authenticated;

COMMENT ON TABLE public.resource_comments IS
  'Comments on a service, which anyone signed in may leave at any time; ratings need experience (STEP 79). Moderators hide one with status hidden.';

-- 5. The rating sweep --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_standing (
  resource_id UUID PRIMARY KEY REFERENCES public.resources(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('good', 'warned', 'probation', 'hidden')),
  average NUMERIC(4, 2),
  ratings INTEGER NOT NULL DEFAULT 0,
  warned_at TIMESTAMPTZ,
  probation_since TIMESTAMPTZ,
  hidden_at TIMESTAMPTZ,
  restored_at TIMESTAMPTZ,
  needed_to_return INTEGER NOT NULL DEFAULT 0,
  swept_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.service_standing ENABLE ROW LEVEL SECURITY;
-- No policies: the sweep (service role) and the SQL editor only.

COMMENT ON TABLE public.service_standing IS
  'Each rated service''s standing after the monthly rating sweep: good, warned (under 4.0), probation (3.5 or under, two months to improve) or hidden (still 3.5 or under after it; resources.status hidden, nothing deleted) (STEP 79).';

CREATE TABLE IF NOT EXISTS public.service_email_optouts (
  email_key TEXT PRIMARY KEY CHECK (email_key = lower(email_key)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT
);

ALTER TABLE public.service_email_optouts ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.service_email_optouts IS
  'Services'' addresses that asked not to get the rating sweep''s emails (STEP 79). Added in the SQL editor when one replies "stop".';

-- The sweep. With p_apply false (the default) it changes nothing and says
-- what it would do. Returns every service that is not in good standing, and
-- every one whose standing changes.
CREATE OR REPLACE FUNCTION public.rating_sweep(
  p_apply BOOLEAN DEFAULT false,
  p_now TIMESTAMPTZ DEFAULT now(),
  p_min_ratings INTEGER DEFAULT 5,
  p_warn_below NUMERIC DEFAULT 4.0,
  p_probation_at NUMERIC DEFAULT 3.5,
  p_probation_months INTEGER DEFAULT 2
)
RETURNS TABLE (
  resource_id UUID,
  name TEXT,
  category TEXT,
  email TEXT,
  email_ok BOOLEAN,
  from_state TEXT,
  to_state TEXT,
  average NUMERIC,
  ratings INTEGER,
  needed_to_return INTEGER,
  needed_for_good INTEGER,
  probation_ends DATE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
#variable_conflict use_column
DECLARE
  r RECORD;
  prev TEXT;
  nxt TEXT;
  avg_now NUMERIC;
  since TIMESTAMPTZ;
  back INTEGER;
  good INTEGER;
BEGIN
  FOR r IN
    SELECT res.id, res.name, res.category, res.status,
           nullif(btrim(res.contact_info->>'email'), '') AS mail,
           count(ra.id)::int AS n,
           coalesce(sum(ra.overall_score), 0)::int AS s,
           st.state AS prev_state, st.probation_since AS prev_since
    FROM public.resources res
    JOIN public.ratings ra ON ra.resource_id = res.id
    LEFT JOIN public.service_standing st ON st.resource_id = res.id
    WHERE res.status IN ('approved', 'hidden')
    GROUP BY res.id, st.state, st.probation_since
  LOOP
    prev := coalesce(r.prev_state, 'good');
    avg_now := round(r.s::numeric / r.n, 2);
    since := r.prev_since;

    IF r.n < p_min_ratings THEN
      nxt := CASE WHEN prev = 'hidden' THEN 'hidden' ELSE 'good' END;
    ELSIF r.s::numeric / r.n >= p_warn_below THEN
      nxt := 'good';
    ELSIF r.s::numeric / r.n > p_probation_at THEN
      nxt := 'warned';
    ELSIF prev = 'hidden' THEN
      nxt := 'hidden';
    ELSIF prev = 'probation' AND since IS NOT NULL
          AND p_now >= since + make_interval(months => p_probation_months) THEN
      nxt := 'hidden';
    ELSE
      nxt := 'probation';
    END IF;

    -- How many more ratings of 5 would bring it back above 3.5, and up to 4.0.
    back := CASE WHEN r.s::numeric / r.n <= p_probation_at
                 THEN floor((p_probation_at * r.n - r.s) / (5 - p_probation_at))::int + 1 ELSE 0 END;
    good := CASE WHEN r.s::numeric / r.n < p_warn_below
                 THEN ceil((p_warn_below * r.n - r.s) / (5 - p_warn_below))::int ELSE 0 END;

    IF nxt = 'probation' AND (prev <> 'probation' OR since IS NULL) THEN since := p_now; END IF;
    IF nxt <> 'probation' AND nxt <> 'hidden' THEN since := NULL; END IF;

    IF p_apply THEN
      INSERT INTO public.service_standing AS st
        (resource_id, state, average, ratings, warned_at, probation_since, hidden_at, restored_at, needed_to_return, swept_at)
      VALUES (r.id, nxt, avg_now, r.n,
              CASE WHEN nxt = 'warned' THEN p_now END,
              since,
              CASE WHEN nxt = 'hidden' THEN p_now END,
              NULL, back, p_now)
      ON CONFLICT (resource_id) DO UPDATE SET
        state = EXCLUDED.state,
        average = EXCLUDED.average,
        ratings = EXCLUDED.ratings,
        warned_at = CASE WHEN EXCLUDED.state = 'warned' AND st.state <> 'warned' THEN p_now ELSE st.warned_at END,
        probation_since = EXCLUDED.probation_since,
        hidden_at = CASE WHEN EXCLUDED.state = 'hidden' AND st.state <> 'hidden' THEN p_now ELSE st.hidden_at END,
        restored_at = CASE WHEN st.state = 'hidden' AND EXCLUDED.state <> 'hidden' THEN p_now ELSE st.restored_at END,
        needed_to_return = EXCLUDED.needed_to_return,
        swept_at = p_now;

      IF nxt = 'hidden' AND prev <> 'hidden' THEN
        UPDATE public.resources SET status = 'hidden' WHERE id = r.id AND status = 'approved';
      ELSIF prev = 'hidden' AND nxt <> 'hidden' THEN
        UPDATE public.resources SET status = 'approved' WHERE id = r.id AND status = 'hidden';
      END IF;
    END IF;

    IF nxt <> 'good' OR prev <> nxt THEN
      resource_id := r.id;
      name := r.name;
      category := r.category;
      email := r.mail;
      email_ok := r.mail IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM public.service_email_optouts o WHERE o.email_key = lower(r.mail));
      from_state := prev;
      to_state := nxt;
      average := avg_now;
      ratings := r.n;
      needed_to_return := back;
      needed_for_good := good;
      probation_ends := CASE WHEN nxt = 'probation' THEN (since + make_interval(months => p_probation_months))::date END;
      RETURN NEXT;
    END IF;
  END LOOP;
END
$fn$;

REVOKE ALL ON FUNCTION public.rating_sweep(BOOLEAN, TIMESTAMPTZ, INTEGER, NUMERIC, NUMERIC, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rating_sweep(BOOLEAN, TIMESTAMPTZ, INTEGER, NUMERIC, NUMERIC, INTEGER) TO service_role;

COMMENT ON FUNCTION public.rating_sweep(BOOLEAN, TIMESTAMPTZ, INTEGER, NUMERIC, NUMERIC, INTEGER) IS
  'The monthly rating sweep (frontend/app/api/cron/rating-sweep): with p_apply false it only reports. Under 4.0 warned; 3.5 or under, probation; still so two months on, hidden; back above 3.5, restored. Needs five ratings to judge (STEP 79).';

-- 6. Community's Choice ------------------------------------------------------
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.products.tags IS
  'Tags on a shop item; community_choice for a month''s winner (STEP 79).';

-- The month a moment falls in, in Toronto: 'YYYY-MM'.
CREATE OR REPLACE FUNCTION public.choice_month(p_at TIMESTAMPTZ DEFAULT now())
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT to_char(p_at AT TIME ZONE 'America/Toronto', 'YYYY-MM')
$$;

GRANT EXECUTE ON FUNCTION public.choice_month(TIMESTAMPTZ) TO anon, authenticated, service_role;

-- Which kind of item this is: a service, an article (commentary, news and
-- posts) or a shop product; NULL when it cannot be nominated (not live).
CREATE OR REPLACE FUNCTION public.choice_kind_of(p_item UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT CASE WHEN lower(coalesce(r.category, '')) = 'commentary'
                   OR r.source_type IN ('news', 'reddit', 'twitter', 'facebook', 'youtube', 'tiktok', 'instagram')
                 THEN 'article' ELSE 'service' END
     FROM public.resources r WHERE r.id = p_item AND r.status = 'approved'),
    (SELECT 'product' FROM public.products pr WHERE pr.id = p_item AND pr.status = 'active')
  )
$$;

GRANT EXECUTE ON FUNCTION public.choice_kind_of(UUID) TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.choice_nominations (
  month TEXT NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  kind TEXT NOT NULL CHECK (kind IN ('service', 'product', 'article')),
  item_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind, item_id, user_id)
);

CREATE INDEX IF NOT EXISTS choice_nominations_count_idx ON public.choice_nominations (month, kind, item_id);

ALTER TABLE public.choice_nominations ENABLE ROW LEVEL SECURITY;

-- People see and take back their own; choice_nominate() adds them.
DROP POLICY IF EXISTS choice_nominations_own_read ON public.choice_nominations;
CREATE POLICY choice_nominations_own_read ON public.choice_nominations
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS choice_nominations_own_delete ON public.choice_nominations;
CREATE POLICY choice_nominations_own_delete ON public.choice_nominations
  FOR DELETE TO authenticated USING (user_id = auth.uid() AND month = public.choice_month());

GRANT SELECT, DELETE ON public.choice_nominations TO authenticated;

COMMENT ON TABLE public.choice_nominations IS
  'Community''s Choice nominations, by month (Toronto time), kind and item: anyone signed in may nominate, up to ten of each kind a month (STEP 79).';

-- Nominate this month (or take a nomination back).
CREATE OR REPLACE FUNCTION public.choice_nominate(p_item UUID, p_on BOOLEAN DEFAULT true)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me UUID := auth.uid();
  m TEXT := public.choice_month();
  k TEXT := public.choice_kind_of(p_item);
  mine INTEGER;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('error', 'signed_out'); END IF;
  IF k IS NULL THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF NOT p_on THEN
    DELETE FROM public.choice_nominations WHERE month = m AND kind = k AND item_id = p_item AND user_id = me;
    RETURN jsonb_build_object('nominated', false, 'month', m, 'kind', k);
  END IF;
  SELECT count(*) INTO mine FROM public.choice_nominations WHERE month = m AND kind = k AND user_id = me;
  IF mine >= 10 AND NOT EXISTS (SELECT 1 FROM public.choice_nominations WHERE month = m AND kind = k AND item_id = p_item AND user_id = me) THEN
    RETURN jsonb_build_object('error', 'too_many', 'month', m, 'kind', k);
  END IF;
  INSERT INTO public.choice_nominations (month, kind, item_id, user_id) VALUES (m, k, p_item, me)
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('nominated', true, 'month', m, 'kind', k);
END $$;

REVOKE ALL ON FUNCTION public.choice_nominate(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.choice_nominate(UUID, BOOLEAN) TO authenticated;

CREATE TABLE IF NOT EXISTS public.choice_ballots (
  month TEXT NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  kind TEXT NOT NULL CHECK (kind IN ('service', 'product', 'article')),
  item_id UUID NOT NULL,
  rank INTEGER NOT NULL,
  nominations INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind, item_id)
);

ALTER TABLE public.choice_ballots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS choice_ballots_read ON public.choice_ballots;
CREATE POLICY choice_ballots_read ON public.choice_ballots FOR SELECT USING (true);

GRANT SELECT ON public.choice_ballots TO anon, authenticated;

COMMENT ON TABLE public.choice_ballots IS
  'Each month''s Community''s Choice ballot: the most nominated of each kind, made once, when the last newsletter of the month goes out (STEP 79).';

-- The month's ballot: the most nominated of each kind, ties to the first
-- nominated. Made once; later calls leave it as it is.
CREATE OR REPLACE FUNCTION public.choice_build_ballot(
  p_month TEXT,
  p_services INTEGER DEFAULT 5,
  p_products INTEGER DEFAULT 3,
  p_articles INTEGER DEFAULT 3
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  made INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.choice_ballots WHERE month = p_month) THEN
    SELECT count(*) INTO made FROM public.choice_ballots WHERE month = p_month;
    RETURN made;
  END IF;
  INSERT INTO public.choice_ballots (month, kind, item_id, rank, nominations)
  SELECT p_month, kind, item_id, rank, n
  FROM (
    SELECT c.kind, c.item_id, count(*)::int AS n,
           row_number() OVER (PARTITION BY c.kind ORDER BY count(*) DESC, min(c.created_at), c.item_id) AS rank
    FROM public.choice_nominations c
    WHERE c.month = p_month AND public.choice_kind_of(c.item_id) = c.kind
    GROUP BY c.kind, c.item_id
  ) ranked
  WHERE rank <= CASE kind WHEN 'service' THEN p_services WHEN 'product' THEN p_products ELSE p_articles END;
  GET DIAGNOSTICS made = ROW_COUNT;
  RETURN made;
END $$;

REVOKE ALL ON FUNCTION public.choice_build_ballot(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.choice_build_ballot(TEXT, INTEGER, INTEGER, INTEGER) TO service_role;

CREATE TABLE IF NOT EXISTS public.choice_votes (
  month TEXT NOT NULL,
  kind TEXT NOT NULL,
  voter TEXT NOT NULL CHECK (voter ~ '^(u|s):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  item_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind, voter),
  FOREIGN KEY (month, kind, item_id) REFERENCES public.choice_ballots (month, kind, item_id) ON DELETE CASCADE
);

ALTER TABLE public.choice_votes ENABLE ROW LEVEL SECURITY;
-- No policies: votes go through the app's vote page, which checks the
-- person's sign-in or their newsletter link (u: an account, s: a subscriber).

COMMENT ON TABLE public.choice_votes IS
  'Community''s Choice votes: one per person per kind per month, for an item on that month''s ballot (STEP 79).';

CREATE TABLE IF NOT EXISTS public.choice_winners (
  month TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('service', 'product', 'article')),
  item_id UUID NOT NULL,
  votes INTEGER NOT NULL,
  nominations INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month, kind)
);

ALTER TABLE public.choice_winners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS choice_winners_read ON public.choice_winners;
CREATE POLICY choice_winners_read ON public.choice_winners FOR SELECT USING (true);

GRANT SELECT ON public.choice_winners TO anon, authenticated;

COMMENT ON TABLE public.choice_winners IS
  'Each month''s Community''s Choice winners, one per kind (STEP 79). Winners carry the community_choice tag.';

-- The month's winners: the most votes (at least one), ties to the most
-- nominated, then the ballot's order. With p_apply, saved and tagged.
CREATE OR REPLACE FUNCTION public.choice_tally(p_month TEXT, p_apply BOOLEAN DEFAULT false)
RETURNS TABLE (kind TEXT, item_id UUID, name TEXT, votes INTEGER, nominations INTEGER, saved BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
#variable_conflict use_column
DECLARE
  w RECORD;
BEGIN
  FOR w IN
    SELECT DISTINCT ON (b.kind) b.kind AS k, b.item_id AS item, b.nominations AS noms,
           count(v.voter)::int AS n
    FROM public.choice_ballots b
    LEFT JOIN public.choice_votes v ON v.month = b.month AND v.kind = b.kind AND v.item_id = b.item_id
    WHERE b.month = p_month
    GROUP BY b.kind, b.item_id, b.nominations, b.rank
    HAVING count(v.voter) > 0
    ORDER BY b.kind, count(v.voter) DESC, b.nominations DESC, b.rank
  LOOP
    kind := w.k;
    item_id := w.item;
    name := coalesce((SELECT r.name FROM public.resources r WHERE r.id = w.item),
                     (SELECT pr.name FROM public.products pr WHERE pr.id = w.item));
    votes := w.n;
    nominations := w.noms;
    saved := EXISTS (SELECT 1 FROM public.choice_winners cw WHERE cw.month = p_month AND cw.kind = w.k);
    IF p_apply AND NOT saved THEN
      INSERT INTO public.choice_winners (month, kind, item_id, votes, nominations)
      VALUES (p_month, w.k, w.item, w.n, w.noms);
      IF w.k = 'product' THEN
        UPDATE public.products SET tags = array_append(tags, 'community_choice')
        WHERE id = w.item AND NOT ('community_choice' = ANY (tags));
      ELSE
        UPDATE public.resources SET tags = array_append(tags, 'community_choice')
        WHERE id = w.item AND NOT ('community_choice' = ANY (tags));
      END IF;
      saved := true;
    END IF;
    RETURN NEXT;
  END LOOP;
END
$fn$;

REVOKE ALL ON FUNCTION public.choice_tally(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.choice_tally(TEXT, BOOLEAN) TO service_role;

COMMENT ON FUNCTION public.choice_tally(TEXT, BOOLEAN) IS
  'A month''s Community''s Choice winners (frontend/app/api/cron/choice-tally); with p_apply, saved in choice_winners and tagged community_choice (STEP 79).';

-- 7. A free first visit ------------------------------------------------------
UPDATE public.resources SET tags = array_append(tags, 'free_first_visit')
 WHERE source_ref = 'operator:funding-inclusion-canada-barrier-free-benefits'
   AND NOT ('free_first_visit' = ANY (tags));

-- =====================================================================
-- STEP 80 — backend/database/migrations/2026_function_grants.sql
-- =====================================================================
-- =====================================================================
-- Who may run STEP 78's and 79's functions (STEP 80)
--
-- Supabase gives every new function in public to anon and authenticated
-- directly (its default privileges), so "REVOKE ALL ... FROM PUBLIC" in
-- STEPs 78 and 79 left them callable by anyone. For three of them that
-- matters: they write, bypassing row-level security, and take their date
-- and thresholds as arguments. Only the server (the service role, from the
-- monthly cron jobs) may run them now:
--
--   rating_sweep()          hides and restores services
--   choice_build_ballot()   makes a month's Community's Choice ballot
--   choice_tally()          saves and tags the winners
--
-- The others answer only for the signed-in caller, so they stay for signed-in
-- people and go for signed-out ones: can_rate(), rating_access(),
-- claim_prior_use(), choice_nominate(), is_spot_guide(),
-- spot_guide_batches(). choice_month() and choice_kind_of() stay public.
--
-- Run after STEP 79. Idempotent. Safe to re-run.
-- =====================================================================

REVOKE EXECUTE ON FUNCTION public.rating_sweep(BOOLEAN, TIMESTAMPTZ, INTEGER, NUMERIC, NUMERIC, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.choice_build_ballot(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.choice_tally(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rating_sweep(BOOLEAN, TIMESTAMPTZ, INTEGER, NUMERIC, NUMERIC, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.choice_build_ballot(TEXT, INTEGER, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.choice_tally(TEXT, BOOLEAN) TO service_role;

REVOKE EXECUTE ON FUNCTION public.can_rate(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.rating_access(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_prior_use(UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.choice_nominate(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_spot_guide() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.spot_guide_batches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_rate(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rating_access(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_prior_use(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.choice_nominate(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_spot_guide() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spot_guide_batches() TO authenticated;

-- Say what anon and authenticated can still run among them, to check.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT p.proname, r.rolname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
    CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
    WHERE p.proname IN ('rating_sweep', 'choice_build_ballot', 'choice_tally')
      AND has_function_privilege(r.rolname, p.oid, 'EXECUTE')
  LOOP
    RAISE WARNING '% can still run %: check it.', f.rolname, f.proname;
  END LOOP;
END $$;

-- =====================================================================
-- STEP 81 — backend/database/migrations/2026_subscriptions_accounts_petition.sql
-- =====================================================================
-- =====================================================================
-- Subscriptions, free access, the petition, resource accounts (STEP 81)
--
-- The team's planning note (October 2026), Goals 9 and 11:
--
--   1. subscriptions: each person's paid plan (monthly or yearly), written
--      only by the server from Stripe's notices. access_trials: the free
--      first month, which starts the first time the paywall applies to
--      someone (so people from the beta get a full month too).
--   2. Free access (the "Khan Academy model"): access_grants (students, an
--      employer's or a government's people, and "explain your case" for
--      people who help advocate), access_codes that partners hand out, and
--      redeem_access_code(). has_access() says whether someone may use the
--      app when the paywall is on.
--   3. subscription_feedback: why someone didn't continue after the free
--      month, or cancelled. stripe_events (each Stripe notice handled once)
--      and billing_notices (the emails the consumer protection laws ask for,
--      each sent once).
--   4. petition_signatures (#FundAutinerary) and petition_counts().
--   5. Resource accounts (Goal 11): resource_accounts (service providers and
--      product vendors), listing_claims (a code sent to the listing's own
--      email, or a review by the team), listing_edits (every change, kept),
--      owns_listing() and listing_insights(); promotions (sponsored
--      placements, which show only once the team turns them on).
--   6. provider_survey_responses: what services would like in their
--      Resource Account (V1.5), and provider_emails (each email to a
--      service sent once).
--   7. spot_guide_applications: people asking to become Spot Guides.
--
-- Nothing here is visible or charged until the app's flags turn it on.
-- Writes that matter go through functions or the server; Supabase's default
-- privileges are revoked by name from every function that is not for
-- signed-out callers (STEP 80's lesson).
--
-- Run after STEP 80. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Subscriptions and the free month ----------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id TEXT UNIQUE,
  stripe_subscription_id TEXT UNIQUE,
  plan TEXT CHECK (plan IS NULL OR plan IN ('monthly', 'yearly')),
  status TEXT NOT NULL DEFAULT 'none'
    CHECK (status IN ('none', 'trialing', 'active', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused')),
  current_period_end TIMESTAMPTZ,
  trial_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_own_read ON public.subscriptions;
CREATE POLICY subscriptions_own_read ON public.subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.subscriptions FROM anon, authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;

COMMENT ON TABLE public.subscriptions IS
  'Each person''s paid plan, written only by the server from Stripe''s webhook (STEP 81). People read their own. trial_end: when someone subscribed during their free month, the day Stripe first charges.';

-- Stripe's notices already handled: Stripe can send one twice.
CREATE TABLE IF NOT EXISTS public.stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_events FROM anon, authenticated;
-- No policies: only the webhook (the service role) uses it.

COMMENT ON TABLE public.stripe_events IS
  'Stripe webhook events already handled, so a repeat is skipped (STEP 81).';

-- The emails the law asks for, each sent once: a copy of the agreement after
-- subscribing (Ontario, O. Reg. 17/05 s. 33: within 15 days), notice before a
-- free period turns into paid (Quebec, s. 187.29: 2 to 10 days before), notice
-- before a yearly plan renews (O. Reg. 17/05 s. 42: 30 to 90 days before), and
-- the free month's own reminders.
CREATE TABLE IF NOT EXISTS public.billing_notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('agreement_copy', 'free_period_ending', 'free_month_ending', 'free_month_ended', 'renewal_notice', 'payment_failed', 'cancelled')),
  ref TEXT NOT NULL CHECK (char_length(ref) <= 200),
  sent_to TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, ref)
);

CREATE INDEX IF NOT EXISTS billing_notices_user_idx ON public.billing_notices (user_id, sent_at DESC);

ALTER TABLE public.billing_notices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS billing_notices_own_read ON public.billing_notices;
CREATE POLICY billing_notices_own_read ON public.billing_notices FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.billing_notices FROM anon, authenticated;
GRANT SELECT ON public.billing_notices TO authenticated;

COMMENT ON TABLE public.billing_notices IS
  'Each billing email sent (STEP 81), once per kind and plan period: the proof that the notices the law asks for went out. Written by the server.';

CREATE TABLE IF NOT EXISTS public.access_trials (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.access_trials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS access_trials_own_read ON public.access_trials;
CREATE POLICY access_trials_own_read ON public.access_trials FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.access_trials FROM anon, authenticated;
GRANT SELECT ON public.access_trials TO authenticated;

COMMENT ON TABLE public.access_trials IS
  'The free first month: it starts the first time the paywall applies to someone, and is never charged (STEP 81).';

-- 2. Free access --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('student', 'employee', 'government', 'advocate', 'partner', 'team')),
  source TEXT CHECK (source IS NULL OR char_length(source) <= 200),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'expired')),
  case_text TEXT CHECK (case_text IS NULL OR char_length(case_text) <= 2000),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS access_grants_user_idx ON public.access_grants (user_id, status);
CREATE INDEX IF NOT EXISTS access_grants_pending_idx ON public.access_grants (created_at) WHERE status = 'pending';

ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS access_grants_own_read ON public.access_grants;
CREATE POLICY access_grants_own_read ON public.access_grants FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.access_grants FROM anon, authenticated;
GRANT SELECT ON public.access_grants TO authenticated;

COMMENT ON TABLE public.access_grants IS
  'Free access (STEP 81): students (pending until their school partners), an employer''s or government''s people (from a code), and people who explain their case and help advocate (reviewed by the team).';

CREATE TABLE IF NOT EXISTS public.access_codes (
  code TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9-]{6,32}$'),
  kind TEXT NOT NULL CHECK (kind IN ('student', 'employee', 'government', 'partner')),
  organization TEXT NOT NULL CHECK (char_length(btrim(organization)) BETWEEN 1 AND 200),
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses INTEGER NOT NULL DEFAULT 0,
  months INTEGER NOT NULL DEFAULT 12 CHECK (months BETWEEN 1 AND 60),
  expires_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_codes FROM anon, authenticated;
-- No policies: codes are made in the SQL editor and used through redeem_access_code().

COMMENT ON TABLE public.access_codes IS
  'Codes a partner (a university, workplace, city or government) hands its people for free access (STEP 81). Made in the SQL editor.';

-- Use a partner's code: free access for its months.
CREATE OR REPLACE FUNCTION public.redeem_access_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me UUID := auth.uid();
  c RECORD;
  ends TIMESTAMPTZ;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('error', 'signed_out'); END IF;
  SELECT * INTO c FROM public.access_codes WHERE code = upper(btrim(coalesce(p_code, ''))) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at < now() THEN RETURN jsonb_build_object('error', 'expired'); END IF;
  IF c.max_uses IS NOT NULL AND c.uses >= c.max_uses THEN RETURN jsonb_build_object('error', 'used_up'); END IF;
  IF EXISTS (SELECT 1 FROM public.access_grants g WHERE g.user_id = me AND g.source = 'code:' || c.code AND g.status = 'active') THEN
    RETURN jsonb_build_object('error', 'already');
  END IF;
  ends := now() + make_interval(months => c.months);
  UPDATE public.access_codes SET uses = uses + 1 WHERE code = c.code;
  INSERT INTO public.access_grants (user_id, kind, source, status, starts_at, ends_at)
  VALUES (me, c.kind, 'code:' || c.code, 'active', now(), ends);
  RETURN jsonb_build_object('ok', true, 'kind', c.kind, 'organization', c.organization, 'ends_at', ends);
END $$;

REVOKE ALL ON FUNCTION public.redeem_access_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(TEXT) TO authenticated;

-- Ask for free access: a student (which school), or someone explaining their
-- case who will help advocate for their town. Both wait for the team (a
-- student's becomes active when their school partners).
CREATE OR REPLACE FUNCTION public.apply_for_access(p_kind TEXT, p_source TEXT, p_case TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me UUID := auth.uid();
  row_id UUID;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('error', 'signed_out'); END IF;
  IF p_kind NOT IN ('student', 'advocate') THEN RETURN jsonb_build_object('error', 'kind'); END IF;
  IF nullif(btrim(coalesce(p_source, '')), '') IS NULL THEN RETURN jsonb_build_object('error', 'source'); END IF;
  IF p_kind = 'advocate' AND char_length(btrim(coalesce(p_case, ''))) < 20 THEN RETURN jsonb_build_object('error', 'case'); END IF;
  SELECT id INTO row_id FROM public.access_grants WHERE user_id = me AND kind = p_kind AND status IN ('pending', 'active') LIMIT 1;
  IF row_id IS NOT NULL THEN
    UPDATE public.access_grants SET source = left(btrim(p_source), 200), case_text = nullif(left(btrim(coalesce(p_case, '')), 2000), '')
    WHERE id = row_id AND status = 'pending';
    RETURN jsonb_build_object('ok', true, 'id', row_id, 'again', true);
  END IF;
  INSERT INTO public.access_grants (user_id, kind, source, case_text)
  VALUES (me, p_kind, left(btrim(p_source), 200), nullif(left(btrim(coalesce(p_case, '')), 2000), ''))
  RETURNING id INTO row_id;
  RETURN jsonb_build_object('ok', true, 'id', row_id);
END $$;

REVOKE ALL ON FUNCTION public.apply_for_access(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_for_access(TEXT, TEXT, TEXT) TO authenticated;

-- Whether the caller may use the app when the paywall is on, and why. Starts
-- their free month the first time it is asked, when p_start_trial.
CREATE OR REPLACE FUNCTION public.my_access(p_start_trial BOOLEAN DEFAULT true)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  me UUID := auth.uid();
  s RECORD;
  g RECORD;
  t RECORD;
BEGIN
  IF me IS NULL THEN RETURN jsonb_build_object('access', false, 'reason', 'signed_out'); END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = me)
     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = me AND p.role IN ('admin', 'moderator')) THEN
    RETURN jsonb_build_object('access', true, 'reason', 'team');
  END IF;
  SELECT * INTO g FROM public.access_grants
   WHERE user_id = me AND status = 'active' AND (ends_at IS NULL OR ends_at > now())
   ORDER BY ends_at DESC NULLS FIRST LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('access', true, 'reason', 'grant', 'kind', g.kind, 'ends_at', g.ends_at);
  END IF;
  SELECT * INTO s FROM public.subscriptions WHERE user_id = me;
  IF FOUND AND s.status IN ('active', 'trialing', 'past_due') THEN
    RETURN jsonb_build_object('access', true, 'reason', 'subscription', 'plan', s.plan, 'status', s.status,
                              'renews', NOT s.cancel_at_period_end, 'period_end', s.current_period_end, 'trial_end', s.trial_end);
  END IF;
  SELECT * INTO t FROM public.access_trials WHERE user_id = me;
  IF NOT FOUND AND p_start_trial THEN
    INSERT INTO public.access_trials (user_id, started_at, ends_at) VALUES (me, now(), now() + interval '1 month')
    ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO t FROM public.access_trials WHERE user_id = me;
  END IF;
  IF FOUND AND t.ends_at > now() THEN
    RETURN jsonb_build_object('access', true, 'reason', 'trial', 'trial_ends_at', t.ends_at,
                              'days_left', greatest(0, floor(extract(epoch FROM (t.ends_at - now())) / 86400))::int);
  END IF;
  RETURN jsonb_build_object('access', false, 'reason', CASE WHEN t.user_id IS NOT NULL THEN 'trial_over' ELSE 'none' END,
                            'trial_ends_at', t.ends_at,
                            'pending', EXISTS (SELECT 1 FROM public.access_grants WHERE user_id = me AND status = 'pending'));
END $$;

REVOKE ALL ON FUNCTION public.my_access(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_access(BOOLEAN) TO authenticated;

-- 3. Why someone didn't continue -----------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  moment TEXT NOT NULL CHECK (moment IN ('trial_end', 'cancel', 'stripe')),
  reason TEXT CHECK (reason IS NULL OR reason IN ('too_expensive', 'not_useful', 'missing_features', 'too_hard', 'found_alternative', 'just_trying', 'temporary', 'other')),
  details TEXT CHECK (details IS NULL OR char_length(details) <= 2000),
  stripe_subscription_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One reason per cancelled Stripe plan, however often Stripe repeats it.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_feedback_stripe_once
  ON public.subscription_feedback (stripe_subscription_id) WHERE moment = 'stripe';

ALTER TABLE public.subscription_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_feedback_own_insert ON public.subscription_feedback;
CREATE POLICY subscription_feedback_own_insert ON public.subscription_feedback
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND moment IN ('trial_end', 'cancel'));
DROP POLICY IF EXISTS subscription_feedback_own_read ON public.subscription_feedback;
CREATE POLICY subscription_feedback_own_read ON public.subscription_feedback FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.subscription_feedback FROM anon, authenticated;
GRANT SELECT, INSERT ON public.subscription_feedback TO authenticated;

COMMENT ON TABLE public.subscription_feedback IS
  'Why someone didn''t continue after the free month, or cancelled (STEP 81): from the app''s question, or Stripe''s cancellation reasons.';

-- 4. #FundAutinerary ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.petition_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  email TEXT NOT NULL CHECK (char_length(email) <= 320),
  email_key TEXT NOT NULL UNIQUE CHECK (email_key = lower(email_key)),
  province TEXT CHECK (province IS NULL OR province ~ '^[A-Z]{2}$'),
  ask TEXT NOT NULL CHECK (ask IN ('government', 'university', 'college', 'workplace', 'city')),
  institution TEXT CHECK (institution IS NULL OR char_length(institution) <= 200),
  comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 500),
  show_name BOOLEAN NOT NULL DEFAULT false,
  contact_ok BOOLEAN NOT NULL DEFAULT false,
  ip_hash TEXT,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS petition_signatures_ask_idx ON public.petition_signatures (ask, institution);

ALTER TABLE public.petition_signatures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.petition_signatures FROM anon, authenticated;
-- No policies: the petition page signs through the app's server, which
-- checks the form and limits floods; counts come from petition_counts().

COMMENT ON TABLE public.petition_signatures IS
  '#FundAutinerary signatures (STEP 81): asking a government, university, college, workplace or city to fund Autinerary. One per email address.';

CREATE OR REPLACE FUNCTION public.petition_counts()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM public.petition_signatures),
    'by_ask', coalesce((SELECT jsonb_object_agg(ask, n) FROM (SELECT ask, count(*) AS n FROM public.petition_signatures GROUP BY ask) a), '{}'::jsonb),
    'top', coalesce((SELECT jsonb_agg(jsonb_build_object('institution', institution, 'ask', ask, 'n', n) ORDER BY n DESC)
                     FROM (SELECT institution, ask, count(*) AS n FROM public.petition_signatures
                           WHERE institution IS NOT NULL GROUP BY institution, ask ORDER BY count(*) DESC LIMIT 10) t), '[]'::jsonb),
    'recent', coalesce((SELECT jsonb_agg(jsonb_build_object('name', split_part(name, ' ', 1), 'province', province) ORDER BY created_at DESC)
                        FROM (SELECT name, province, created_at FROM public.petition_signatures WHERE show_name ORDER BY created_at DESC LIMIT 8) r), '[]'::jsonb)
  )
$$;

GRANT EXECUTE ON FUNCTION public.petition_counts() TO anon, authenticated, service_role;

-- 5. Resource accounts -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resource_accounts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('service_provider', 'product_vendor')),
  organization TEXT NOT NULL CHECK (char_length(btrim(organization)) BETWEEN 1 AND 200),
  role_title TEXT CHECK (role_title IS NULL OR char_length(role_title) <= 120),
  website TEXT CHECK (website IS NULL OR char_length(website) <= 300),
  contact_email TEXT CHECK (contact_email IS NULL OR char_length(contact_email) <= 320),
  phone TEXT CHECK (phone IS NULL OR char_length(phone) <= 40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.resource_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS resource_accounts_own_read ON public.resource_accounts;
CREATE POLICY resource_accounts_own_read ON public.resource_accounts FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS resource_accounts_own_insert ON public.resource_accounts;
CREATE POLICY resource_accounts_own_insert ON public.resource_accounts FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS resource_accounts_own_update ON public.resource_accounts;
CREATE POLICY resource_accounts_own_update ON public.resource_accounts FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.resource_accounts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.resource_accounts TO authenticated;

COMMENT ON TABLE public.resource_accounts IS
  'Resource Accounts (STEP 81): a service provider or product vendor who manages their listings in ResourceHub after claiming them.';

CREATE TABLE IF NOT EXISTS public.listing_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('resource', 'product')),
  item_id UUID NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('email_code', 'review')),
  code_hash TEXT,
  code_sent_to TEXT,
  code_expires_at TIMESTAMPTZ,
  code_sent_at TIMESTAMPTZ,
  codes_sent INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  evidence TEXT CHECK (evidence IS NULL OR char_length(evidence) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (item_kind, item_id, user_id)
);

-- One verified owner per listing.
CREATE UNIQUE INDEX IF NOT EXISTS listing_claims_one_owner ON public.listing_claims (item_kind, item_id) WHERE status = 'verified';
CREATE INDEX IF NOT EXISTS listing_claims_pending_idx ON public.listing_claims (created_at) WHERE status = 'pending';

ALTER TABLE public.listing_claims ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS listing_claims_own_read ON public.listing_claims;
CREATE POLICY listing_claims_own_read ON public.listing_claims FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.listing_claims FROM anon, authenticated;
-- Only what people may see of their own: never the code's hash.
GRANT SELECT (id, user_id, item_kind, item_id, method, code_sent_to, code_expires_at, status, created_at, verified_at) ON public.listing_claims TO authenticated;

COMMENT ON TABLE public.listing_claims IS
  'Claims to a listing (STEP 81): verified by a code sent to the email the listing publishes, or by the team. Written by the app''s server.';

CREATE TABLE IF NOT EXISTS public.listing_edits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('resource', 'product')),
  item_id UUID NOT NULL,
  changes JSONB NOT NULL,
  before JSONB,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'pending', 'rejected', 'reverted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS listing_edits_item_idx ON public.listing_edits (item_kind, item_id, created_at DESC);

ALTER TABLE public.listing_edits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS listing_edits_own_read ON public.listing_edits;
CREATE POLICY listing_edits_own_read ON public.listing_edits FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.listing_edits FROM anon, authenticated;
GRANT SELECT ON public.listing_edits TO authenticated;

COMMENT ON TABLE public.listing_edits IS
  'Every change a listing''s verified owner made, with what it was before, so the team can see or undo it (STEP 81).';

-- Whether the caller is the verified owner of a listing.
CREATE OR REPLACE FUNCTION public.owns_listing(p_kind TEXT, p_item UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.listing_claims c
    WHERE c.user_id = auth.uid() AND c.item_kind = p_kind AND c.item_id = p_item AND c.status = 'verified'
  )
$$;

REVOKE ALL ON FUNCTION public.owns_listing(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_listing(TEXT, UUID) TO authenticated, service_role;

-- What a listing's owner may know about it: counts only, never who.
CREATE OR REPLACE FUNCTION public.listing_insights(p_kind TEXT, p_item UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.owns_listing(p_kind, p_item)
          OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid())) THEN
    RETURN jsonb_build_object('error', 'not_owner');
  END IF;
  IF p_kind = 'product' THEN
    RETURN jsonb_build_object(
      'reviews', (SELECT count(*) FROM public.product_reviews r WHERE r.product_id = p_item),
      'average', (SELECT round(avg(r.rating)::numeric, 2) FROM public.product_reviews r WHERE r.product_id = p_item),
      'nominations_this_month', (SELECT count(*) FROM public.choice_nominations n WHERE n.item_id = p_item AND n.month = public.choice_month())
    );
  END IF;
  RETURN jsonb_build_object(
    'saves', (SELECT count(*) FROM public.saved_resources s WHERE s.resource_id = p_item),
    'saves_30_days', (SELECT count(*) FROM public.saved_resources s WHERE s.resource_id = p_item AND s.created_at > now() - interval '30 days'),
    'on_teams', (SELECT count(*) FROM public.saved_resources s WHERE s.resource_id = p_item AND (s.status = 'current' OR coalesce(s.calls_scheduled, false))),
    'ratings', (SELECT count(*) FROM public.ratings r WHERE r.resource_id = p_item),
    'average', (SELECT round(avg(r.overall_score)::numeric, 2) FROM public.ratings r WHERE r.resource_id = p_item),
    'comments', (SELECT count(*) FROM public.resource_comments c WHERE c.resource_id = p_item AND c.status = 'visible'),
    'recommendations', (SELECT count(*) FROM public.resource_recommendations rr WHERE rr.resource_id = p_item),
    'nominations_this_month', (SELECT count(*) FROM public.choice_nominations n WHERE n.item_id = p_item AND n.month = public.choice_month()),
    'standing', (SELECT st.state FROM public.service_standing st WHERE st.resource_id = p_item)
  );
END $$;

REVOKE ALL ON FUNCTION public.listing_insights(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_insights(TEXT, UUID) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('resource', 'product')),
  item_id UUID NOT NULL,
  headline TEXT NOT NULL CHECK (char_length(btrim(headline)) BETWEEN 1 AND 90),
  body TEXT CHECK (body IS NULL OR char_length(body) <= 200),
  image_url TEXT CHECK (image_url IS NULL OR char_length(image_url) <= 500),
  categories TEXT[] NOT NULL DEFAULT '{}',
  keywords TEXT[] NOT NULL DEFAULT '{}',
  provinces TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'active', 'paused', 'ended', 'rejected')),
  starts_on DATE,
  ends_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS promotions_live_idx ON public.promotions (status, starts_on, ends_on);

ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS promotions_own_read ON public.promotions;
CREATE POLICY promotions_own_read ON public.promotions FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS promotions_own_draft ON public.promotions;
CREATE POLICY promotions_own_draft ON public.promotions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status IN ('draft', 'submitted') AND public.owns_listing(item_kind, item_id));
DROP POLICY IF EXISTS promotions_own_edit ON public.promotions;
CREATE POLICY promotions_own_edit ON public.promotions FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status IN ('draft', 'submitted', 'paused', 'active'))
  WITH CHECK (user_id = auth.uid() AND status IN ('draft', 'submitted', 'paused', 'ended'));
REVOKE ALL ON public.promotions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.promotions TO authenticated;

COMMENT ON TABLE public.promotions IS
  'Sponsored placements a listing''s owner asks for (STEP 81): the team approves them, and they show, labelled "Sponsored" and chosen only by what was searched, once the team turns sponsored listings on.';

-- 6. What services would like in their account (V1.5) ---------------------------
CREATE TABLE IF NOT EXISTS public.provider_survey_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID REFERENCES public.resources(id) ON DELETE SET NULL,
  wants TEXT[] NOT NULL DEFAULT '{}',
  other TEXT CHECK (other IS NULL OR char_length(other) <= 2000),
  image_same BOOLEAN,
  contact_email TEXT CHECK (contact_email IS NULL OR char_length(contact_email) <= 320),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.provider_survey_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_survey_responses FROM anon, authenticated;
-- No policies: answers come through the app's survey page (a signed link).

COMMENT ON TABLE public.provider_survey_responses IS
  'Services'' answers to "what would you like in your Resource Account?" (STEP 81), from the link in their email.';

-- Each email to a service (the survey, "you were rated"), once per kind and
-- ref, so a batch can be sent again without repeating anyone. Services that
-- reply "stop" go in service_email_optouts (STEP 79), which every send checks.
CREATE TABLE IF NOT EXISTS public.provider_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id UUID REFERENCES public.resources(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('survey', 'reviewed')),
  ref TEXT NOT NULL CHECK (char_length(ref) <= 200),
  sent_to TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, ref)
);

ALTER TABLE public.provider_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_emails FROM anon, authenticated;
-- No policies: written by the app's server when an admin sends a batch.

COMMENT ON TABLE public.provider_emails IS
  'Emails sent to services (STEP 81): the V1.5 survey and "you were rated", each once per kind and ref.';

-- 7. Becoming a Spot Guide --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spot_guide_applications (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  area TEXT NOT NULL CHECK (char_length(btrim(area)) BETWEEN 1 AND 200),
  why TEXT CHECK (why IS NULL OR char_length(why) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

ALTER TABLE public.spot_guide_applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS spot_guide_applications_own_read ON public.spot_guide_applications;
CREATE POLICY spot_guide_applications_own_read ON public.spot_guide_applications FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS spot_guide_applications_own_insert ON public.spot_guide_applications;
CREATE POLICY spot_guide_applications_own_insert ON public.spot_guide_applications
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'pending');
REVOKE ALL ON public.spot_guide_applications FROM anon, authenticated;
GRANT SELECT, INSERT ON public.spot_guide_applications TO authenticated;

COMMENT ON TABLE public.spot_guide_applications IS
  'People asking to become Spot Guides (STEP 81). The team approves them by adding a row to spot_guides.';


-- =====================================================================
-- STEP 82 — backend/database/migrations/2026_products_round.sql
-- =====================================================================
-- =====================================================================
-- The products round (STEP 82)
--
-- The team's planning note for products (October 2026):
--
--   1. products: the brand, its qualities (Goal 4: what people with norms
--      need, from servicehub-mvp/lib/shop/taxonomy.json) and their values,
--      where to get it (buy links), where people recommend it, where the
--      facts came from (source_ref, last_verified_at, import_batch), a price
--      that can be "varies", and status 'pending' for products waiting to be
--      checked. Suggesting a product no longer puts it live at once: only
--      the server publishes.
--   2. Community's Choice of the year (choice_year_winners,
--      choice_tally_year): the most votes over the year's months.
--   3. Users' Choice (Goal 8): the highest-rated item for each kind of
--      person, by norm and by connection to the norm (users_choice,
--      users_choice_build).
--   4. The Vendor Account (Goal 10): a product's vendor (vendor_user_id),
--      vendor_payment_accounts (Stripe Connect), and orders written only by
--      the server; vendors see their own orders.
--   5. Discounts (Goal 10): discount_events (Autism Acceptance Month, back
--      to school, a launch...), product_discounts (a vendor opts in, with a
--      percent or a price) and vendor_notifications.
--   6. Taste profiles (v1.5): sensory_preferences (what someone likes and
--      avoids) and taste_profiles (groups found by clustering on the
--      server; only groups of 10 or more are ever described).
--
-- Nothing here charges anyone or shows a discount until the apps' flags
-- turn it on. Supabase's default privileges are revoked by name from every
-- function that is not for signed-out callers (STEP 80's lesson).
--
-- Run after STEP 81. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Products --------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS brand TEXT,
  ADD COLUMN IF NOT EXISTS qualities TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS quality_values JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS buy_links JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS community_links JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS maker_url TEXT,
  ADD COLUMN IF NOT EXISTS price_note TEXT,
  ADD COLUMN IF NOT EXISTS source_type TEXT,
  ADD COLUMN IF NOT EXISTS source_ref TEXT,
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS import_batch TEXT,
  ADD COLUMN IF NOT EXISTS vendor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- A price can be "varies" (books, films, food sold in many stores).
ALTER TABLE public.products ALTER COLUMN price DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_source_ref_key') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_source_ref_key UNIQUE (source_ref);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_status_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_status_check CHECK (status IN ('draft', 'pending', 'active', 'archived', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_source_type_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_source_type_check CHECK (source_type IS NULL OR source_type IN ('operator', 'community', 'vendor'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_buy_links_array') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_buy_links_array CHECK (jsonb_typeof(buy_links) = 'array' AND jsonb_typeof(community_links) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS products_qualities_idx ON public.products USING gin (qualities);
CREATE INDEX IF NOT EXISTS products_vendor_idx ON public.products (vendor_user_id) WHERE vendor_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_import_batch_idx ON public.products (import_batch) WHERE import_batch IS NOT NULL;

COMMENT ON COLUMN public.products.qualities IS
  'What the product is like for people with norms (ids from servicehub-mvp/lib/shop/taxonomy.json: tagless, fragrance_free, noise_reduction...). Each was checked on the maker''s or seller''s own pages (STEP 82).';
COMMENT ON COLUMN public.products.buy_links IS
  'Where to get it: [{label, url}] (the maker, a Canadian store, an app store, where to watch). ResourceHub doesn''t sell these unless vendor_user_id is set and the shop''s checkout is on.';
COMMENT ON COLUMN public.products.vendor_user_id IS
  'The vendor (a Resource Account) who sells this product through ResourceHub, if any (STEP 82).';

-- Suggesting a product waits to be checked; only the server makes one live.
DROP POLICY IF EXISTS products_insert ON public.products;
CREATE POLICY products_insert ON public.products
  FOR INSERT TO authenticated WITH CHECK (submitted_by = auth.uid() AND status IN ('draft', 'pending'));
DROP POLICY IF EXISTS products_update ON public.products;
CREATE POLICY products_update ON public.products
  FOR UPDATE TO authenticated
  USING (submitted_by = auth.uid() AND status IN ('draft', 'pending'))
  WITH CHECK (submitted_by = auth.uid() AND status IN ('draft', 'pending'));

-- 2. Community's Choice of the year ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.choice_year_winners (
  year INTEGER NOT NULL CHECK (year BETWEEN 2026 AND 2100),
  kind TEXT NOT NULL CHECK (kind IN ('service', 'product', 'article')),
  item_id UUID NOT NULL,
  votes INTEGER NOT NULL,
  months_won INTEGER NOT NULL,
  nominations INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (year, kind)
);

ALTER TABLE public.choice_year_winners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS choice_year_winners_read ON public.choice_year_winners;
CREATE POLICY choice_year_winners_read ON public.choice_year_winners FOR SELECT USING (true);
REVOKE ALL ON public.choice_year_winners FROM anon, authenticated;
GRANT SELECT ON public.choice_year_winners TO anon, authenticated;

COMMENT ON TABLE public.choice_year_winners IS
  'Community''s Choice of the year, one per kind (STEP 82): the most votes over the year''s monthly ballots, ties to the most months won, then the most nominations. Winners carry the community_choice_year tag.';

-- The year's winners. With p_apply, saved and tagged.
CREATE OR REPLACE FUNCTION public.choice_tally_year(p_year INTEGER, p_apply BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  out JSONB := '[]'::jsonb;
  w RECORD;
BEGIN
  FOR w IN
    WITH v AS (
      SELECT kind, item_id, count(*) AS votes
      FROM public.choice_votes
      WHERE month LIKE p_year::text || '-%'
      GROUP BY kind, item_id
    ), ranked AS (
      SELECT v.kind, v.item_id, v.votes,
             (SELECT count(*) FROM public.choice_winners cw WHERE cw.kind = v.kind AND cw.item_id = v.item_id AND cw.month LIKE p_year::text || '-%') AS months_won,
             (SELECT count(*) FROM public.choice_nominations n WHERE n.item_id = v.item_id AND n.month LIKE p_year::text || '-%') AS nominations,
             row_number() OVER (PARTITION BY v.kind ORDER BY v.votes DESC,
               (SELECT count(*) FROM public.choice_winners cw WHERE cw.kind = v.kind AND cw.item_id = v.item_id AND cw.month LIKE p_year::text || '-%') DESC,
               (SELECT count(*) FROM public.choice_nominations n WHERE n.item_id = v.item_id AND n.month LIKE p_year::text || '-%') DESC,
               v.item_id) AS rk
      FROM v
    )
    SELECT * FROM ranked WHERE rk = 1 AND votes > 0
  LOOP
    out := out || jsonb_build_object('kind', w.kind, 'item_id', w.item_id, 'votes', w.votes, 'months_won', w.months_won, 'nominations', w.nominations);
    IF p_apply THEN
      INSERT INTO public.choice_year_winners (year, kind, item_id, votes, months_won, nominations)
      VALUES (p_year, w.kind, w.item_id, w.votes, w.months_won, w.nominations)
      ON CONFLICT (year, kind) DO UPDATE SET item_id = EXCLUDED.item_id, votes = EXCLUDED.votes, months_won = EXCLUDED.months_won, nominations = EXCLUDED.nominations;
      IF w.kind = 'product' THEN
        UPDATE public.products SET tags = array_append(tags, 'community_choice_year') WHERE id = w.item_id AND NOT ('community_choice_year' = ANY (tags));
      ELSE
        UPDATE public.resources SET tags = array_append(tags, 'community_choice_year') WHERE id = w.item_id AND NOT ('community_choice_year' = ANY (tags));
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('year', p_year, 'applied', p_apply, 'winners', out);
END $$;

REVOKE ALL ON FUNCTION public.choice_tally_year(INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.choice_tally_year(INTEGER, BOOLEAN) TO service_role;

-- 3. Users' Choice --------------------------------------------------------------
-- "Type of user": a norm the raters share (norm:autism), or how they are
-- connected to a norm (connection:lived, connection:direct_support...). For
-- each kind of item and each group of it (a service's category, a
-- product's category), the item those raters rated highest, from at least
-- p_min of their ratings.
CREATE TABLE IF NOT EXISTS public.users_choice (
  period TEXT NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  kind TEXT NOT NULL CHECK (kind IN ('service', 'product', 'article')),
  grouping TEXT NOT NULL,
  user_type TEXT NOT NULL CHECK (user_type ~ '^(norm|connection):[a-z0-9_]+$'),
  item_id UUID NOT NULL,
  average NUMERIC(3, 2) NOT NULL,
  ratings INTEGER NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (period, kind, grouping, user_type)
);

CREATE INDEX IF NOT EXISTS users_choice_item_idx ON public.users_choice (item_id, period DESC);

ALTER TABLE public.users_choice ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_choice_read ON public.users_choice;
CREATE POLICY users_choice_read ON public.users_choice FOR SELECT USING (true);
REVOKE ALL ON public.users_choice FROM anon, authenticated;
GRANT SELECT ON public.users_choice TO anon, authenticated;

COMMENT ON TABLE public.users_choice IS
  'Users'' Choice (STEP 82): for each kind of item and its category, the one rated highest by each type of user (a shared norm, or a connection to a norm), from at least three of their ratings, averaging 4 or more. Worked out each month by users_choice_build(); every month is kept, and the newest is shown.';

CREATE OR REPLACE FUNCTION public.users_choice_build(p_min INTEGER DEFAULT 3, p_period TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n INTEGER;
  per TEXT := coalesce(p_period, to_char(now() AT TIME ZONE 'America/Toronto', 'YYYY-MM'));
BEGIN
  WITH rated AS (
    -- Services and articles (resources), with each rater's norms and connections.
    SELECT CASE WHEN r2.category = 'commentary' THEN 'article' ELSE 'service' END AS kind,
           lower(coalesce(r2.category, 'other')) AS grouping, rt.resource_id AS item_id, rt.overall_score::numeric AS score,
           coalesce(rt.rater_diagnostics, '{}'::jsonb) AS diag, coalesce(rt.rater_relationships, '{}'::jsonb) AS rel
    FROM public.ratings rt JOIN public.resources r2 ON r2.id = rt.resource_id
    WHERE r2.status = 'approved' AND rt.overall_score IS NOT NULL
    UNION ALL
    SELECT 'product', lower(p.category), pr.product_id, pr.rating::numeric,
           coalesce(pr.rater_diagnostics, '{}'::jsonb), coalesce(pr.rater_relationships, '{}'::jsonb)
    FROM public.product_reviews pr JOIN public.products p ON p.id = pr.product_id
    WHERE p.status = 'active'
  ), typed AS (
    SELECT kind, grouping, item_id, score, 'norm:' || lower(regexp_replace(k, '[^a-zA-Z0-9]+', '_', 'g')) AS user_type
    FROM rated, LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(diag) = 'object' THEN diag ELSE '{}'::jsonb END) AS k
    UNION ALL
    SELECT kind, grouping, item_id, score, 'connection:' || v
    FROM rated, LATERAL (SELECT DISTINCT value AS v FROM jsonb_each_text(CASE WHEN jsonb_typeof(rel) = 'object' THEN rel ELSE '{}'::jsonb END)) x
    WHERE v IN ('lived', 'direct_support', 'indirect_support', 'ally')
  ), agg AS (
    SELECT kind, grouping, user_type, item_id, round(avg(score), 2) AS average, count(*) AS ratings
    FROM typed GROUP BY kind, grouping, user_type, item_id
    HAVING count(*) >= p_min
  ), best AS (
    SELECT *, row_number() OVER (PARTITION BY kind, grouping, user_type ORDER BY average DESC, ratings DESC, item_id) AS rk FROM agg
  )
  INSERT INTO public.users_choice (period, kind, grouping, user_type, item_id, average, ratings)
  SELECT per, kind, grouping, user_type, item_id, average, ratings FROM best WHERE rk = 1 AND average >= 4
  ON CONFLICT (period, kind, grouping, user_type) DO UPDATE SET item_id = EXCLUDED.item_id, average = EXCLUDED.average, ratings = EXCLUDED.ratings, computed_at = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('period', per, 'winners', n, 'min_ratings', p_min);
END $$;

REVOKE ALL ON FUNCTION public.users_choice_build(INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.users_choice_build(INTEGER, TEXT) TO service_role;

-- 4. Vendors, payments and orders -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_payment_accounts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_account_id TEXT UNIQUE NOT NULL,
  charges_enabled BOOLEAN NOT NULL DEFAULT false,
  payouts_enabled BOOLEAN NOT NULL DEFAULT false,
  details_submitted BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.vendor_payment_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vendor_payment_accounts_own_read ON public.vendor_payment_accounts;
CREATE POLICY vendor_payment_accounts_own_read ON public.vendor_payment_accounts FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vendor_payment_accounts FROM anon, authenticated;
GRANT SELECT ON public.vendor_payment_accounts TO authenticated;

COMMENT ON TABLE public.vendor_payment_accounts IS
  'A vendor''s Stripe Connect account, for selling through ResourceHub (STEP 82). Written only by the server from Stripe.';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS vendor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS stripe_account_id TEXT,
  ADD COLUMN IF NOT EXISTS platform_fee DECIMAL(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS tracking_url TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS orders_checkout_once ON public.orders (stripe_checkout_session_id) WHERE stripe_checkout_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_vendor_idx ON public.orders (vendor_user_id, created_at DESC);

-- Orders are written only by the server (from Stripe); people read their own,
-- and a vendor reads the orders for their products.
DROP POLICY IF EXISTS orders_owner ON public.orders;
DROP POLICY IF EXISTS orders_own_read ON public.orders;
CREATE POLICY orders_own_read ON public.orders FOR SELECT TO authenticated USING (user_id = auth.uid() OR vendor_user_id = auth.uid());
DROP POLICY IF EXISTS order_items_owner ON public.order_items;
DROP POLICY IF EXISTS order_items_read ON public.order_items;
CREATE POLICY order_items_read ON public.order_items FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND (o.user_id = auth.uid() OR o.vendor_user_id = auth.uid()))
);
REVOKE ALL ON public.orders, public.order_items FROM anon, authenticated;
GRANT SELECT ON public.orders, public.order_items TO authenticated;

-- A return is started by the buyer; everything after is the server's.
DROP POLICY IF EXISTS returns_owner ON public.order_returns;
DROP POLICY IF EXISTS returns_own_read ON public.order_returns;
CREATE POLICY returns_own_read ON public.order_returns FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.vendor_user_id = auth.uid())
);
DROP POLICY IF EXISTS returns_own_start ON public.order_returns;
CREATE POLICY returns_own_start ON public.order_returns FOR INSERT TO authenticated WITH CHECK (
  user_id = auth.uid() AND status = 'return_started'
  AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid() AND o.status IN ('shipped', 'delivered'))
);
REVOKE ALL ON public.order_returns FROM anon, authenticated;
GRANT SELECT, INSERT ON public.order_returns TO authenticated;

-- 5. Discounts -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.discount_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  kind TEXT NOT NULL CHECK (kind IN ('norm', 'season', 'launch', 'other')),
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  suggested_percent INTEGER CHECK (suggested_percent IS NULL OR suggested_percent BETWEEN 1 AND 90),
  notify_days_before INTEGER NOT NULL DEFAULT 30 CHECK (notify_days_before BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);

ALTER TABLE public.discount_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS discount_events_read ON public.discount_events;
CREATE POLICY discount_events_read ON public.discount_events FOR SELECT USING (true);
REVOKE ALL ON public.discount_events FROM anon, authenticated;
GRANT SELECT ON public.discount_events TO anon, authenticated;

COMMENT ON TABLE public.discount_events IS
  'Times of year vendors can offer a discount (STEP 82): norm months, back to school, launches. Made by the team in the SQL editor or ResourceHub''s admin; vendors are told ahead and opt in.';

-- The first events (the team adds more): dates that are the same every year.
INSERT INTO public.discount_events (slug, name, description, kind, starts_on, ends_on, suggested_percent, notify_days_before) VALUES
  ('back-to-school-2027', 'Back to school', 'Discounts for the start of the school year.', 'season', '2027-08-15', '2027-09-15', 15, 45),
  ('autism-acceptance-month-2027', 'Autism Acceptance Month', 'April: discounts for Autism Acceptance Month.', 'norm', '2027-04-01', '2027-04-30', 15, 45),
  ('adhd-awareness-month-2027', 'ADHD Awareness Month', 'October: discounts for ADHD Awareness Month.', 'norm', '2027-10-01', '2027-10-31', 15, 45)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.product_discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  event_id UUID REFERENCES public.discount_events(id) ON DELETE CASCADE,
  vendor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  percent INTEGER CHECK (percent IS NULL OR percent BETWEEN 1 AND 90),
  sale_price DECIMAL(10, 2) CHECK (sale_price IS NULL OR sale_price >= 0),
  -- A code for the vendor's own store, for products ResourceHub doesn't sell.
  code TEXT CHECK (code IS NULL OR code ~ '^[A-Za-z0-9_-]{3,30}$'),
  starts_on DATE,
  ends_on DATE,
  opted_in BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (percent IS NOT NULL OR sale_price IS NOT NULL OR NOT opted_in),
  CHECK (event_id IS NOT NULL OR (starts_on IS NOT NULL AND ends_on IS NOT NULL AND ends_on >= starts_on))
);

CREATE UNIQUE INDEX IF NOT EXISTS product_discounts_one_per_event ON public.product_discounts (product_id, event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_discounts_product_idx ON public.product_discounts (product_id);

ALTER TABLE public.product_discounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_discounts_read ON public.product_discounts;
CREATE POLICY product_discounts_read ON public.product_discounts FOR SELECT USING (opted_in OR vendor_user_id = auth.uid());
REVOKE ALL ON public.product_discounts FROM anon, authenticated;
GRANT SELECT ON public.product_discounts TO anon, authenticated;
-- Written by the app's server, after checking the vendor sells the product.

COMMENT ON TABLE public.product_discounts IS
  'A vendor''s discount on a product (STEP 82): for a discount event (opted in or out), or their own dates (a launch). Shown in the shop only during its dates, once the team turns discounts on.';

CREATE TABLE IF NOT EXISTS public.vendor_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discount_event', 'order', 'review', 'listing')),
  ref TEXT NOT NULL CHECK (char_length(ref) <= 200),
  title TEXT NOT NULL CHECK (char_length(title) <= 200),
  body TEXT CHECK (body IS NULL OR char_length(body) <= 1000),
  link TEXT CHECK (link IS NULL OR char_length(link) <= 500),
  emailed_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, ref)
);

CREATE INDEX IF NOT EXISTS vendor_notifications_user_idx ON public.vendor_notifications (user_id, created_at DESC);

ALTER TABLE public.vendor_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vendor_notifications_own_read ON public.vendor_notifications;
CREATE POLICY vendor_notifications_own_read ON public.vendor_notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS vendor_notifications_own_mark ON public.vendor_notifications;
CREATE POLICY vendor_notifications_own_mark ON public.vendor_notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.vendor_notifications FROM anon, authenticated;
GRANT SELECT ON public.vendor_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.vendor_notifications TO authenticated;

COMMENT ON TABLE public.vendor_notifications IS
  'Notices to a Resource Account (STEP 82): an upcoming discount event to opt in to, an order, a review. Each once (user, kind, ref); also emailed when emailed_at is set.';

-- 6. Taste profiles (v1.5) ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sensory_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  likes TEXT[] NOT NULL DEFAULT '{}',
  avoids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (cardinality(likes) <= 40 AND cardinality(avoids) <= 40)
);

ALTER TABLE public.sensory_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sensory_preferences_own ON public.sensory_preferences;
CREATE POLICY sensory_preferences_own ON public.sensory_preferences FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.sensory_preferences FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sensory_preferences TO authenticated;

COMMENT ON TABLE public.sensory_preferences IS
  'What someone likes and avoids in products (quality ids: crunchy, soft_fabric, fragrance_free...), optional, only theirs to see (STEP 82). Used for taste profiles.';

CREATE TABLE IF NOT EXISTS public.taste_profile_groups (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  top_likes TEXT[] NOT NULL DEFAULT '{}',
  top_avoids TEXT[] NOT NULL DEFAULT '{}',
  size INTEGER NOT NULL CHECK (size >= 10),
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.taste_profile_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS taste_profile_groups_read ON public.taste_profile_groups;
CREATE POLICY taste_profile_groups_read ON public.taste_profile_groups FOR SELECT USING (true);
REVOKE ALL ON public.taste_profile_groups FROM anon, authenticated;
GRANT SELECT ON public.taste_profile_groups TO anon, authenticated;

COMMENT ON TABLE public.taste_profile_groups IS
  'Taste profiles found by clustering (STEP 82, v1.5): groups of at least 10 people with similar likes and avoids. Only the group''s description is public, never who is in it.';

CREATE TABLE IF NOT EXISTS public.taste_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES public.taste_profile_groups(id) ON DELETE CASCADE,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.taste_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS taste_profiles_own_read ON public.taste_profiles;
CREATE POLICY taste_profiles_own_read ON public.taste_profiles FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.taste_profiles FROM anon, authenticated;
GRANT SELECT ON public.taste_profiles TO authenticated;

COMMENT ON TABLE public.taste_profiles IS
  'Which taste profile each person is in (STEP 82, v1.5), written by the clustering job; people see only their own.';


-- =====================================================================
-- STEP 83 — backend/database/migrations/2026_tidbits_round.sql
-- =====================================================================
-- =====================================================================
-- The Tidbits round (STEP 83)
--
-- The team's planning note for Tidbits (October 2026), with the testers'
-- feedback of 31 August and the 5Qs report:
--
--   1. Community groups people join (community_groups, members). Writing a
--      Tidbit, even anonymously, needs a group.
--   2. Tidbits beside questions (community_posts.kind): a Tidbit (at most 500
--      words) or a Tadbit (at most 1000), drafts, anonymous Tidbits, the
--      source (our own, or a review of an article elsewhere, with its links),
--      the team's byline ("Autinerary"), and the automatic moderation flag.
--      Only the server publishes: people can no longer write posts or answers
--      straight into the tables (the app's routes check, filter words and
--      save), and drafts and anonymous Tidbits are hidden from direct reads.
--   3. Bites (a Tidbit someone read) and Well-Dones (a Tidbit they rated),
--      counted on the post; "Best" orders by a Bayesian average of
--      Well-Dones.
--   4. Integrated Resources: the services and products a Tidbit mentions.
--   5. The community rules, accepted once (before posting, or a first
--      rating).
--   6. Wait times (the 5Qs report: "Waittime is a universal bug"): how long
--      people waited (asked with a rating) and what the service says (its
--      Resource Account), on each listing.
--   7. Sponsored listings in more places (search, Tidbits, Paths), with a
--      budget and a cost per click, paid for with Stripe; clicks and views
--      counted once a day per person, and only the server records them.
--
-- Nothing is shown differently until the apps use it; sponsored listings stay
-- off until the team turns them on. Supabase's default privileges are
-- revoked by name from every function that is not for signed-out callers.
--
-- Run after STEP 82. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Community groups --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 300),
  sort_order INTEGER NOT NULL DEFAULT 100,
  member_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.community_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_groups_read ON public.community_groups;
CREATE POLICY community_groups_read ON public.community_groups FOR SELECT USING (true);
REVOKE ALL ON public.community_groups FROM anon, authenticated;
GRANT SELECT ON public.community_groups TO anon, authenticated;

COMMENT ON TABLE public.community_groups IS
  'Tidbits groups people join (STEP 83). Writing a Tidbit needs one; the team adds more in the SQL editor. Who is in a group is private: only the count is public.';

INSERT INTO public.community_groups (slug, name, description, sort_order) VALUES
  ('autistic-adults', 'Autistic adults', 'Life, work and friendship as an autistic adult.', 10),
  ('adhd', 'ADHD', 'Routines, focus and everything else with ADHD.', 20),
  ('audhd', 'AuDHD', 'Autistic and ADHD: when both apply.', 30),
  ('parents', 'Parents and caregivers', 'Raising and supporting a neurodivergent child or adult.', 40),
  ('siblings', 'Siblings', 'Brothers and sisters of neurodivergent people.', 50),
  ('teens-young-adults', 'Teens and young adults', 'School, first jobs and growing up.', 60),
  ('students', 'College and university students', 'Accommodations, studying and campus life.', 70),
  ('learning-differences', 'Learning differences', 'Dyslexia and other learning disabilities.', 80),
  ('tourette-tics', 'Tourette and tics', 'Tourette syndrome and tic disorders.', 90),
  ('anxiety-ocd', 'Anxiety and OCD', 'Living with anxiety and OCD.', 100),
  ('newcomers', 'New to Canada', 'Finding your way around services as a newcomer.', 110),
  ('work', 'Work and careers', 'Getting and keeping work, and asking for accommodations.', 120),
  ('professionals-allies', 'Professionals and allies', 'Teachers, clinicians, employers and friends.', 130)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.community_group_members (
  group_id UUID NOT NULL REFERENCES public.community_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_group_members_user_idx ON public.community_group_members (user_id);

ALTER TABLE public.community_group_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_group_members_own ON public.community_group_members;
CREATE POLICY community_group_members_own ON public.community_group_members FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.community_group_members FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.community_group_members TO authenticated;

COMMENT ON TABLE public.community_group_members IS
  'Who is in each Tidbits group (STEP 83). People see and change only their own memberships.';

CREATE OR REPLACE FUNCTION public.community_group_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  g UUID := coalesce(NEW.group_id, OLD.group_id);
BEGIN
  UPDATE public.community_groups SET member_count = (SELECT count(*) FROM public.community_group_members m WHERE m.group_id = g) WHERE id = g;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.community_group_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_community_group_count ON public.community_group_members;
CREATE TRIGGER trg_community_group_count
  AFTER INSERT OR DELETE ON public.community_group_members
  FOR EACH ROW EXECUTE FUNCTION public.community_group_count();

-- 2. Tidbits beside questions ---------------------------------------------------------
ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'question',
  ADD COLUMN IF NOT EXISTS length_type TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.community_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS external_url TEXT,
  ADD COLUMN IF NOT EXISTS external_platform TEXT,
  ADD COLUMN IF NOT EXISTS external_platform_url TEXT,
  ADD COLUMN IF NOT EXISTS byline TEXT,
  ADD COLUMN IF NOT EXISTS word_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bite_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS well_done_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS well_done_sum INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS item_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_flag TEXT,
  ADD COLUMN IF NOT EXISTS auto_flag_reason TEXT;

-- "Best": the average Well-Done, pulled toward 3.5 until there are a few (a
-- Bayesian average with three imaginary 3.5s), so one 5 doesn't beat many 4s.
ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS well_done_score NUMERIC GENERATED ALWAYS AS ((well_done_sum + 10.5) / (well_done_count + 3)) STORED;

-- Existing posts are published questions; when they were posted is when they were published.
UPDATE public.community_posts SET published_at = created_at WHERE published_at IS NULL AND status = 'published';

DO $$
BEGIN
  -- A draft can be short or untitled; a published post keeps the old minimums.
  ALTER TABLE public.community_posts DROP CONSTRAINT IF EXISTS community_posts_title_check;
  ALTER TABLE public.community_posts DROP CONSTRAINT IF EXISTS community_posts_body_markdown_check;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_title_length') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_title_length CHECK (length(title) <= 250 AND (status = 'draft' OR length(title) >= 8));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_body_length') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_body_length CHECK (length(body_markdown) <= 30000 AND (status = 'draft' OR length(body_markdown) >= 20));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_kind_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_kind_check CHECK (kind IN ('question', 'tidbit'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_status_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_status_check CHECK (status IN ('draft', 'published'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_length_type_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_length_type_check CHECK (
      (kind = 'tidbit' AND coalesce(length_type, '') IN ('tidbit', 'tadbit')) OR (kind = 'question' AND length_type IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_tidbit_group') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_tidbit_group CHECK (kind <> 'tidbit' OR status = 'draft' OR group_id IS NOT NULL OR byline IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_anonymous_tidbit') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_anonymous_tidbit CHECK (NOT is_anonymous OR kind = 'tidbit');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_source_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_source_check CHECK (
      source IN ('internal', 'external')
      AND (source = 'external' OR (external_url IS NULL AND external_platform IS NULL AND external_platform_url IS NULL))
      AND (external_url IS NULL OR (external_url ~ '^https://[^[:space:]<>"]+$' AND char_length(external_url) <= 500))
      AND (external_platform_url IS NULL OR (external_platform_url ~ '^https://[^[:space:]<>"]+$' AND char_length(external_platform_url) <= 300))
      AND (external_platform IS NULL OR char_length(external_platform) BETWEEN 1 AND 60));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_byline_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_byline_check CHECK (byline IS NULL OR byline = 'autinerary');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_auto_flag_check') THEN
    ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_auto_flag_check CHECK (
      (auto_flag IS NULL OR auto_flag = 'review') AND (auto_flag_reason IS NULL OR char_length(auto_flag_reason) <= 300));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS community_posts_tidbits_idx ON public.community_posts (kind, status, published_at DESC) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS community_posts_best_idx ON public.community_posts (well_done_score DESC, published_at DESC) WHERE is_deleted = FALSE AND status = 'published';
CREATE INDEX IF NOT EXISTS community_posts_group_idx ON public.community_posts (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS community_posts_flagged_idx ON public.community_posts (auto_flag) WHERE auto_flag IS NOT NULL;

COMMENT ON COLUMN public.community_posts.kind IS 'question: asked of the community (answers, an accepted solution). tidbit: a short article, a Tidbit (at most 500 words) or a Tadbit (at most 1000) (STEP 83).';
COMMENT ON COLUMN public.community_posts.is_anonymous IS 'Published without the pseudonym (Tidbits only). The author is still stored, for moderation, and is hidden from direct reads (STEP 83).';
COMMENT ON COLUMN public.community_posts.byline IS 'autinerary: written by the Autinerary team; set only by the server (STEP 83).';
COMMENT ON COLUMN public.community_posts.auto_flag IS 'review: the automatic moderation asked a moderator to look (STEP 83). Slurs are refused before saving; swear words are bleeped.';

-- What people can't set themselves (counters, the team's byline, moderation,
-- when it was published), the word limits, and the group rule.
CREATE OR REPLACE FUNCTION public.community_posts_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  lim INTEGER;
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.bite_count := 0; NEW.well_done_count := 0; NEW.well_done_sum := 0; NEW.item_count := 0;
      NEW.byline := NULL; NEW.auto_flag := NULL; NEW.auto_flag_reason := NULL; NEW.published_at := NULL;
    ELSE
      NEW.bite_count := OLD.bite_count; NEW.well_done_count := OLD.well_done_count; NEW.well_done_sum := OLD.well_done_sum;
      NEW.item_count := OLD.item_count; NEW.byline := OLD.byline; NEW.auto_flag := OLD.auto_flag;
      NEW.auto_flag_reason := OLD.auto_flag_reason; NEW.published_at := OLD.published_at;
    END IF;
  END IF;
  NEW.word_count := CASE WHEN btrim(coalesce(NEW.body_markdown, '')) = '' THEN 0
                         ELSE coalesce(array_length(regexp_split_to_array(btrim(NEW.body_markdown), '\s+'), 1), 0) END;
  -- Checked when a Tidbit is written or published, not when its counts change
  -- (a Well-Done must still count after its author leaves the group).
  IF NEW.kind = 'tidbit' AND NEW.status = 'published' AND (
    TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.body_markdown IS DISTINCT FROM NEW.body_markdown
    OR OLD.length_type IS DISTINCT FROM NEW.length_type OR OLD.group_id IS DISTINCT FROM NEW.group_id
  ) THEN
    lim := CASE NEW.length_type WHEN 'tadbit' THEN 1000 ELSE 500 END;
    IF NEW.word_count > lim THEN
      RAISE EXCEPTION 'Keep it short and sweet: at most % words', lim USING ERRCODE = 'P0001', HINT = 'too_long';
    END IF;
    IF NEW.byline IS NULL AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.group_id IS DISTINCT FROM NEW.group_id)
       AND NOT EXISTS (SELECT 1 FROM public.community_group_members m WHERE m.group_id = NEW.group_id AND m.user_id = NEW.author_id) THEN
      RAISE EXCEPTION 'Join the group first' USING ERRCODE = 'P0001', HINT = 'not_member';
    END IF;
  END IF;
  IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
    NEW.published_at := now();
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.community_posts_before_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_community_posts_before_write ON public.community_posts;
CREATE TRIGGER trg_community_posts_before_write
  BEFORE INSERT OR UPDATE ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.community_posts_before_write();

-- Drafts are their author's; an anonymous Tidbit is read through the app,
-- which leaves out who wrote it. Admins keep their own read policy.
DROP POLICY IF EXISTS community_posts_select ON public.community_posts;
CREATE POLICY community_posts_select ON public.community_posts
  FOR SELECT USING (is_deleted = FALSE AND (author_id = auth.uid() OR (status = 'published' AND is_anonymous = FALSE)));

-- Posts and answers are written only by the app's routes, which check who may,
-- filter the words and save. A moderator still locks a post as themselves.
REVOKE INSERT, UPDATE, DELETE ON public.community_posts FROM anon, authenticated;
GRANT UPDATE (is_locked, locked_reason, locked_by, locked_at) ON public.community_posts TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.community_answers FROM anon, authenticated;

ALTER TABLE public.community_answers
  ADD COLUMN IF NOT EXISTS auto_flag TEXT,
  ADD COLUMN IF NOT EXISTS auto_flag_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'community_answers_auto_flag_check') THEN
    ALTER TABLE public.community_answers ADD CONSTRAINT community_answers_auto_flag_check CHECK (
      (auto_flag IS NULL OR auto_flag = 'review') AND (auto_flag_reason IS NULL OR char_length(auto_flag_reason) <= 300));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS community_answers_flagged_idx ON public.community_answers (auto_flag) WHERE auto_flag IS NOT NULL;

-- 3. Bites and Well-Dones ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_post_reads (
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_post_reads_user_idx ON public.community_post_reads (user_id, read_at DESC);

ALTER TABLE public.community_post_reads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_post_reads_own ON public.community_post_reads;
CREATE POLICY community_post_reads_own ON public.community_post_reads FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.community_post_reads FROM anon, authenticated;
GRANT SELECT ON public.community_post_reads TO authenticated;

COMMENT ON TABLE public.community_post_reads IS
  'Bites: a Tidbit someone read to the end (STEP 83). Recorded by the app; people see their own.';

CREATE TABLE IF NOT EXISTS public.community_post_ratings (
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_post_ratings_user_idx ON public.community_post_ratings (user_id, updated_at DESC);

ALTER TABLE public.community_post_ratings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_post_ratings_own ON public.community_post_ratings;
CREATE POLICY community_post_ratings_own ON public.community_post_ratings FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.community_post_ratings FROM anon, authenticated;
GRANT SELECT ON public.community_post_ratings TO authenticated;

COMMENT ON TABLE public.community_post_ratings IS
  'Well-Dones: a Tidbit someone rated, 1 to 5 (STEP 83). Recorded by the app; never your own Tidbit; people see their own ("Previous Well-Dones").';

CREATE OR REPLACE FUNCTION public.community_post_rating_check()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.community_posts p
     WHERE p.id = NEW.post_id AND p.kind = 'tidbit' AND p.status = 'published' AND p.is_deleted = FALSE AND p.author_id <> NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Only someone else''s published Tidbit' USING ERRCODE = 'P0001', HINT = 'not_rateable';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.community_post_counts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p UUID := coalesce(NEW.post_id, OLD.post_id);
BEGIN
  IF TG_TABLE_NAME = 'community_post_ratings' THEN
    UPDATE public.community_posts
       SET well_done_count = (SELECT count(*) FROM public.community_post_ratings r WHERE r.post_id = p),
           well_done_sum = (SELECT coalesce(sum(rating), 0) FROM public.community_post_ratings r WHERE r.post_id = p)
     WHERE id = p;
  ELSIF TG_TABLE_NAME = 'community_post_reads' THEN
    UPDATE public.community_posts SET bite_count = (SELECT count(*) FROM public.community_post_reads r WHERE r.post_id = p) WHERE id = p;
  ELSE
    UPDATE public.community_posts SET item_count = (SELECT count(*) FROM public.community_post_items i WHERE i.post_id = p) WHERE id = p;
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.community_post_rating_check() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.community_post_counts() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_community_post_rating_check ON public.community_post_ratings;
CREATE TRIGGER trg_community_post_rating_check
  BEFORE INSERT OR UPDATE ON public.community_post_ratings
  FOR EACH ROW EXECUTE FUNCTION public.community_post_rating_check();
DROP TRIGGER IF EXISTS trg_community_post_rating_counts ON public.community_post_ratings;
CREATE TRIGGER trg_community_post_rating_counts
  AFTER INSERT OR UPDATE OR DELETE ON public.community_post_ratings
  FOR EACH ROW EXECUTE FUNCTION public.community_post_counts();
DROP TRIGGER IF EXISTS trg_community_post_read_counts ON public.community_post_reads;
CREATE TRIGGER trg_community_post_read_counts
  AFTER INSERT OR DELETE ON public.community_post_reads
  FOR EACH ROW EXECUTE FUNCTION public.community_post_counts();

-- 4. Integrated Resources ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_post_items (
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('resource', 'product')),
  item_id UUID NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, item_kind, item_id)
);

ALTER TABLE public.community_post_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_post_items_read ON public.community_post_items;
-- Seen with a post you can see (the posts rule applies inside).
CREATE POLICY community_post_items_read ON public.community_post_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.community_posts p WHERE p.id = post_id));
REVOKE ALL ON public.community_post_items FROM anon, authenticated;
GRANT SELECT ON public.community_post_items TO anon, authenticated;

COMMENT ON TABLE public.community_post_items IS
  'Integrated Resources: the services and products a Tidbit mentions, shown at its end (STEP 83). Saved by the app.';

DROP TRIGGER IF EXISTS trg_community_post_item_counts ON public.community_post_items;
CREATE TRIGGER trg_community_post_item_counts
  AFTER INSERT OR DELETE ON public.community_post_items
  FOR EACH ROW EXECUTE FUNCTION public.community_post_counts();

-- 5. The community rules ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_rules_acceptances (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.community_rules_acceptances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS community_rules_acceptances_own ON public.community_rules_acceptances;
CREATE POLICY community_rules_acceptances_own ON public.community_rules_acceptances FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.community_rules_acceptances FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.community_rules_acceptances TO authenticated;

COMMENT ON TABLE public.community_rules_acceptances IS
  'When someone read and agreed to the community rules (STEP 83): shown once, before a first post, answer or rating; again when the rules change (version).';

-- 6. Wait times -----------------------------------------------------------------------------
ALTER TABLE public.ratings ADD COLUMN IF NOT EXISTS wait_bucket TEXT;
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS wait_stated TEXT,
  ADD COLUMN IF NOT EXISTS wait_stated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wait_reported TEXT,
  ADD COLUMN IF NOT EXISTS wait_reports INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ratings_wait_bucket_check') THEN
    ALTER TABLE public.ratings ADD CONSTRAINT ratings_wait_bucket_check CHECK (
      wait_bucket IS NULL OR wait_bucket IN ('no_wait', 'under_1_month', '1_3_months', '3_6_months', '6_12_months', 'over_1_year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resources_wait_check') THEN
    ALTER TABLE public.resources ADD CONSTRAINT resources_wait_check CHECK (
      (wait_stated IS NULL OR wait_stated IN ('no_wait', 'under_1_month', '1_3_months', '3_6_months', '6_12_months', 'over_1_year'))
      AND (wait_reported IS NULL OR wait_reported IN ('no_wait', 'under_1_month', '1_3_months', '3_6_months', '6_12_months', 'over_1_year')));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS resources_wait_idx ON public.resources (wait_reported, wait_stated) WHERE wait_reported IS NOT NULL OR wait_stated IS NOT NULL;

COMMENT ON COLUMN public.ratings.wait_bucket IS 'How long the rater waited from first contact to the service starting (optional; STEP 83).';
COMMENT ON COLUMN public.resources.wait_stated IS 'The wait the service itself states, from its Resource Account; wait_stated_at says when (STEP 83).';
COMMENT ON COLUMN public.resources.wait_reported IS 'The middle answer of the last two years'' ratings that said how long they waited; wait_reports how many (STEP 83).';

-- The middle of what raters said, over the last two years.
CREATE OR REPLACE FUNCTION public.resource_wait_from_ratings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r UUID := coalesce(NEW.resource_id, OLD.resource_id);
  order_of TEXT[] := ARRAY['no_wait', 'under_1_month', '1_3_months', '3_6_months', '6_12_months', 'over_1_year'];
  answers INTEGER[];
  n INTEGER;
BEGIN
  SELECT array_agg(array_position(order_of, rt.wait_bucket) ORDER BY array_position(order_of, rt.wait_bucket))
    INTO answers
    FROM public.ratings rt
   WHERE rt.resource_id = r AND rt.wait_bucket IS NOT NULL AND rt.created_at > now() - interval '2 years';
  n := coalesce(array_length(answers, 1), 0);
  UPDATE public.resources
     SET wait_reported = CASE WHEN n = 0 THEN NULL ELSE order_of[answers[(n + 1) / 2]] END,
         wait_reports = n
   WHERE id = r;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.resource_wait_from_ratings() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_resource_wait_from_ratings ON public.ratings;
CREATE TRIGGER trg_resource_wait_from_ratings
  AFTER INSERT OR DELETE OR UPDATE OF wait_bucket ON public.ratings
  FOR EACH ROW EXECUTE FUNCTION public.resource_wait_from_ratings();

CREATE OR REPLACE FUNCTION public.resource_wait_stated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.wait_stated IS DISTINCT FROM OLD.wait_stated THEN
    NEW.wait_stated_at := CASE WHEN NEW.wait_stated IS NULL THEN NULL ELSE now() END;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.resource_wait_stated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_resource_wait_stated_at ON public.resources;
CREATE TRIGGER trg_resource_wait_stated_at
  BEFORE UPDATE OF wait_stated ON public.resources
  FOR EACH ROW EXECUTE FUNCTION public.resource_wait_stated_at();

-- 7. Sponsored listings in more places, paid by the click -------------------------------
ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS placements TEXT[] NOT NULL DEFAULT '{search}',
  ADD COLUMN IF NOT EXISTS bid_cents INTEGER,
  ADD COLUMN IF NOT EXISTS budget_cents INTEGER,
  ADD COLUMN IF NOT EXISTS spent_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS impressions INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS clicks INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_placements_check') THEN
    ALTER TABLE public.promotions ADD CONSTRAINT promotions_placements_check CHECK (
      placements <@ ARRAY['search', 'tidbits', 'paths']::TEXT[] AND cardinality(placements) >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promotions_money_check') THEN
    ALTER TABLE public.promotions ADD CONSTRAINT promotions_money_check CHECK (
      (bid_cents IS NULL OR bid_cents BETWEEN 5 AND 2000)
      AND (budget_cents IS NULL OR budget_cents BETWEEN 500 AND 1000000)
      AND spent_cents >= 0 AND impressions >= 0 AND clicks >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS promotions_checkout_once ON public.promotions (stripe_checkout_session_id) WHERE stripe_checkout_session_id IS NOT NULL;

COMMENT ON COLUMN public.promotions.placements IS 'Where it may show: search, tidbits (beside a Tidbit on its topic), paths (one of three suggestions in the app) (STEP 83).';
COMMENT ON COLUMN public.promotions.budget_cents IS 'What the owner paid (Stripe): it stops when spent_cents reaches it. Null: arranged with the team, no budget (STEP 83).';

-- An owner edits their words, places and dates; the money and the counts are the server's.
CREATE OR REPLACE FUNCTION public.promotions_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.budget_cents := NULL; NEW.spent_cents := 0; NEW.impressions := 0; NEW.clicks := 0;
      NEW.paid_at := NULL; NEW.stripe_checkout_session_id := NULL;
    ELSE
      NEW.budget_cents := OLD.budget_cents; NEW.spent_cents := OLD.spent_cents; NEW.impressions := OLD.impressions;
      NEW.clicks := OLD.clicks; NEW.paid_at := OLD.paid_at; NEW.stripe_checkout_session_id := OLD.stripe_checkout_session_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.promotions_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_promotions_guard ON public.promotions;
CREATE TRIGGER trg_promotions_guard
  BEFORE INSERT OR UPDATE ON public.promotions
  FOR EACH ROW EXECUTE FUNCTION public.promotions_guard();

CREATE TABLE IF NOT EXISTS public.promotion_events (
  promotion_id UUID NOT NULL REFERENCES public.promotions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('impression', 'click')),
  viewer_key TEXT NOT NULL CHECK (char_length(viewer_key) BETWEEN 8 AND 128),
  day DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Toronto')::date),
  placement TEXT NOT NULL CHECK (placement IN ('search', 'tidbits', 'paths')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (promotion_id, kind, viewer_key, day)
);

ALTER TABLE public.promotion_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promotion_events FROM anon, authenticated;

COMMENT ON TABLE public.promotion_events IS
  'A sponsored listing seen or clicked, once a day per person (a scrambled key, never who), for its counts and its cost (STEP 83). Written only through promotion_record().';

-- Count a view or a click once a day per person, only for a promotion that is
-- showing, in a place it asked for (a click, only after a view). A click costs the bid, never more than
-- what is left of the budget, and a sponsored listing whose budget is spent ends.
CREATE OR REPLACE FUNCTION public.promotion_record(p_promotion UUID, p_kind TEXT, p_viewer_key TEXT, p_placement TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  added INTEGER;
  pr public.promotions%ROWTYPE;
BEGIN
  SELECT * INTO pr FROM public.promotions WHERE id = p_promotion FOR UPDATE;
  IF NOT FOUND OR pr.status <> 'active' OR NOT (p_placement = ANY (pr.placements)) THEN
    RETURN jsonb_build_object('counted', false);
  END IF;
  -- A click counts only from someone counted seeing it that day.
  IF p_kind = 'click' AND NOT EXISTS (
    SELECT 1 FROM public.promotion_events e
     WHERE e.promotion_id = p_promotion AND e.kind = 'impression' AND e.viewer_key = p_viewer_key
       AND e.day = (now() AT TIME ZONE 'America/Toronto')::date) THEN
    RETURN jsonb_build_object('counted', false);
  END IF;
  INSERT INTO public.promotion_events (promotion_id, kind, viewer_key, placement)
  VALUES (p_promotion, p_kind, p_viewer_key, p_placement)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  IF added = 0 THEN
    RETURN jsonb_build_object('counted', false);
  END IF;
  IF p_kind = 'impression' THEN
    UPDATE public.promotions SET impressions = impressions + 1 WHERE id = p_promotion;
    RETURN jsonb_build_object('counted', true, 'ended', false);
  END IF;
  UPDATE public.promotions
     SET clicks = clicks + 1,
         spent_cents = CASE WHEN budget_cents IS NULL THEN spent_cents + coalesce(bid_cents, 0)
                            ELSE least(budget_cents, spent_cents + coalesce(bid_cents, 0)) END,
         status = CASE WHEN budget_cents IS NOT NULL AND spent_cents + coalesce(bid_cents, 0) >= budget_cents THEN 'ended' ELSE status END
   WHERE id = p_promotion
   RETURNING * INTO pr;
  RETURN jsonb_build_object('counted', true, 'ended', pr.status = 'ended');
END $$;

REVOKE ALL ON FUNCTION public.promotion_record(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promotion_record(UUID, TEXT, TEXT, TEXT) TO service_role;


-- =====================================================================
-- STEP 84 — backend/database/migrations/2026_trusted_adults.sql
-- =====================================================================
-- =====================================================================
-- Trusted adults approve a teen's account (STEP 84)
--
-- The team's note, October 2026: "Have trusted legal adult who HAS AN
-- ACCOUNT be able to sign in, review info, and approve account. We need to
-- add this as a paid feature."
--
-- Until now a parent or legal guardian could add a child from their own
-- account (STEP 06's guardianships, app/api/family/children), and someone
-- under 18 who tried to sign up was turned away. With this, a teen can ask a
-- trusted adult instead: the account is made locked, the adult (who must
-- already have an adult account) signs in, reviews it and approves or
-- declines. Approving links them as STEP 06's guardianship does and unlocks
-- the account. It is used only once the team turns it on
-- (NEXT_PUBLIC_TEEN_REQUESTS); when paid plans are on, approving is part of
-- one.
--
-- Requests are read by the teen and the adult they asked, and written only
-- by the server, which checks ages and the adult's answers.
--
-- Run after STEP 83. Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.guardian_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  adult_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  relationship TEXT CHECK (relationship IS NULL OR relationship IN ('parent', 'legal_guardian')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  CHECK (child_id <> adult_id),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK (status <> 'approved' OR relationship IS NOT NULL)
);

-- One open or settled request per teen: a new one replaces a declined one.
CREATE UNIQUE INDEX IF NOT EXISTS guardian_requests_one_per_child ON public.guardian_requests (child_id);
CREATE INDEX IF NOT EXISTS guardian_requests_adult_idx ON public.guardian_requests (adult_id, status);

ALTER TABLE public.guardian_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS guardian_requests_read_own ON public.guardian_requests;
CREATE POLICY guardian_requests_read_own ON public.guardian_requests
  FOR SELECT TO authenticated USING (auth.uid() = child_id OR auth.uid() = adult_id);
REVOKE ALL ON public.guardian_requests FROM anon, authenticated;
GRANT SELECT ON public.guardian_requests TO authenticated;

COMMENT ON TABLE public.guardian_requests IS
  'A teen asking a trusted adult to approve their account (STEP 84): the teen and that adult can read it; the server writes it after checking ages and the adult''s answers.';


-- =====================================================================
-- STEP 85 — backend/database/migrations/2026_path_market_models.sql
-- =====================================================================
-- =====================================================================
-- The Path Market's models and filters (STEP 85)
--
-- The team's notes, October 2026, on the Path Market:
--   * "reorganized using the same filters as is in the ResourceHub ... make
--     the first category the 'Path Categories' (Education, Career,
--     Relationships, Health & Wellness, and Norms) [and] a new dropdown layer
--     [of] specialized categories for each life category ... 'Entrepreneurship'
--     and 'Medicine & Science' should both be under Career, 'Medicine &
--     Science' should also be under Education, Veganism should be under
--     Health". path_categories.life_areas says which life categories each
--     specialised category is under (education, career, relationships,
--     health, barrier = Norms); one can be under several.
--   * "Change title of 'Entrepreneurship & ADHD/Neurodivergence' to
--     'Entrepreneurship & Neurodivergence'".
--   * "Each path in the path market [is] given ... associated life category
--     labels, associated Norm labels (ex. Model Jet should have ADHD, OCD,
--     Depression, and Self-Diagnosed), individual races within it, and
--     associated people ... contributors & a short description". On
--     path_models: category_keys, norms (ResourceHub's norm ids, as
--     lib/norms/taxonomy.ts), connection_types (ResourceHub's "Connection Type
--     to Norm", e.g. self_diagnosed), races ([{name, area, milestones[]}]),
--     people ([{role, note}]: roles, not names) and contributors. A path can
--     be one race and no people.
--   * Model Jet goes under Entrepreneurship & Neurodivergence with those
--     labels. Its status is unchanged: it stays a draft until Odosa reviews it.
--
-- "No invented curricula for Recovery/Public Health/Entrepreneurship": this
-- adds labels and structure only, no races or steps for any of them. Nothing
-- is deleted.
--
-- Run after STEP 84. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Which life categories each specialised category is under.
ALTER TABLE public.path_categories
  ADD COLUMN IF NOT EXISTS life_areas TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.path_categories DROP CONSTRAINT IF EXISTS path_categories_life_areas_known;
ALTER TABLE public.path_categories ADD CONSTRAINT path_categories_life_areas_known
  CHECK (life_areas <@ ARRAY['education', 'career', 'relationships', 'health', 'barrier']::TEXT[]);

COMMENT ON COLUMN public.path_categories.life_areas IS
  'The Path Market''s life categories this one is under (education, career, relationships, health, barrier = Norms); it can be under several (STEP 85).';

-- Set only where nobody has set them yet, so later edits in the table stay.
UPDATE public.path_categories AS c SET life_areas = v.areas
FROM (VALUES
  ('med-sci',          ARRAY['education', 'career']),
  ('living',           ARRAY['barrier', 'health']),
  ('career',           ARRAY['career']),
  ('education',        ARRAY['education']),
  ('health',           ARRAY['health']),
  ('relationships',    ARRAY['relationships']),
  ('creative',         ARRAY['career', 'relationships']),
  ('travel',           ARRAY['barrier']),
  ('adulting',         ARRAY['barrier']),
  ('recovery',         ARRAY['health']),
  ('nutrition',        ARRAY['health']),
  ('veganism',         ARRAY['health']),
  ('entrepreneurship', ARRAY['career', 'barrier']),
  ('public-health',    ARRAY['education', 'career'])
) AS v(key, areas)
WHERE c.key = v.key AND c.life_areas = '{}';

-- 2. The new name.
UPDATE public.path_categories
SET title = 'Entrepreneurship & Neurodivergence'
WHERE key = 'entrepreneurship' AND title = 'Entrepreneurship & ADHD/Neurodivergence';

-- 3. What a path model carries.
ALTER TABLE public.path_models
  ADD COLUMN IF NOT EXISTS category_keys    TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS norms            TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS connection_types TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS races            JSONB  NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS people           JSONB  NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS contributors     TEXT[] NOT NULL DEFAULT '{}';

-- Kept small: anyone signed in can submit a model (it waits for review).
ALTER TABLE public.path_models DROP CONSTRAINT IF EXISTS path_models_labels_size;
ALTER TABLE public.path_models ADD CONSTRAINT path_models_labels_size CHECK (
  coalesce(array_length(category_keys, 1), 0) <= 6
  AND coalesce(array_length(norms, 1), 0) <= 12
  AND coalesce(array_length(connection_types, 1), 0) <= 6
  AND coalesce(array_length(contributors, 1), 0) <= 6
);
ALTER TABLE public.path_models DROP CONSTRAINT IF EXISTS path_models_races_shape;
ALTER TABLE public.path_models ADD CONSTRAINT path_models_races_shape CHECK (
  jsonb_typeof(races) = 'array' AND jsonb_array_length(races) <= 8 AND octet_length(races::TEXT) <= 20000
);
ALTER TABLE public.path_models DROP CONSTRAINT IF EXISTS path_models_people_shape;
ALTER TABLE public.path_models ADD CONSTRAINT path_models_people_shape CHECK (
  jsonb_typeof(people) = 'array' AND jsonb_array_length(people) <= 10 AND octet_length(people::TEXT) <= 4000
);

CREATE INDEX IF NOT EXISTS path_models_category_keys_idx ON public.path_models USING GIN (category_keys);
CREATE INDEX IF NOT EXISTS path_models_norms_idx ON public.path_models USING GIN (norms);

COMMENT ON COLUMN public.path_models.category_keys IS 'The specialised categories (path_categories.key) this model is under; category_key is the first (STEP 85).';
COMMENT ON COLUMN public.path_models.norms IS 'Norms this path was lived with, as ResourceHub''s norm ids (lib/norms/taxonomy.ts), e.g. adhd (STEP 85).';
COMMENT ON COLUMN public.path_models.connection_types IS 'ResourceHub''s "Connection Type to Norm" ids (lib/filters/taxonomy.ts), e.g. self_diagnosed (STEP 85).';
COMMENT ON COLUMN public.path_models.races IS 'The races in this path: [{name, area, milestones: [text]}]. Empty: its seed_goals are its races, with no steps yet (STEP 85).';
COMMENT ON COLUMN public.path_models.people IS 'People on this path, by role: [{role, note}]. Never names (STEP 85).';
COMMENT ON COLUMN public.path_models.contributors IS 'Who contributed to this model, as they want to be credited (STEP 85).';

-- Models from before: their one category, and their one contributor.
UPDATE public.path_models SET category_keys = ARRAY[category_key]
WHERE category_keys = '{}' AND category_key IS NOT NULL;
UPDATE public.path_models SET contributors = ARRAY[btrim(split_part(contributor, '(', 1))]
WHERE contributors = '{}' AND coalesce(btrim(split_part(contributor, '(', 1)), '') <> '';

-- 4. Model Jet: under Entrepreneurship & Neurodivergence, with its labels.
UPDATE public.path_models
SET category_key = 'entrepreneurship',
    category_keys = ARRAY['entrepreneurship'],
    norms = ARRAY['adhd', 'ocd', 'depression'],
    connection_types = ARRAY['self_diagnosed'],
    contributors = ARRAY['Odosa']
WHERE name = 'Model Jet' AND category_key IN ('recovery', 'entrepreneurship');


-- =====================================================================
-- STEP 86 — backend/database/migrations/2026_resourcehub_round.sql
-- =====================================================================
-- =====================================================================
-- The ResourceHub round (STEP 86)
--
-- The team's notes, October 2026:
--   1. "Add some Tidbits, with the author as Autinerary ... taken right from
--      our own Learning info ... Each individual page should be a separate
--      Tidbit". Those pages run to 1,100-1,700 words, over a Tadbit's 1,000.
--      A third length, 'guide', up to 3,000 words, is for the team's own
--      pages only (byline 'autinerary', which only the server sets).
--   2. Commentaries by source, with Facebook under Videos as well as under
--      Social Media Posts: source_type gains 'facebook_video'.
--   3. "Categories in My Resources should be 2 layered; Layer 1 as Service,
--      Post or Store Item": saved_items holds the shop items and Tidbits a
--      person keeps in My Resources (services stay in saved_resources).
--   4. "Add new category beside services, shop & tidbits: Visuals. People
--      can add their real art here. No to AI-generated art or visuals":
--      visuals, each with the artist's two statements (made by them, not by
--      AI), shown once the team approves it.
--   5. "For any service or product added, add their email to a list so that
--      we can contact them": products.contact_email, the maker's or seller's
--      published email (services keep theirs in contact_info).
--
-- Nothing is deleted. Run after STEP 85. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Guides: the team's long pages as Tidbits.
ALTER TABLE public.community_posts DROP CONSTRAINT IF EXISTS community_posts_length_type_check;
ALTER TABLE public.community_posts ADD CONSTRAINT community_posts_length_type_check CHECK (
  (kind = 'tidbit' AND coalesce(length_type, '') IN ('tidbit', 'tadbit', 'guide')) OR (kind = 'question' AND length_type IS NULL));

CREATE OR REPLACE FUNCTION public.community_posts_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  lim INTEGER;
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.bite_count := 0; NEW.well_done_count := 0; NEW.well_done_sum := 0; NEW.item_count := 0;
      NEW.byline := NULL; NEW.auto_flag := NULL; NEW.auto_flag_reason := NULL; NEW.published_at := NULL;
    ELSE
      NEW.bite_count := OLD.bite_count; NEW.well_done_count := OLD.well_done_count; NEW.well_done_sum := OLD.well_done_sum;
      NEW.item_count := OLD.item_count; NEW.byline := OLD.byline; NEW.auto_flag := OLD.auto_flag;
      NEW.auto_flag_reason := OLD.auto_flag_reason; NEW.published_at := OLD.published_at;
    END IF;
  END IF;
  -- A guide is the team's (STEP 86): only a post with the Autinerary byline,
  -- which nobody but the server can set, may be one.
  IF NEW.length_type = 'guide' AND NEW.byline IS DISTINCT FROM 'autinerary' THEN
    RAISE EXCEPTION 'Guides are written by the Autinerary team' USING ERRCODE = 'P0001', HINT = 'guide_team_only';
  END IF;
  NEW.word_count := CASE WHEN btrim(coalesce(NEW.body_markdown, '')) = '' THEN 0
                         ELSE coalesce(array_length(regexp_split_to_array(btrim(NEW.body_markdown), '\s+'), 1), 0) END;
  -- Checked when a Tidbit is written or published, not when its counts change
  -- (a Well-Done must still count after its author leaves the group).
  IF NEW.kind = 'tidbit' AND NEW.status = 'published' AND (
    TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.body_markdown IS DISTINCT FROM NEW.body_markdown
    OR OLD.length_type IS DISTINCT FROM NEW.length_type OR OLD.group_id IS DISTINCT FROM NEW.group_id
  ) THEN
    lim := CASE NEW.length_type WHEN 'tadbit' THEN 1000 WHEN 'guide' THEN 3000 ELSE 500 END;
    IF NEW.word_count > lim THEN
      RAISE EXCEPTION 'Keep it short and sweet: at most % words', lim USING ERRCODE = 'P0001', HINT = 'too_long';
    END IF;
    IF NEW.byline IS NULL AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.group_id IS DISTINCT FROM NEW.group_id)
       AND NOT EXISTS (SELECT 1 FROM public.community_group_members m WHERE m.group_id = NEW.group_id AND m.user_id = NEW.author_id) THEN
      RAISE EXCEPTION 'Join the group first' USING ERRCODE = 'P0001', HINT = 'not_member';
    END IF;
  END IF;
  IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
    NEW.published_at := now();
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.community_posts_before_write() FROM PUBLIC, anon, authenticated;

-- 2. Facebook videos, apart from Facebook posts.
ALTER TABLE public.resources DROP CONSTRAINT IF EXISTS resources_source_type_check;
ALTER TABLE public.resources ADD CONSTRAINT resources_source_type_check
  CHECK (source_type IS NULL OR source_type IN (
    'news',
    'reddit', 'twitter', 'facebook',
    'youtube', 'tiktok', 'instagram', 'facebook_video',
    'tidbits',
    'openstreetmap', 'open_data', 'operator',
    'other'
  ));

-- 3. Shop items and Tidbits kept in My Resources.
CREATE TABLE IF NOT EXISTS public.saved_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_kind  TEXT NOT NULL CHECK (item_kind IN ('product', 'post')),
  item_id    UUID NOT NULL,
  status     TEXT NOT NULL DEFAULT 'wishlist' CHECK (status IN ('wishlist', 'current', 'past')),
  notes      TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, item_kind, item_id)
);

CREATE INDEX IF NOT EXISTS saved_items_user_idx ON public.saved_items (user_id, item_kind, status);

ALTER TABLE public.saved_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_items_own ON public.saved_items;
CREATE POLICY saved_items_own ON public.saved_items
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.saved_items FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_items TO authenticated;

COMMENT ON TABLE public.saved_items IS
  'Shop items (products) and Tidbits (community_posts) a person keeps in My Resources: wishlist, using, used. Services stay in saved_resources (STEP 86).';

-- 4. Visuals: real art, by the people who made it.
CREATE TABLE IF NOT EXISTS public.visuals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artist_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 120),
  description TEXT CHECK (description IS NULL OR length(description) <= 1000),
  alt_text    TEXT NOT NULL CHECK (length(btrim(alt_text)) BETWEEN 5 AND 400),
  image_url   TEXT NOT NULL CHECK (image_url ~ '^https://'),
  medium      TEXT CHECK (medium IS NULL OR length(medium) <= 80),
  credit      TEXT CHECK (credit IS NULL OR length(credit) <= 80),
  norms       TEXT[] NOT NULL DEFAULT '{}' CHECK (coalesce(array_length(norms, 1), 0) <= 12),
  -- The artist's two statements. A row without both can't exist.
  made_by_me  BOOLEAN NOT NULL CHECK (made_by_me),
  not_ai      BOOLEAN NOT NULL CHECK (not_ai),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS visuals_status_idx ON public.visuals (status, created_at DESC);
CREATE INDEX IF NOT EXISTS visuals_artist_idx ON public.visuals (artist_id);

ALTER TABLE public.visuals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS visuals_read_approved ON public.visuals;
CREATE POLICY visuals_read_approved ON public.visuals
  FOR SELECT USING (status = 'approved');

DROP POLICY IF EXISTS visuals_read_own ON public.visuals;
CREATE POLICY visuals_read_own ON public.visuals
  FOR SELECT TO authenticated USING (artist_id = auth.uid());

DROP POLICY IF EXISTS visuals_read_admin ON public.visuals;
CREATE POLICY visuals_read_admin ON public.visuals
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS visuals_insert_own ON public.visuals;
CREATE POLICY visuals_insert_own ON public.visuals
  FOR INSERT TO authenticated
  WITH CHECK (artist_id = auth.uid() AND status = 'pending' AND reviewed_at IS NULL);

DROP POLICY IF EXISTS visuals_review_admin ON public.visuals;
CREATE POLICY visuals_review_admin ON public.visuals
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

REVOKE ALL ON public.visuals FROM anon, authenticated;
GRANT SELECT ON public.visuals TO anon, authenticated;
GRANT INSERT ON public.visuals TO authenticated;
-- Admins change the decision only, through the policy above.
GRANT UPDATE (status, reviewed_at) ON public.visuals TO authenticated;

COMMENT ON TABLE public.visuals IS
  'Real art shared on ResourceHub''s Visuals page: never AI-generated (the artist says so, and a check reads the file). Shown once the team approves it (STEP 86).';

-- 5. A maker's or seller's published email, for the team's contact list.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS contact_email TEXT;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_contact_email_shape;
ALTER TABLE public.products ADD CONSTRAINT products_contact_email_shape
  CHECK (contact_email IS NULL OR contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

COMMENT ON COLUMN public.products.contact_email IS
  'The maker''s or seller''s published contact email, for the team''s outreach list (STEP 86).';


-- =====================================================================
-- STEP 87 — backend/database/migrations/2026_hare_world_social.sql
-- =====================================================================
-- =====================================================================
-- Hare World Social, and Hare World's people features finished (STEP 87)
--
-- The team's notes, October 2026:
--   1. "Hare World Social": at the end of each task and milestone, a photo
--      or video and a caption (or one of them) to remember it by, the
--      mess-ups and the beginning that led to the end; a "Memories" profile
--      with all of them; and a "Reels"/posts feed of the most-cheered ones.
--      moments, moment_cheers and moment_reports, and a private bucket,
--      "moments", for the photos and videos. A moment is private unless its
--      author shares it: with their people at once, or with everyone in Hare
--      World after the team looks at it. People under 18 (a guardian's
--      Family account) keep theirs private.
--   2. "Stop a task and write a message to your future self", and the
--      Journal's "Quick Note to Self": future_notes, each person's own.
--   3. Hare World's "Share / Restrict / Private" and "Rival Notifs / Watch
--      Tasks", per person: on each connection, what each side shares with
--      the other (everything: path, calendar and progress; progress only;
--      or nothing) and whether each side watches the other's progress.
--      journey_visible() reads it, and the rules that let your people read
--      your path, calendar and progress now ask it.
--   4. Relationships (matching), which never worked: only people who opt in,
--      and only what they choose to show (what they're looking for, the
--      areas of life they're working on, a short note), are suggested to
--      each other. A match is a friend request, which the other accepts or
--      not. match_profiles, match_passes and match_candidates().
--   5. Collab Groups: the rule that let you see who is in your groups asked
--      the same table again (Postgres stops that as infinite recursion);
--      is_collab_member() answers it instead.
--
-- Nothing is deleted. Run after STEP 86. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. What each person shares with each of their people -------------------
ALTER TABLE public.social_connections
  ADD COLUMN IF NOT EXISTS owner_shares   TEXT    NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS target_shares  TEXT    NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS owner_watches  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS target_watches BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.social_connections DROP CONSTRAINT IF EXISTS social_connections_shares_check;
ALTER TABLE public.social_connections ADD CONSTRAINT social_connections_shares_check
  CHECK (owner_shares IN ('all', 'progress', 'none') AND target_shares IN ('all', 'progress', 'none'));

COMMENT ON COLUMN public.social_connections.owner_shares IS
  'What the owner lets the other person see: all (path, calendar, progress), progress (progress and moments only) or none (STEP 87).';
COMMENT ON COLUMN public.social_connections.target_shares IS
  'What the other person (target) lets the owner see: all, progress or none (STEP 87).';
COMMENT ON COLUMN public.social_connections.owner_watches IS
  'The owner gets a notification when the other person finishes a milestone (STEP 87).';
COMMENT ON COLUMN public.social_connections.target_watches IS
  'The other person (target) gets a notification when the owner finishes a milestone (STEP 87).';

-- Each side sets only its own side.
CREATE OR REPLACE FUNCTION public.guard_connection_sharing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Asking someone never decides what they share or watch.
    NEW.target_shares := 'all';
    NEW.target_watches := FALSE;
    RETURN NEW;
  END IF;
  IF me = OLD.owner_id AND (NEW.target_shares IS DISTINCT FROM OLD.target_shares OR NEW.target_watches IS DISTINCT FROM OLD.target_watches) THEN
    RAISE EXCEPTION 'That is the other person''s choice' USING ERRCODE = 'P0001', HINT = 'not_yours';
  END IF;
  IF me = OLD.target_user_id AND (NEW.owner_shares IS DISTINCT FROM OLD.owner_shares OR NEW.owner_watches IS DISTINCT FROM OLD.owner_watches) THEN
    RAISE EXCEPTION 'That is the other person''s choice' USING ERRCODE = 'P0001', HINT = 'not_yours';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_connection_sharing ON public.social_connections;
CREATE TRIGGER trg_guard_connection_sharing
  BEFORE INSERT OR UPDATE ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.guard_connection_sharing();

REVOKE ALL ON FUNCTION public.guard_connection_sharing() FROM PUBLIC, anon, authenticated;

-- Whether the signed-in person may see p_owner's journey: 'all' for their
-- path and calendar, 'progress' for their progress and moments. Connected,
-- and every connection between them allows it.
CREATE OR REPLACE FUNCTION public.journey_visible(p_owner UUID, p_need TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
           SELECT 1 FROM public.social_connections sc
            WHERE sc.status IN ('connected', 'matched')
              AND ((sc.owner_id = p_owner AND sc.target_user_id = auth.uid())
                OR (sc.target_user_id = p_owner AND sc.owner_id = auth.uid()))
         )
     AND NOT EXISTS (
           SELECT 1 FROM public.social_connections sc
            WHERE sc.status IN ('connected', 'matched')
              AND (
                    (sc.owner_id = p_owner AND sc.target_user_id = auth.uid()
                      AND NOT (sc.owner_shares = 'all' OR (p_need = 'progress' AND sc.owner_shares = 'progress')))
                 OR (sc.target_user_id = p_owner AND sc.owner_id = auth.uid()
                      AND NOT (sc.target_shares = 'all' OR (p_need = 'progress' AND sc.target_shares = 'progress')))
                  )
         )
$$;

REVOKE ALL ON FUNCTION public.journey_visible(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.journey_visible(UUID, TEXT) TO authenticated;

-- Your people read your path and calendar when you share everything with
-- them, and your progress unless you share nothing.
DROP POLICY IF EXISTS "Friends can read connected path" ON public.user_paths;
CREATE POLICY "Friends can read connected path" ON public.user_paths
  FOR SELECT USING (public.journey_visible(user_id, 'all'));

DROP POLICY IF EXISTS "Friends can read connected calendar" ON public.calendar_tasks;
CREATE POLICY "Friends can read connected calendar" ON public.calendar_tasks
  FOR SELECT USING (public.journey_visible(user_id, 'all'));

DROP POLICY IF EXISTS "Friends can read connected progress" ON public.race_progress;
CREATE POLICY "Friends can read connected progress" ON public.race_progress
  FOR SELECT USING (public.journey_visible(user_id, 'progress'));

-- Set your own side of a connection.
CREATE OR REPLACE FUNCTION public.set_connection_sharing(p_connection UUID, p_shares TEXT DEFAULT NULL, p_watch BOOLEAN DEFAULT NULL)
RETURNS TABLE (shares TEXT, watching BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  r public.social_connections;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = 'P0001', HINT = 'sign_in';
  END IF;
  IF p_shares IS NOT NULL AND p_shares NOT IN ('all', 'progress', 'none') THEN
    RAISE EXCEPTION 'Everything, progress only or nothing' USING ERRCODE = 'P0001', HINT = 'bad_share';
  END IF;
  SELECT * INTO r FROM public.social_connections WHERE id = p_connection;
  IF NOT FOUND OR (r.owner_id IS DISTINCT FROM me AND r.target_user_id IS DISTINCT FROM me) THEN
    RAISE EXCEPTION 'That connection couldn''t be found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  IF r.owner_id = me THEN
    UPDATE public.social_connections
       SET owner_shares = coalesce(p_shares, owner_shares), owner_watches = coalesce(p_watch, owner_watches)
     WHERE id = p_connection
    RETURNING owner_shares, owner_watches INTO shares, watching;
  ELSE
    UPDATE public.social_connections
       SET target_shares = coalesce(p_shares, target_shares), target_watches = coalesce(p_watch, target_watches)
     WHERE id = p_connection
    RETURNING target_shares, target_watches INTO shares, watching;
  END IF;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.set_connection_sharing(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_connection_sharing(UUID, TEXT, BOOLEAN) TO authenticated;

-- 2. Moments: Hare World Social ------------------------------------------
CREATE TABLE IF NOT EXISTS public.moments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- What it marks: the end of a task or of a milestone.
  kind          TEXT NOT NULL CHECK (kind IN ('task', 'milestone')),
  -- The task's or milestone's id in the plan, and its name as it was then.
  ref           TEXT CHECK (ref IS NULL OR length(ref) <= 200),
  title         TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  caption       TEXT CHECK (caption IS NULL OR length(caption) <= 1000),
  -- A photo or video in the "moments" bucket, always in the author's folder.
  media_path    TEXT CHECK (media_path IS NULL OR (length(media_path) <= 300 AND split_part(media_path, '/', 1) = user_id::text)),
  media_type    TEXT CHECK (media_type IS NULL OR media_type IN ('image', 'video')),
  visibility    TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'friends', 'everyone')),
  -- Shared with everyone in Hare World: shown once the team has looked.
  review_status TEXT NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'pending', 'approved', 'rejected')),
  cheer_count   INTEGER NOT NULL DEFAULT 0,
  report_count  INTEGER NOT NULL DEFAULT 0,
  hidden        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT moments_has_something CHECK (media_path IS NOT NULL OR length(btrim(coalesce(caption, ''))) > 0),
  CONSTRAINT moments_media_pair CHECK ((media_path IS NULL) = (media_type IS NULL))
);

CREATE INDEX IF NOT EXISTS moments_user_idx ON public.moments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS moments_feed_idx ON public.moments (visibility, review_status, created_at DESC) WHERE NOT hidden;

-- Whether an account is a guardian's Family account (someone under 18).
CREATE OR REPLACE FUNCTION public.is_managed_account(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
     WHERE u.id = p_user
       AND coalesce(nullif(u.raw_app_meta_data->>'managed_by_guardian', ''), nullif(u.raw_user_meta_data->>'managed_by_guardian', ''), 'false') NOT IN ('false', 'null')
  )
$$;

REVOKE ALL ON FUNCTION public.is_managed_account(UUID) FROM PUBLIC, anon, authenticated;

-- The same question about the signed-in person only, so nobody can ask it
-- about someone else.
CREATE OR REPLACE FUNCTION public.my_account_is_managed()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_managed_account(auth.uid())
$$;

REVOKE ALL ON FUNCTION public.my_account_is_managed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_is_managed() TO authenticated;

-- Runs as the caller (like community_posts_before_write), so current_user
-- tells a person's request from the server's.
CREATE OR REPLACE FUNCTION public.moments_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  admin BOOLEAN := FALSE;
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    admin := public.is_admin();
    IF NEW.visibility <> 'private' AND public.my_account_is_managed() THEN
      RAISE EXCEPTION 'Moments from a Family account stay private' USING ERRCODE = 'P0001', HINT = 'private_only';
    END IF;
    IF TG_OP = 'INSERT' THEN
      NEW.cheer_count := 0;
      NEW.report_count := 0;
      NEW.hidden := FALSE;
      NEW.review_status := CASE WHEN NEW.visibility = 'everyone' THEN 'pending' ELSE 'none' END;
    ELSE
      NEW.cheer_count := OLD.cheer_count;
      NEW.report_count := OLD.report_count;
      NEW.user_id := OLD.user_id;
      IF NOT admin THEN
        NEW.hidden := OLD.hidden;
        IF NEW.visibility <> 'everyone' THEN
          NEW.review_status := 'none';
        ELSIF OLD.visibility IS DISTINCT FROM 'everyone' OR NEW.caption IS DISTINCT FROM OLD.caption OR NEW.media_path IS DISTINCT FROM OLD.media_path THEN
          NEW.review_status := 'pending';
        ELSE
          NEW.review_status := OLD.review_status;
        END IF;
      END IF;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.moments_before_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_moments_before_write ON public.moments;
CREATE TRIGGER trg_moments_before_write
  BEFORE INSERT OR UPDATE ON public.moments
  FOR EACH ROW EXECUTE FUNCTION public.moments_before_write();

ALTER TABLE public.moments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS moments_own ON public.moments;
CREATE POLICY moments_own ON public.moments
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Your people see what you share with them (and with everyone), unless you
-- share nothing with them.
DROP POLICY IF EXISTS moments_people ON public.moments;
CREATE POLICY moments_people ON public.moments
  FOR SELECT TO authenticated
  USING (NOT hidden AND visibility IN ('friends', 'everyone') AND public.journey_visible(user_id, 'progress'));

-- Everyone in Hare World sees what is shared with everyone, once the team
-- has looked at it.
DROP POLICY IF EXISTS moments_everyone ON public.moments;
CREATE POLICY moments_everyone ON public.moments
  FOR SELECT TO authenticated
  USING (NOT hidden AND visibility = 'everyone' AND review_status = 'approved' AND NOT public.blocked_pair(user_id, auth.uid()));

DROP POLICY IF EXISTS moments_admin_read ON public.moments;
CREATE POLICY moments_admin_read ON public.moments
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS moments_admin_review ON public.moments;
CREATE POLICY moments_admin_review ON public.moments
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.moments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.moments TO authenticated;

COMMENT ON TABLE public.moments IS
  'Hare World Social: a photo or video and a caption at the end of a task or milestone. Private unless shared with your people, or with everyone once the team has looked (STEP 87).';

-- Cheers: the "likes" that make a moment trend.
CREATE TABLE IF NOT EXISTS public.moment_cheers (
  moment_id  UUID NOT NULL REFERENCES public.moments(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (moment_id, user_id)
);

CREATE INDEX IF NOT EXISTS moment_cheers_recent_idx ON public.moment_cheers (moment_id, created_at DESC);

ALTER TABLE public.moment_cheers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS moment_cheers_own_read ON public.moment_cheers;
CREATE POLICY moment_cheers_own_read ON public.moment_cheers
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- A moment you can see, and not your own.
DROP POLICY IF EXISTS moment_cheers_add ON public.moment_cheers;
CREATE POLICY moment_cheers_add ON public.moment_cheers
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.moments m WHERE m.id = moment_id AND m.user_id <> auth.uid())
  );

DROP POLICY IF EXISTS moment_cheers_remove ON public.moment_cheers;
CREATE POLICY moment_cheers_remove ON public.moment_cheers
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.moment_cheers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.moment_cheers TO authenticated;

CREATE OR REPLACE FUNCTION public.count_moment_cheers()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.moments m
     SET cheer_count = (SELECT count(*) FROM public.moment_cheers c WHERE c.moment_id = m.id)
   WHERE m.id = coalesce(NEW.moment_id, OLD.moment_id);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.count_moment_cheers() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_count_moment_cheers ON public.moment_cheers;
CREATE TRIGGER trg_count_moment_cheers
  AFTER INSERT OR DELETE ON public.moment_cheers
  FOR EACH ROW EXECUTE FUNCTION public.count_moment_cheers();

-- Reports: two from different people hide a moment until the team looks.
CREATE TABLE IF NOT EXISTS public.moment_reports (
  moment_id   UUID NOT NULL REFERENCES public.moments(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason      TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  PRIMARY KEY (moment_id, reporter_id)
);

ALTER TABLE public.moment_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS moment_reports_own ON public.moment_reports;
CREATE POLICY moment_reports_own ON public.moment_reports
  FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS moment_reports_add ON public.moment_reports;
CREATE POLICY moment_reports_add ON public.moment_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND resolved_at IS NULL
    AND EXISTS (SELECT 1 FROM public.moments m WHERE m.id = moment_id AND m.user_id <> auth.uid())
  );

DROP POLICY IF EXISTS moment_reports_resolve ON public.moment_reports;
CREATE POLICY moment_reports_resolve ON public.moment_reports
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.moment_reports FROM anon, authenticated;
GRANT SELECT, INSERT ON public.moment_reports TO authenticated;
GRANT UPDATE (resolved_at) ON public.moment_reports TO authenticated;

CREATE OR REPLACE FUNCTION public.count_moment_reports()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n INTEGER;
BEGIN
  SELECT count(*) INTO n FROM public.moment_reports r WHERE r.moment_id = NEW.moment_id AND r.resolved_at IS NULL;
  UPDATE public.moments
     SET report_count = n,
         hidden = hidden OR n >= 2
   WHERE id = NEW.moment_id;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.count_moment_reports() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_count_moment_reports ON public.moment_reports;
CREATE TRIGGER trg_count_moment_reports
  AFTER INSERT ON public.moment_reports
  FOR EACH ROW EXECUTE FUNCTION public.count_moment_reports();

-- The photos and videos: a private bucket, each person's own folder. Others
-- read a file only when they can see its moment (the rule asks moments).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('moments', 'moments', FALSE, 52428800,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'])
ON CONFLICT (id) DO UPDATE
   SET public = FALSE,
       file_size_limit = EXCLUDED.file_size_limit,
       allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "moments_upload_own" ON storage.objects;
CREATE POLICY "moments_upload_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'moments' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "moments_read_own" ON storage.objects;
CREATE POLICY "moments_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'moments' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "moments_read_shared" ON storage.objects;
CREATE POLICY "moments_read_shared" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'moments' AND EXISTS (SELECT 1 FROM public.moments m WHERE m.media_path = storage.objects.name));

DROP POLICY IF EXISTS "moments_delete_own" ON storage.objects;
CREATE POLICY "moments_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'moments' AND (storage.foldername(name))[1] = auth.uid()::text);

-- 3. Notes to your future self (and the Journal's Quick Note to Self) -----
CREATE TABLE IF NOT EXISTS public.future_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 'note' from the Journal; the others from stopping a task.
  kind        TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'do_better', 'keep_going', 'remember_today')),
  body        TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  task_ref    TEXT CHECK (task_ref IS NULL OR length(task_ref) <= 200),
  task_title  TEXT CHECK (task_title IS NULL OR length(task_title) <= 200),
  -- When it comes back to you (on the Task View, the next time after this).
  show_after  TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS future_notes_user_idx ON public.future_notes (user_id, created_at DESC);

ALTER TABLE public.future_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS future_notes_own ON public.future_notes;
CREATE POLICY future_notes_own ON public.future_notes
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.future_notes FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.future_notes TO authenticated;

COMMENT ON TABLE public.future_notes IS
  'Notes to your future self: from the Journal (Quick Note to Self) or when you stop a task. Shown again on the Task View and in Memories (STEP 87).';

-- 4. Relationships: matching, only between people who opt in -------------
CREATE TABLE IF NOT EXISTS public.match_profiles (
  user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  looking_for TEXT[] NOT NULL CHECK (
                coalesce(array_length(looking_for, 1), 0) BETWEEN 1 AND 4
                AND looking_for <@ ARRAY['friends', 'mentor', 'mentee', 'accountability']::TEXT[]),
  topics      TEXT[] NOT NULL DEFAULT '{}' CHECK (
                coalesce(array_length(topics, 1), 0) <= 6
                AND topics <@ ARRAY['education', 'career', 'relationships', 'health', 'barrier', 'other']::TEXT[]),
  note        TEXT CHECK (note IS NULL OR length(note) <= 280),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.match_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_profiles_own ON public.match_profiles;
CREATE POLICY match_profiles_own ON public.match_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND NOT public.my_account_is_managed());

REVOKE ALL ON public.match_profiles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.match_profiles TO authenticated;

-- Someone you passed on isn't suggested again.
CREATE TABLE IF NOT EXISTS public.match_passes (
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  other_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);

ALTER TABLE public.match_passes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_passes_own ON public.match_passes;
CREATE POLICY match_passes_own ON public.match_passes
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.match_passes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.match_passes TO authenticated;

-- People to suggest: others who opted in and can be found, not you, not
-- already asked or connected, not blocked either way, not passed on; most
-- areas of life in common first. Only for someone who opted in too.
CREATE OR REPLACE FUNCTION public.match_candidates(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (
  user_id      UUID,
  display_name TEXT,
  username     TEXT,
  avatar_emoji TEXT,
  avatar_url   TEXT,
  pronouns     TEXT,
  looking_for  TEXT[],
  topics       TEXT[],
  note         TEXT,
  in_common    INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT mp.* FROM public.match_profiles mp
     WHERE mp.user_id = auth.uid() AND NOT public.is_managed_account(auth.uid())
  )
  SELECT p.id, p.display_name, p.username, p.avatar_emoji, p.avatar_url, p.pronouns,
         mp.looking_for, mp.topics, mp.note,
         (SELECT count(*)::INTEGER FROM unnest(mp.topics) t WHERE t = ANY (me.topics))
    FROM public.match_profiles mp
    JOIN public.profiles p ON p.id = mp.user_id
   CROSS JOIN me
   WHERE mp.user_id <> auth.uid()
     AND p.discoverable = TRUE
     AND NOT public.is_managed_account(mp.user_id)
     AND NOT public.blocked_pair(mp.user_id, auth.uid())
     AND NOT EXISTS (
           SELECT 1 FROM public.social_connections sc
            WHERE sc.status IN ('pending', 'connected', 'matched')
              AND ((sc.owner_id = auth.uid() AND sc.target_user_id = mp.user_id)
                OR (sc.target_user_id = auth.uid() AND sc.owner_id = mp.user_id)))
     AND NOT EXISTS (SELECT 1 FROM public.match_passes x WHERE x.user_id = auth.uid() AND x.other_id = mp.user_id)
   ORDER BY 10 DESC, mp.updated_at DESC
   LIMIT least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

REVOKE ALL ON FUNCTION public.match_candidates(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_candidates(INTEGER) TO authenticated;

COMMENT ON TABLE public.match_profiles IS
  'Relationships in Hare World: people who opt in to be suggested to others who opted in, with what they choose to show. A match is a friend request (STEP 87).';

-- 5. Collab Groups: who is in your groups, without asking the same table ---
CREATE OR REPLACE FUNCTION public.is_collab_member(p_group UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.collab_group_members m WHERE m.group_id = p_group AND m.user_id = auth.uid())
$$;

REVOKE ALL ON FUNCTION public.is_collab_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_collab_member(UUID) TO authenticated;

DROP POLICY IF EXISTS collab_group_members_read ON public.collab_group_members;
CREATE POLICY collab_group_members_read ON public.collab_group_members
  FOR SELECT USING (user_id = auth.uid() OR public.is_collab_member(group_id));

DROP POLICY IF EXISTS collab_groups_read ON public.collab_groups;
CREATE POLICY collab_groups_read ON public.collab_groups
  FOR SELECT USING (is_public OR leader_id = auth.uid() OR public.is_collab_member(id));


-- =====================================================================
-- STEP 89 — backend/database/migrations/2026_one_click_apply.sql
-- =====================================================================
-- =====================================================================
-- One-click Apply: services take people on from Autinerary (STEP 89)
--
-- The ask, October 2026: "all the resources people just sign up
-- automatically, they just click on it and it signs up"; on the task view
-- an "Apply all" for that page's resources; and never sending anyone to a
-- service's own website or app to apply.
--
--   application_details   what a person sends with Apply, saved once: their
--                         name, a phone number if they want one, who the
--                         application is for (them, their child, someone
--                         they support), what they are looking for and how
--                         they like to be contacted. Their own row only.
--                         The email address is never stored here: replies
--                         always go to the account's own email.
--   service_applications  one row per person per service: sent (emailed to
--                         the listing's address, a copy to the person),
--                         waiting (the listing has no email address yet; it
--                         goes out by itself once the team adds one),
--                         cancelled, failed, or unreachable (the team found
--                         no address). `details` keeps exactly what was, or
--                         will be, sent. The person reads their own rows;
--                         only the server writes them, after its checks
--                         (consent, age, a daily limit, one per service).
--
-- Nothing is deleted. Run after STEP 87 (STEP 88 is the separate agent
-- evaluation tables). Idempotent. Safe to re-run.
-- =====================================================================

-- 1. What a person sends with Apply, saved once ---------------------------
CREATE TABLE IF NOT EXISTS public.application_details (
  user_id      UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name    TEXT NOT NULL,
  phone        TEXT,
  applying_for TEXT NOT NULL DEFAULT 'me',
  their_name   TEXT,
  their_age    SMALLINT,
  needs        TEXT,
  contact_by   TEXT NOT NULL DEFAULT 'email',
  consented_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.application_details DROP CONSTRAINT IF EXISTS application_details_shape;
ALTER TABLE public.application_details ADD CONSTRAINT application_details_shape CHECK (
  char_length(btrim(full_name)) BETWEEN 1 AND 120
  AND (phone IS NULL OR char_length(phone) <= 40)
  AND applying_for IN ('me', 'child', 'someone')
  AND (their_name IS NULL OR char_length(their_name) <= 120)
  AND (their_age IS NULL OR their_age BETWEEN 0 AND 120)
  AND (needs IS NULL OR char_length(needs) <= 600)
  AND contact_by IN ('email', 'phone', 'text', 'any')
);

ALTER TABLE public.application_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS application_details_own ON public.application_details;
CREATE POLICY application_details_own ON public.application_details
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.application_details FROM anon;

COMMENT ON TABLE public.application_details IS
  'What a person sends to a service with Apply, saved once (STEP 89). Their own row only; replies go to the account''s own email, which is never stored here.';

-- 2. Each application -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_applications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  sent_to     TEXT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  source      TEXT,
  email_id    TEXT,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, resource_id)
);

ALTER TABLE public.service_applications DROP CONSTRAINT IF EXISTS service_applications_shape;
ALTER TABLE public.service_applications ADD CONSTRAINT service_applications_shape CHECK (
  status IN ('sent', 'waiting', 'cancelled', 'failed', 'unreachable')
  AND (source IS NULL OR source IN ('task', 'milestone', 'apply_page'))
  AND (sent_to IS NULL OR char_length(sent_to) <= 320)
  AND (error IS NULL OR char_length(error) <= 500)
  AND jsonb_typeof(details) = 'object'
);

-- The team's list of services waiting for an address, and each person's daily limit.
CREATE INDEX IF NOT EXISTS service_applications_waiting_idx
  ON public.service_applications (resource_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS service_applications_user_recent_idx
  ON public.service_applications (user_id, created_at DESC);

ALTER TABLE public.service_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_applications_own_read ON public.service_applications;
CREATE POLICY service_applications_own_read ON public.service_applications
  FOR SELECT USING (user_id = auth.uid());

-- Only the server writes applications (app/api/me/applications), after its checks.
REVOKE ALL ON public.service_applications FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.service_applications FROM authenticated;

COMMENT ON TABLE public.service_applications IS
  'One-click Apply (STEP 89): one row per person per service. sent, waiting (no email address yet; sent once the team adds one), cancelled, failed or unreachable. details is exactly what was or will be sent. Read by its owner; written by the server only.';

-- =====================================================================
-- STEP 90 — backend/database/migrations/2026_one_click_signup.sql
-- =====================================================================
-- =====================================================================
-- One-click sign-up replaces one-click Apply (STEP 90)
--
-- The ask, October 2026, put plainly: "a button that I click on and I sign
-- up for the service, bypassing filling in the form on their site". So the
-- button now creates the person's account on the service itself: the
-- service's own sign-up form is filled in for them (in their browser by the
-- Autinerary extension, in the Autinerary phone and desktop apps, or by the
-- server for services with no robot checks), or a partner service creates
-- it directly. Nobody is emailed on their behalf any more, so STEP 89's
-- tables go (both were empty: one-click Apply never switched on).
--
--   service_signups   one row per person per service: which service (the
--                     sign-up kit's key, e.g. 'focusmate'), the ResourceHub
--                     listing when there is one, what ran it, and how it
--                     ended: signed_up, check_email (the service sent a
--                     link to confirm), needs_you (a robot check, a payment
--                     or a question only the person can answer), exists
--                     (they already had an account), or failed. Never a
--                     password: those stay with the person.
--
-- Run after STEP 89. Idempotent. Safe to re-run.
-- =====================================================================

DROP TABLE IF EXISTS public.service_applications;
DROP TABLE IF EXISTS public.application_details;

CREATE TABLE IF NOT EXISTS public.service_signups (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service     TEXT NOT NULL,
  resource_id UUID REFERENCES public.resources(id) ON DELETE SET NULL,
  runner      TEXT NOT NULL,
  status      TEXT NOT NULL,
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, service)
);

ALTER TABLE public.service_signups DROP CONSTRAINT IF EXISTS service_signups_shape;
ALTER TABLE public.service_signups ADD CONSTRAINT service_signups_shape CHECK (
  service ~ '^[a-z0-9-]{2,40}$'
  AND runner IN ('extension', 'desktop', 'mobile', 'server', 'partner')
  AND status IN ('started', 'signed_up', 'check_email', 'needs_you', 'exists', 'failed')
  AND (detail IS NULL OR char_length(detail) <= 300)
);

CREATE INDEX IF NOT EXISTS service_signups_user_idx ON public.service_signups (user_id, updated_at DESC);

ALTER TABLE public.service_signups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_signups_own_read ON public.service_signups;
CREATE POLICY service_signups_own_read ON public.service_signups
  FOR SELECT USING (user_id = auth.uid());

-- Only the server writes them (app/api/me/signups), after its checks.
REVOKE ALL ON public.service_signups FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.service_signups FROM authenticated;

COMMENT ON TABLE public.service_signups IS
  'One-click sign-up (STEP 90): one row per person per service the button signed them up for, what ran it and how it ended. Never a password. Read by its owner; written by the server only.';

-- =====================================================================
-- STEP 91 — backend/database/migrations/2026_signup_requests.sql
-- =====================================================================
-- =====================================================================
-- One-click sign-up for local services: a request sent for the person (STEP 91)
--
-- The account holder's choice, 25 October 2026, for services with no online
-- sign-up (most of ResourceHub: clinics, programs, centres): Sign me up sends
-- the person's request instead, by email where the listing has an address, or
-- through the contact or booking form on the listing's own website where it
-- only has a website. The service replies to the person.
--
--   service_signups gains two ways it ran: 'email' (Autinerary emailed the
--   request) and 'form' (the website's contact form was filled in), and one
--   outcome: 'requested' (the request went; the service replies to them).
--   A listing's key is 'r-' and its id without dashes.
--
--   service_email_optouts (STEP 79) is also where "Stop them", in each
--   request, puts an address: one list, which every email to a service checks
--   (surveys, "you were rated", and now requests). Only its description
--   changes here.
--
-- Nothing is deleted. Run after STEP 90. Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.service_signups DROP CONSTRAINT IF EXISTS service_signups_shape;
ALTER TABLE public.service_signups ADD CONSTRAINT service_signups_shape CHECK (
  service ~ '^[a-z0-9-]{2,40}$'
  AND runner IN ('extension', 'desktop', 'mobile', 'server', 'partner', 'email', 'form')
  AND status IN ('started', 'signed_up', 'check_email', 'needs_you', 'exists', 'failed', 'requested')
  AND (detail IS NULL OR char_length(detail) <= 300)
);

COMMENT ON TABLE public.service_signups IS
  'One-click sign-up (STEPs 90, 91): one row per person per service: an account made on an online service (extension, desktop, mobile, server, partner), or a request sent to a local service (email; form, its website''s contact form). Never a password. Read by its owner; written by the server only.';

COMMENT ON TABLE public.service_email_optouts IS
  'Services'' addresses that asked Autinerary not to email them, which every email to a service checks: the rating sweep''s and the surveys (STEP 79; added in the SQL editor when one replies "stop"), and requests sent with Sign me up (STEP 91; "Stop them", a signed link in each request, adds it).';

-- =====================================================================
-- STEP 92 — backend/database/migrations/2026_plan_step_history.sql
-- =====================================================================
-- =====================================================================
-- What became of each step: a lasting record of the steps a plan showed (STEP 92)
--
-- 29 October 2026. Autinerary is building a model that forecasts, from a
-- person's own history, which of their steps they are likely to do next. It
-- is trained only on made-up histories; no person's data trains it. Checking
-- it needs what production can't answer today: which steps someone was shown,
-- and which of those they did. A plan's steps live only in user_paths.payload,
-- which the next plan replaces, and step ids are positions
-- (milestone_g0_education_1) that the next plan reuses for a different step:
-- on 29 October, 74 of the 83 steps real people had finished could no longer
-- be tied to the step they finished.
--
--   plan_step_history   one row per step per version of a plan: when that
--                       version was first and last saved, and the step's
--                       shape in closed categories and numbers only (its
--                       life area, estimated days, order, the plan's size,
--                       the goal's number, whether its name was written for
--                       the person). Never its name or description, nor
--                       anything the person typed. Completion stays in
--                       race_progress: a completion belongs to the latest
--                       version first saved before it.
--
-- Written only by a trigger on user_paths, which never stops a plan saving;
-- filled once from the plans saved so far. A person reads their own rows
-- (they are in their data download, and starting over clears them); deleted
-- with the account.
--
-- Nothing else changes. Run after STEP 91. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. The record -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_step_history (
  user_id        UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  path_id        TEXT        NOT NULL CHECK (char_length(path_id) <= 100),
  plan_version   TEXT        NOT NULL CHECK (char_length(plan_version) BETWEEN 1 AND 100),
  milestone_id   TEXT        NOT NULL CHECK (char_length(milestone_id) BETWEEN 1 AND 200),
  area           TEXT        CHECK (area IN ('education', 'career', 'relationships', 'health')),
  estimated_days SMALLINT    CHECK (estimated_days BETWEEN 0 AND 3650),
  step_order     SMALLINT    CHECK (step_order BETWEEN 0 AND 1000),
  plan_size      SMALLINT    CHECK (plan_size BETWEEN 1 AND 1000),
  goal_index     SMALLINT    CHECK (goal_index BETWEEN 0 AND 99),
  name_source    TEXT        CHECK (name_source IN ('generated', 'template')),
  first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plan_version, milestone_id)
);

CREATE INDEX IF NOT EXISTS plan_step_history_user_step ON public.plan_step_history (user_id, milestone_id);

ALTER TABLE public.plan_step_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan_step_history_own_read ON public.plan_step_history;
CREATE POLICY plan_step_history_own_read ON public.plan_step_history
  FOR SELECT USING (user_id = auth.uid());

-- Only the trigger writes it.
REVOKE ALL ON public.plan_step_history FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.plan_step_history FROM authenticated;

COMMENT ON TABLE public.plan_step_history IS
  'STEP 92: one row per step per version of a person''s plan: when that version was first and last saved, and the step''s shape in closed categories and numbers only (never its words). For checking forecasts of which steps people do; completions stay in race_progress. Written only by the trigger on user_paths; read by its owner; deleted with the account.';

-- 2. Recording a plan's steps ---------------------------------------------
-- Every jsonb call is guarded by jsonb_typeof, and any error is caught: a
-- plan always saves, with or without its record.
CREATE OR REPLACE FUNCTION public.plan_step_history_record(p_user UUID, p_path TEXT, p_payload JSONB,
                                                           p_first TIMESTAMPTZ, p_last TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  steps    JSONB;
  n        INTEGER;
  version  TEXT;
  recorded INTEGER := 0;
BEGIN
  IF p_user IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RETURN 0;
  END IF;
  steps := CASE
    WHEN jsonb_typeof(p_payload -> 'path') = 'object' AND jsonb_typeof(p_payload #> '{path,milestones}') = 'array'
      THEN p_payload #> '{path,milestones}'
    ELSE '[]'::jsonb
  END;
  n := jsonb_array_length(steps);
  IF n = 0 THEN
    RETURN 0;
  END IF;
  version := left(coalesce(nullif(p_payload ->> 'generatedAt', ''), nullif(p_payload ->> 'id', ''), nullif(p_path, ''), 'unknown'), 100);

  INSERT INTO public.plan_step_history AS h
    (user_id, path_id, plan_version, milestone_id, area, estimated_days, step_order, plan_size, goal_index, name_source,
     first_seen_at, last_seen_at)
  SELECT DISTINCT ON (s ->> 'id')
         p_user, left(coalesce(p_path, ''), 100), version, s ->> 'id',
         CASE WHEN s ->> 'category' IN ('education', 'career', 'relationships', 'health') THEN s ->> 'category' END,
         CASE WHEN s ->> 'estimatedDays' ~ '^[0-9]{1,4}(\.[0-9]+)?$'
              THEN least(round((s ->> 'estimatedDays')::numeric), 3650)::smallint END,
         CASE WHEN s ->> 'order' ~ '^[0-9]{1,3}$' THEN least((s ->> 'order')::int, 1000)::smallint END,
         least(n, 1000)::smallint,
         CASE WHEN s ->> 'raceId' ~ '^race_[0-9]{1,2}$' THEN substring(s ->> 'raceId' FROM 6)::smallint END,
         CASE WHEN s ->> 'nameSource' IN ('generated', 'template') THEN s ->> 'nameSource' END,
         p_first, greatest(p_first, p_last)
  FROM jsonb_array_elements(steps) AS s
  WHERE jsonb_typeof(s) = 'object' AND char_length(coalesce(s ->> 'id', '')) BETWEEN 1 AND 200
  ORDER BY s ->> 'id'
  ON CONFLICT (user_id, plan_version, milestone_id) DO UPDATE
    SET first_seen_at = least(h.first_seen_at, EXCLUDED.first_seen_at),
        last_seen_at  = greatest(h.last_seen_at, EXCLUDED.last_seen_at);
  GET DIAGNOSTICS recorded = ROW_COUNT;
  RETURN recorded;
EXCEPTION WHEN others THEN
  RAISE WARNING 'plan_step_history_record: %', SQLERRM;
  RETURN 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.plan_step_history_on_save()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.plan_step_history_record(NEW.user_id, NEW.path_id, NEW.payload, now(), now());
  RETURN NEW;
END;
$$;

-- Nobody calls these directly: the record function takes any person's id.
REVOKE ALL ON FUNCTION public.plan_step_history_record(UUID, TEXT, JSONB, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.plan_step_history_on_save() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS plan_step_history_on_save ON public.user_paths;
CREATE TRIGGER plan_step_history_on_save
  AFTER INSERT OR UPDATE OF payload ON public.user_paths
  FOR EACH ROW EXECUTE FUNCTION public.plan_step_history_on_save();

-- 3. The plans saved so far, once -------------------------------------------
-- Each from when it was generated (or, failing that, first saved) to when it
-- was last saved. Plans whose account no longer exists are skipped.
DO $$
DECLARE
  r       RECORD;
  made_at TIMESTAMPTZ;
BEGIN
  FOR r IN
    SELECT p.user_id, p.path_id, p.payload, p.updated_at, p.created_at
    FROM public.user_paths p
    WHERE EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.user_id)
  LOOP
    made_at := coalesce(r.created_at, r.updated_at, now());
    BEGIN
      IF r.payload ->> 'generatedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN
        made_at := least((r.payload ->> 'generatedAt')::timestamptz, now());
      END IF;
    EXCEPTION WHEN others THEN
      made_at := coalesce(r.created_at, r.updated_at, now());
    END;
    PERFORM public.plan_step_history_record(r.user_id, r.path_id, r.payload, made_at, coalesce(r.updated_at, made_at));
  END LOOP;
END;
$$;

-- =====================================================================
-- STEP 93 — backend/database/migrations/2026_hub_recommendation_fixes.sql
-- =====================================================================
-- =====================================================================
-- ResourceHub's recommender: "people like you" works for a signed-in person, and test accounts stop steering it (STEP 93)
--
-- Found 31 October 2026 with a synthetic ResourceHub (agent_eval/hub_lab) and confirmed on production the same day:
--
--   1. find_similar_users runs with the caller's rights, and user_embeddings lets a person read only their own row,
--      so for a signed-in person it only ever saw themselves (as the QA account: 0 of 16 profile vectors visible,
--      with full rights 16). "People like you" never ran; every recommendation fell back to plain ratings.
--   2. 518 of the 521 ratings are from team and test accounts, so those ratings decided what people were shown.
--
-- What changes:
--   profiles.internal_account   true for test, QA, seed and synthetic accounts, from their email (generated, so a new
--                               test account is flagged without anyone remembering). Named team accounts are flagged
--                               by hand: UPDATE profiles SET internal_account_override = true WHERE email = '...'.
--   recommendation_ratings      ratings without those accounts. The recommender reads it; every page that shows
--                               ratings to people is unchanged.
--   find_similar_users          now runs with the function owner's rights, but only for someone signed in, never
--                               returns the caller, internal accounts, or anyone who has rated nothing (their ids
--                               are already public through ratings; a similar person with no ratings is of no use),
--                               and returns an id and a rounded similarity: never a vector, a barrier or any
--                               profile data. At most 50, and nothing below 0.5, so it can't be used to probe.
--
-- Nothing is deleted. Run after STEP 92. Idempotent. Safe to re-run.
-- =====================================================================

-- 1. Test, QA, seed and synthetic accounts ----------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS internal_account_override BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'internal_account') THEN
    ALTER TABLE public.profiles ADD COLUMN internal_account BOOLEAN GENERATED ALWAYS AS (
      internal_account_override
      OR coalesce(email ~* '^(test|child)|test\.account|@test\.com$|synthetic\+|@autinerary\.dev$', false)
    ) STORED;
  END IF;
END $$;

COMMENT ON COLUMN public.profiles.internal_account IS
  'STEP 93: a test, QA, seed or synthetic account (from its email), or one flagged by hand with internal_account_override. The recommender leaves its ratings out.';

-- 2. Ratings the recommender may learn from ---------------------------------
CREATE OR REPLACE VIEW public.recommendation_ratings AS
SELECT r.id, r.resource_id, r.user_id, r.overall_score, r.barrier_scores, r.created_at
FROM public.ratings r
JOIN public.profiles p ON p.id = r.user_id
WHERE NOT p.internal_account;

REVOKE ALL ON public.recommendation_ratings FROM PUBLIC, anon;
GRANT SELECT ON public.recommendation_ratings TO authenticated, service_role;

COMMENT ON VIEW public.recommendation_ratings IS
  'STEP 93: ratings without test, QA, seed and synthetic accounts, for the recommender (the ratings people see are unchanged).';

-- 3. "People like you" for a signed-in person -------------------------------
CREATE OR REPLACE FUNCTION public.find_similar_users(
  query_embedding VECTOR(384),
  match_threshold FLOAT DEFAULT 0.7,
  match_count INT DEFAULT 20
)
RETURNS TABLE (user_id UUID, similarity FLOAT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  SELECT ue.user_id,
         round((1 - (ue.barrier_embedding <=> query_embedding))::numeric * 20) / 20 AS similarity
  FROM public.user_embeddings ue
  JOIN public.profiles p ON p.id = ue.user_id
  WHERE auth.uid() IS NOT NULL
    AND ue.user_id <> auth.uid()
    AND ue.barrier_embedding IS NOT NULL
    AND NOT p.internal_account
    AND EXISTS (SELECT 1 FROM public.ratings r WHERE r.user_id = ue.user_id)
    AND 1 - (ue.barrier_embedding <=> query_embedding) > greatest(match_threshold, 0.5)
  ORDER BY ue.barrier_embedding <=> query_embedding
  LIMIT least(match_count, 50);
$$;

REVOKE ALL ON FUNCTION public.find_similar_users(VECTOR, FLOAT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_similar_users(VECTOR, FLOAT, INT) TO authenticated, service_role;

COMMENT ON FUNCTION public.find_similar_users(VECTOR, FLOAT, INT) IS
  'STEP 93: people with a similar barrier profile who have rated something, for someone signed in: an id and a similarity rounded to 0.05, never the caller, a test account, a vector or a profile. At most 50, nothing under 0.5.';

-- =====================================================================
-- STEP 94 — backend/database/migrations/2026_google_place_ids.sql
-- =====================================================================
-- =====================================================================
-- Google place ids, so a listing can show Google's rating beside ours (STEP 94)
--
-- ResourceHub has no real ratings yet (30 October 2026: 2 of 521 were from real people). A service's Google rating is
-- real, public information, and Google's Places terms allow storing exactly one thing from it: the place id. The rating
-- itself is fetched when someone looks, never kept (lib/external-ratings/google.ts), and is shown apart from our own.
--
--   resources.google_place_id          the Google place this listing was matched to, if any
--   resources.google_place_checked_at  when we last looked for one, so a listing Google doesn't know isn't searched again
--                                      for 90 days
--
-- Written only by the server (service role). Nothing else changes. Switched on by GOOGLE_RATINGS=on and a key; until then
-- these columns stay empty. Run after STEP 93. Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS google_place_id TEXT;
ALTER TABLE public.resources ADD COLUMN IF NOT EXISTS google_place_checked_at TIMESTAMPTZ;

ALTER TABLE public.resources DROP CONSTRAINT IF EXISTS resources_google_place_id_shape;
ALTER TABLE public.resources ADD CONSTRAINT resources_google_place_id_shape
  CHECK (google_place_id IS NULL OR google_place_id ~ '^[A-Za-z0-9_-]{10,200}$');

COMMENT ON COLUMN public.resources.google_place_id IS
  'STEP 94: the Google place this listing matches (the one thing Google''s terms let us store). Google''s rating is fetched live, never kept.';

-- =====================================================================
-- STEP 95 — backend/database/migrations/2026_training_set_consents.sql
-- =====================================================================
-- =====================================================================
-- What a person approved for their own training set, and Journal entries saved at last (STEP 95)
--
-- Settings, Models, "Build my training set": a person picks their own journal entries, reflections and plan notes,
-- reads each one scrubbed (names, contact details, addresses, schools, employers, dates of birth and diagnoses
-- replaced with placeholders), and downloads the set to train a small open model on their own laptop. This records
-- that they approved it: which items, when, and which scrubber checked them. Never the text: the set is made in their
-- browser and not kept here (api/routes/training.py).
--
--   item_refs         [{"kind": "reflection" | "note" | "step", "id": ...}], the items approved: a reflection's
--                     answer ("<uuid>:<n>"), a note ("<uuid>"), or a step of the plan ("<path id>:<milestone id>")
--   item_count        how many
--   scrubber_version  core/scrubber.py's version and what found names, e.g. "2026-10-31.1+en_core_web_sm-3.8.0"
--
-- Written only by the server (service role), after it checks the items are the person's own and the version is the
-- scrubber that runs now. A person reads their own records; nobody changes them. They go with the account and are in
-- the data download.
--
-- And the Journal: on production, reflections.user_id still pointed at public.users, a table from the first schema
-- that nothing writes to (0 rows on 31 October 2026), so every reflection anyone wrote failed to save (the backend
-- logs "persist_reflection skipped" and carries on) and there were 0 reflections. It now points at auth.users, and a
-- person's reflections go with their account. Existing rows aren't re-checked (NOT VALID); there are none.
--
-- Run after STEP 94. Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.training_set_consents (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_refs         JSONB       NOT NULL,
  item_count        INT         NOT NULL CHECK (item_count BETWEEN 1 AND 5000),
  scrubber_version  TEXT        NOT NULL CHECK (length(scrubber_version) BETWEEN 1 AND 120),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ids and kinds only, so no text can be stored here by mistake.
ALTER TABLE public.training_set_consents DROP CONSTRAINT IF EXISTS training_set_consents_refs_shape;
ALTER TABLE public.training_set_consents ADD CONSTRAINT training_set_consents_refs_shape CHECK (
  CASE WHEN jsonb_typeof(item_refs) = 'array'
       THEN jsonb_array_length(item_refs) = item_count
            AND NOT jsonb_path_exists(item_refs, '$[*] ? (@.type() != "object")')
            AND NOT jsonb_path_exists(item_refs, '$[*].keyvalue() ? (@.key != "kind" && @.key != "id")')
            AND NOT jsonb_path_exists(item_refs, '$[*] ? (!exists(@.kind) || !exists(@.id))')
            AND NOT jsonb_path_exists(item_refs, '$[*] ? (!(@.kind == "reflection" || @.kind == "note" || @.kind == "step"))')
            AND NOT jsonb_path_exists(item_refs,
              '$[*] ? (!(@.id like_regex "^([0-9a-fA-F-]{36}(:([0-9]{1,2}|free))?|path_[A-Za-z0-9_-]{1,64}:[A-Za-z0-9_.-]{1,120})$"))')
       ELSE false END
);

CREATE INDEX IF NOT EXISTS training_set_consents_user_idx
  ON public.training_set_consents (user_id, created_at DESC);

ALTER TABLE public.training_set_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS training_set_consents_read_own ON public.training_set_consents;
CREATE POLICY training_set_consents_read_own ON public.training_set_consents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Supabase grants new tables to anon and authenticated directly: read-only for the person, nothing for anon.
REVOKE ALL ON public.training_set_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_set_consents TO authenticated;
GRANT ALL ON public.training_set_consents TO service_role;

COMMENT ON TABLE public.training_set_consents IS
  'STEP 95: which of their own items a person approved for a training set, when, and with which scrubber. Ids only, never text; written by the server.';

-- ---- The Journal's reflections belong to the account (auth.users), not the first schema's users table ------------

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname FROM pg_constraint con
    WHERE con.conrelid = 'public.reflections'::regclass
      AND con.contype = 'f'
      AND con.confrelid = to_regclass('public.users')
  LOOP
    EXECUTE format('ALTER TABLE public.reflections DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.reflections'::regclass AND conname = 'reflections_user_id_auth_fkey') THEN
    ALTER TABLE public.reflections ADD CONSTRAINT reflections_user_id_auth_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

-- =====================================================================
-- STEP 96 — backend/database/migrations/2026_shared_adapters.sql
-- =====================================================================
-- =====================================================================
-- Shared starter models (STEP 96)
--
-- Settings, Models, "Share my model": someone who tuned a small open model on their own laptop, from their own
-- scrubbed writing (STEP 95), can share the adapter the training made (a small add-on, a few MB) for others in their
-- community to start from and tune a little with their own writing. Nothing about the owner is public: not their id,
-- not their writing, and the files' folder is named after the adapter, never the person.
--
--   shared_adapters              one per shared adapter
--     owner_id                   who shared it; readable by nobody but the server
--     title, description         what the owner wrote about it, checked for personal information before it's public
--     community_tags             from a fixed list (autism, adhd, ..., caregivers, students, work; core/community_tags.py)
--     base_model                 the model it was tuned from: Llama 3.2 1B or 3B (the scripts' models)
--     file_path                  its folder in Storage, shared-adapters/<id>/: adapters.safetensors, adapter_config.json
--     scrubber_version           the scrubber that checked its training set (STEP 95)
--     consent_id                 that training set's approval (training_set_consents)
--     moderation_status          pending (not public), approved (public), rejected, or removed by a moderator
--     moderation_checks          what each check found: the scrub review, the memory check (run on the owner's computer
--                                and reported by them), the description check, the crowd its tags point to, who it's
--                                shared with, what it was built on, the files. Never any text
--     visibility                 who can see it, the owner's choice: everyone (listed in Community models), people (only
--                                those the owner picked from their connections) or link (anyone with its private link)
--     link_token                 the private link's key, for visibility 'link' only; readable by nobody but the server
--     built_on                   the shared model it was tuned from, so Community models shows which came from which:
--                                a graph of models, never of people
--   shared_adapter_access        the people an owner shared an adapter with (visibility 'people')
--   shared_adapter_ratings       1 to 5 stars, one per person per adapter
--
-- Shared with everyone, an approved adapter is public, and then only its title, description, tags, base model, what it
-- was built on and dates. Shared with people, only they see it; by link, only through the server with its key. Only
-- the owner can edit theirs (title, description, tags), and an edit takes it out of view until it's checked again;
-- only the server sets the moderation status and who can see it. Reports go to ResourceHub's moderation queue
-- (community_reports, target 'adapter'), where Remove takes it down. Written by the server (service role); switched
-- on by SHARED_ADAPTERS=on.
-- Run after STEP 95. Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.shared_adapters (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title              TEXT        NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 80),
  description        TEXT        NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  community_tags     TEXT[]      NOT NULL DEFAULT '{}' CHECK (
                       cardinality(community_tags) <= 6
                       AND community_tags <@ ARRAY['autism', 'adhd', 'dyspraxia', 'tourette', 'dyslexia',
                                                   'learning-disability', 'anxiety', 'depression', 'ocd',
                                                   'mental-health', 'sensory-processing', 'vision', 'hearing',
                                                   'communication', 'intellectual-disability', 'chronic-illness',
                                                   'physical-disability', 'low-income', 'newcomer', 'rural',
                                                   'lgbtq', 'racialized', 'caregivers', 'students', 'work']::TEXT[]),
  base_model         TEXT        NOT NULL CHECK (base_model IN ('mlx-community/Llama-3.2-1B-Instruct-bf16',
                                                                'mlx-community/Llama-3.2-3B-Instruct-bf16')),
  file_path          TEXT        NOT NULL,
  scrubber_version   TEXT        NOT NULL CHECK (length(scrubber_version) BETWEEN 1 AND 120),
  consent_id         UUID        REFERENCES public.training_set_consents(id) ON DELETE SET NULL,
  moderation_status  TEXT        NOT NULL DEFAULT 'pending'
                       CHECK (moderation_status IN ('pending', 'approved', 'rejected', 'removed')),
  moderation_checks  JSONB       NOT NULL DEFAULT '{}'::JSONB,
  visibility         TEXT        NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone', 'people', 'link')),
  link_token         TEXT        UNIQUE CHECK (link_token IS NULL OR link_token ~ '^[A-Za-z0-9_-]{24,64}$'),
  built_on           UUID        REFERENCES public.shared_adapters(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The folder is the adapter's own id, so a download link never carries the owner's.
  CONSTRAINT shared_adapters_file_path_is_id CHECK (file_path = id::TEXT),
  CONSTRAINT shared_adapters_link_only_for_links CHECK ((visibility = 'link') = (link_token IS NOT NULL)),
  CONSTRAINT shared_adapters_not_built_on_itself CHECK (built_on IS DISTINCT FROM id)
);

-- The people an owner shared an adapter with (visibility 'people'), from their connections; set by the server.
CREATE TABLE IF NOT EXISTS public.shared_adapter_access (
  adapter_id  UUID        NOT NULL REFERENCES public.shared_adapters(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (adapter_id, user_id)
);
CREATE INDEX IF NOT EXISTS shared_adapter_access_user_idx ON public.shared_adapter_access (user_id);

CREATE INDEX IF NOT EXISTS shared_adapters_public_idx
  ON public.shared_adapters (created_at DESC) WHERE moderation_status = 'approved' AND visibility = 'everyone';
CREATE INDEX IF NOT EXISTS shared_adapters_built_on_idx ON public.shared_adapters (built_on) WHERE built_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS shared_adapters_owner_idx ON public.shared_adapters (owner_id, created_at DESC);

-- The owner edits only what they wrote, and that takes the adapter out of public view until the server checks it
-- again. The server (and a moderator's resolve, which runs as the function's owner) set the status.
CREATE OR REPLACE FUNCTION public.shared_adapters_on_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.title IS DISTINCT FROM OLD.title
          OR NEW.description IS DISTINCT FROM OLD.description
          OR NEW.community_tags IS DISTINCT FROM OLD.community_tags)
     AND OLD.moderation_status = 'approved' THEN
    NEW.moderation_status := 'pending';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS shared_adapters_on_update ON public.shared_adapters;
CREATE TRIGGER shared_adapters_on_update
  BEFORE UPDATE ON public.shared_adapters
  FOR EACH ROW EXECUTE FUNCTION public.shared_adapters_on_update();

ALTER TABLE public.shared_adapters ENABLE ROW LEVEL SECURITY;

-- Anyone: approved adapters shared with everyone. Someone signed in: those, the ones shared with them, and their own in
-- any state (and every one, for an admin, for the moderation queue). One shared by link only through the server, with
-- its key. is_admin() is for signed-in people only, so it isn't in anon's policy.
DROP POLICY IF EXISTS shared_adapters_read_approved ON public.shared_adapters;
CREATE POLICY shared_adapters_read_approved ON public.shared_adapters
  FOR SELECT TO anon
  USING (moderation_status = 'approved' AND visibility = 'everyone');

DROP POLICY IF EXISTS shared_adapters_read ON public.shared_adapters;
CREATE POLICY shared_adapters_read ON public.shared_adapters
  FOR SELECT TO authenticated
  USING ((moderation_status = 'approved'
          AND (visibility = 'everyone'
               OR (visibility = 'people' AND EXISTS (SELECT 1 FROM public.shared_adapter_access s
                                                     WHERE s.adapter_id = shared_adapters.id AND s.user_id = auth.uid()))))
         OR owner_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS shared_adapters_owner_update ON public.shared_adapters;
CREATE POLICY shared_adapters_owner_update ON public.shared_adapters
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS shared_adapters_owner_delete ON public.shared_adapters;
CREATE POLICY shared_adapters_owner_delete ON public.shared_adapters
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- Supabase grants new tables to anon and authenticated directly. The public columns only: never the owner, the
-- folder, the approval, the checks or the link's key; the owner may change only what they wrote; only the server adds
-- one or changes who can see it.
REVOKE ALL ON public.shared_adapters FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, title, description, community_tags, base_model, scrubber_version, moderation_status, visibility,
              built_on, created_at, updated_at)
  ON public.shared_adapters TO anon, authenticated;
GRANT UPDATE (title, description, community_tags) ON public.shared_adapters TO authenticated;
GRANT DELETE ON public.shared_adapters TO authenticated;
GRANT ALL ON public.shared_adapters TO service_role;

COMMENT ON TABLE public.shared_adapters IS
  'STEP 96: adapters people shared for their community to start from, with everyone, with people they picked, or by private link. Never who shared one.';

-- A person sees which adapters were shared with them; who else an adapter was shared with, only the server knows.
ALTER TABLE public.shared_adapter_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shared_adapter_access_own_read ON public.shared_adapter_access;
CREATE POLICY shared_adapter_access_own_read ON public.shared_adapter_access
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
REVOKE ALL ON public.shared_adapter_access FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shared_adapter_access TO authenticated;
GRANT ALL ON public.shared_adapter_access TO service_role;

-- ---- Ratings ----------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shared_adapter_ratings (
  adapter_id  UUID        NOT NULL REFERENCES public.shared_adapters(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating      SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (adapter_id, user_id)
);

ALTER TABLE public.shared_adapter_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_adapter_ratings_own_read ON public.shared_adapter_ratings;
CREATE POLICY shared_adapter_ratings_own_read ON public.shared_adapter_ratings
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.shared_adapter_ratings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shared_adapter_ratings TO authenticated;
GRANT ALL ON public.shared_adapter_ratings TO service_role;

-- ---- Reports go to ResourceHub's moderation queue ------------------------------------------------------------------

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.community_reports'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%target_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.community_reports DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.community_reports ADD CONSTRAINT community_reports_target_type_check
  CHECK (target_type IN ('post', 'answer', 'user', 'adapter'));

-- The same as before, with Remove taking a reported adapter down too.
CREATE OR REPLACE FUNCTION public.community_resolve_report(
  p_report_id     UUID,
  p_status        TEXT,
  p_note          TEXT DEFAULT NULL,
  p_remove_target BOOLEAN DEFAULT FALSE,
  p_lock_post     BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_report public.community_reports%ROWTYPE;
BEGIN
  IF v_caller IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('resolved_kept', 'resolved_removed', 'resolved_warned') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_report FROM public.community_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_report.status <> 'open' THEN
    RAISE EXCEPTION 'Report already resolved' USING ERRCODE = '55000';
  END IF;

  IF p_remove_target AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  ELSIF p_remove_target AND v_report.target_type = 'answer' THEN
    UPDATE public.community_answers
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  ELSIF p_remove_target AND v_report.target_type = 'adapter' THEN
    UPDATE public.shared_adapters
       SET moderation_status = 'removed'
     WHERE id = v_report.target_id AND moderation_status <> 'removed';
  END IF;
  IF p_lock_post AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_locked = TRUE, locked_reason = left(p_note, 500), locked_by = v_caller, locked_at = now()
     WHERE id = v_report.target_id;
  END IF;

  UPDATE public.community_reports
     SET status = p_status, resolved_by = v_caller, resolved_at = now(),
         resolution_note = left(p_note, 1000)
   WHERE id = p_report_id;
END
$$;

REVOKE ALL ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- ---- Storage: private; files go up and come down only through links the server signs -------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shared-adapters', 'shared-adapters', FALSE, 104857600, ARRAY['application/octet-stream', 'application/json'])
ON CONFLICT (id) DO UPDATE
   SET public = FALSE,
       file_size_limit = EXCLUDED.file_size_limit,
       allowed_mime_types = EXCLUDED.allowed_mime_types;

-- =====================================================================
-- STEP 97 — backend/database/migrations/2026_shared_agents.sql
-- =====================================================================
-- =====================================================================
-- Shared agents (STEP 97)
--
-- My agents (the app's /agents): a person can share one of the agents they built, with everyone, with people they
-- pick from their connections, or by private link, so others can run it on their own plan: their plan looked at the
-- way the agent's owner looks at things. An agent is words: a name, what it's for, instructions, the norms it looks
-- through and what it may see. Whoever uses one runs it on their own device or the app's cloud model, with the app's
-- rules first, and it only ever sees the user's own information, never its owner's.
--
--   shared_agents              one per shared agent
--     owner_id                 who shared it; readable by nobody but the server
--     name, purpose            what it's called and what it's for
--     instructions             how it works, in its owner's words: shared, because they are the agent
--     lens                     the norms it looks through, from the fixed list (core/community_tags.py)
--     sees                     what it may see of the person using it: norms, goals, plan, step
--     moderation_status        approved once every check passes; removed by a moderator; pending, rejected unused
--     moderation_checks        what each check found (its words name no one, it doesn't set the rules aside,
--                              OpenAI's moderation service found nothing harmful, the crowd its norms point to, who
--                              it's shared with, what it was built on). Never any text
--     visibility               everyone (listed in Community agents), people (only those the owner picked from their
--                              connections) or link (anyone with its private link)
--     link_token               the private link's key, for visibility 'link' only; readable by nobody but the server
--     built_on                 the shared agent it was made from, so Community agents shows which came from which: a
--                              graph of agents, never of people
--   shared_agent_access        the people an owner shared an agent with (visibility 'people')
--   shared_agent_ratings       1 to 5 stars, one per person per agent
--
-- Only the server writes them (service role), after every check (api/routes/shared_agents.py); an owner can take
-- theirs down. Reports go to ResourceHub's moderation queue (community_reports, target 'agent'), where Remove takes it
-- down. Switched on by SHARED_AGENTS=on.
-- Run after STEP 96. Idempotent. Safe to re-run.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.shared_agents (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name               TEXT        NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  purpose            TEXT        NOT NULL DEFAULT '' CHECK (length(purpose) <= 200),
  instructions       TEXT        NOT NULL DEFAULT '' CHECK (length(instructions) <= 2000),
  lens               TEXT[]      NOT NULL DEFAULT '{}' CHECK (
                       cardinality(lens) <= 6
                       AND lens <@ ARRAY['autism', 'adhd', 'dyspraxia', 'tourette', 'dyslexia',
                                         'learning-disability', 'anxiety', 'depression', 'ocd',
                                         'mental-health', 'sensory-processing', 'vision', 'hearing',
                                         'communication', 'intellectual-disability', 'chronic-illness',
                                         'physical-disability', 'low-income', 'newcomer', 'rural',
                                         'lgbtq', 'racialized', 'caregivers', 'students', 'work']::TEXT[]),
  sees               TEXT[]      NOT NULL DEFAULT '{}' CHECK (sees <@ ARRAY['norms', 'goals', 'plan', 'step']::TEXT[]),
  moderation_status  TEXT        NOT NULL DEFAULT 'pending'
                       CHECK (moderation_status IN ('pending', 'approved', 'rejected', 'removed')),
  moderation_checks  JSONB       NOT NULL DEFAULT '{}'::JSONB,
  visibility         TEXT        NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone', 'people', 'link')),
  link_token         TEXT        UNIQUE CHECK (link_token IS NULL OR link_token ~ '^[A-Za-z0-9_-]{24,64}$'),
  built_on           UUID        REFERENCES public.shared_agents(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT shared_agents_link_only_for_links CHECK ((visibility = 'link') = (link_token IS NOT NULL)),
  CONSTRAINT shared_agents_not_built_on_itself CHECK (built_on IS DISTINCT FROM id)
);

-- The people an owner shared an agent with (visibility 'people'), from their connections; set by the server.
CREATE TABLE IF NOT EXISTS public.shared_agent_access (
  agent_id    UUID        NOT NULL REFERENCES public.shared_agents(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, user_id)
);
CREATE INDEX IF NOT EXISTS shared_agent_access_user_idx ON public.shared_agent_access (user_id);

CREATE INDEX IF NOT EXISTS shared_agents_public_idx
  ON public.shared_agents (created_at DESC) WHERE moderation_status = 'approved' AND visibility = 'everyone';
CREATE INDEX IF NOT EXISTS shared_agents_built_on_idx ON public.shared_agents (built_on) WHERE built_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS shared_agents_owner_idx ON public.shared_agents (owner_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.shared_agents_touch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS shared_agents_touch ON public.shared_agents;
CREATE TRIGGER shared_agents_touch
  BEFORE UPDATE ON public.shared_agents
  FOR EACH ROW EXECUTE FUNCTION public.shared_agents_touch();

ALTER TABLE public.shared_agents ENABLE ROW LEVEL SECURITY;

-- Anyone: approved agents shared with everyone. Someone signed in: those, the ones shared with them, and their own in
-- any state (and every one, for an admin, for the moderation queue). One shared by link only through the server, with
-- its key. is_admin() is for signed-in people only, so it isn't in anon's policy.
DROP POLICY IF EXISTS shared_agents_read_approved ON public.shared_agents;
CREATE POLICY shared_agents_read_approved ON public.shared_agents
  FOR SELECT TO anon
  USING (moderation_status = 'approved' AND visibility = 'everyone');

DROP POLICY IF EXISTS shared_agents_read ON public.shared_agents;
CREATE POLICY shared_agents_read ON public.shared_agents
  FOR SELECT TO authenticated
  USING ((moderation_status = 'approved'
          AND (visibility = 'everyone'
               OR (visibility = 'people' AND EXISTS (SELECT 1 FROM public.shared_agent_access s
                                                     WHERE s.agent_id = shared_agents.id AND s.user_id = auth.uid()))))
         OR owner_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS shared_agents_owner_delete ON public.shared_agents;
CREATE POLICY shared_agents_owner_delete ON public.shared_agents
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- Supabase grants new tables to anon and authenticated directly. The public columns only: never the owner, the checks
-- or the link's key. Nobody but the server adds or changes one, so every change is checked again; an owner can take
-- theirs down.
REVOKE ALL ON public.shared_agents FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, purpose, instructions, lens, sees, moderation_status, visibility, built_on, created_at, updated_at)
  ON public.shared_agents TO anon, authenticated;
GRANT DELETE ON public.shared_agents TO authenticated;
GRANT ALL ON public.shared_agents TO service_role;

COMMENT ON TABLE public.shared_agents IS
  'STEP 97: agents people shared for others to run on their own plan, with everyone, with people they picked, or by private link. Never who shared one.';

-- A person sees which agents were shared with them; who else an agent was shared with, only the server knows.
ALTER TABLE public.shared_agent_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shared_agent_access_own_read ON public.shared_agent_access;
CREATE POLICY shared_agent_access_own_read ON public.shared_agent_access
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
REVOKE ALL ON public.shared_agent_access FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shared_agent_access TO authenticated;
GRANT ALL ON public.shared_agent_access TO service_role;

-- ---- Ratings ----------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shared_agent_ratings (
  agent_id    UUID        NOT NULL REFERENCES public.shared_agents(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating      SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, user_id)
);

ALTER TABLE public.shared_agent_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shared_agent_ratings_own_read ON public.shared_agent_ratings;
CREATE POLICY shared_agent_ratings_own_read ON public.shared_agent_ratings
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.shared_agent_ratings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shared_agent_ratings TO authenticated;
GRANT ALL ON public.shared_agent_ratings TO service_role;

-- ---- Reports go to ResourceHub's moderation queue ------------------------------------------------------------------

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.community_reports'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%target_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.community_reports DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.community_reports ADD CONSTRAINT community_reports_target_type_check
  CHECK (target_type IN ('post', 'answer', 'user', 'adapter', 'agent'));

-- The same as STEP 96's, with Remove taking a reported agent down too.
CREATE OR REPLACE FUNCTION public.community_resolve_report(
  p_report_id     UUID,
  p_status        TEXT,
  p_note          TEXT DEFAULT NULL,
  p_remove_target BOOLEAN DEFAULT FALSE,
  p_lock_post     BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_report public.community_reports%ROWTYPE;
BEGIN
  IF v_caller IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('resolved_kept', 'resolved_removed', 'resolved_warned') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_report FROM public.community_reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_report.status <> 'open' THEN
    RAISE EXCEPTION 'Report already resolved' USING ERRCODE = '55000';
  END IF;

  IF p_remove_target AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  ELSIF p_remove_target AND v_report.target_type = 'answer' THEN
    UPDATE public.community_answers
       SET is_deleted = TRUE, deleted_by = v_caller, deleted_at = now()
     WHERE id = v_report.target_id AND is_deleted = FALSE;
  ELSIF p_remove_target AND v_report.target_type = 'adapter' THEN
    UPDATE public.shared_adapters
       SET moderation_status = 'removed'
     WHERE id = v_report.target_id AND moderation_status <> 'removed';
  ELSIF p_remove_target AND v_report.target_type = 'agent' THEN
    UPDATE public.shared_agents
       SET moderation_status = 'removed'
     WHERE id = v_report.target_id AND moderation_status <> 'removed';
  END IF;
  IF p_lock_post AND v_report.target_type = 'post' THEN
    UPDATE public.community_posts
       SET is_locked = TRUE, locked_reason = left(p_note, 500), locked_by = v_caller, locked_at = now()
     WHERE id = v_report.target_id;
  END IF;

  UPDATE public.community_reports
     SET status = p_status, resolved_by = v_caller, resolved_at = now(),
         resolution_note = left(p_note, 1000)
   WHERE id = p_report_id;
END
$$;

REVOKE ALL ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_resolve_report(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

COMMIT;

-- =====================================================================
-- STEP 98 — backend/database/migrations/2026_shared_adapters_browser.sql
-- =====================================================================
-- =====================================================================
-- Models tuned in the browser can be shared too (STEP 98)
--
-- Build my training set, "Approve and tune my model here", tunes Qwen3 0.6B in the person's own browser (frontend
-- lib/tune/). Its adapter is shared like one tuned on a laptop (Share my model, STEP 96): the same checks, the same two
-- files, with Qwen/Qwen3-0.6B as its base model, and it's used, or tuned further, in the browser (Community models).
-- Only the list of base models changes: STEP 96 allowed the laptop scripts' two.
--
-- Safe to run twice.
-- =====================================================================
BEGIN;

-- STEP 96 wrote the rule inline, so Postgres named it; whatever its name, the rule on base_model goes, then the new one.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.shared_adapters'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%base_model%'
  LOOP
    EXECUTE format('ALTER TABLE public.shared_adapters DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.shared_adapters ADD CONSTRAINT shared_adapters_base_model_check
  CHECK (base_model IN ('mlx-community/Llama-3.2-1B-Instruct-bf16',
                        'mlx-community/Llama-3.2-3B-Instruct-bf16',
                        'Qwen/Qwen3-0.6B'));

COMMENT ON COLUMN public.shared_adapters.base_model IS
  'STEP 98: the model it was tuned from: Llama 3.2 1B or 3B (the laptop scripts), or Qwen3 0.6B (tuned in the browser).';

COMMIT;

-- ============================================================================
-- STEP 99 — backend/database/migrations/2026_public_ratings.sql
-- ============================================================================
-- STEP 99: only real people's ratings are shown (removing fake reviews, November 2026).
--
-- Until November 2026, ratings from test, QA, seed and made-up (synthetic) accounts (profiles.internal_account,
-- STEP 93, and profiles.is_synthetic) were most of ResourceHub's ratings, and every page showed them as community ratings:
-- averages, counts, the Rating Breakdown, search order. STEP 93 kept them out of the recommender only
-- (recommendation_ratings, "the ratings people see are unchanged"). Now they are kept out of everything people see,
-- and everything worked out from ratings: search, a service's standing (rating_sweep), Users' Choice, wait times.
--
-- How, in one place rather than in each of the forty places that read ratings:
--   1. The table is renamed public.ratings_all and keeps every rating. Nothing is deleted.
--   2. public.ratings becomes a view of it without the ratings of test and made-up accounts, except that a person
--      still sees their own. Code and functions that read "public.ratings" by name (the apps, the service role,
--      SECURITY DEFINER functions, crons) get the view, so none of them needs changing. Writes go through it to the
--      table (it is a simple view), with the table's row-level security, so the rules on who may rate are unchanged.
--   3. Row-level security on ratings_all reads the same way, for anyone who asks for ratings_all directly.
--   4. The wait-time trigger, which runs as the person who rated, now leaves their own rating out when they are a
--      test account (the view would let a test account's own rating into a shared figure).
--
-- After this, a migration that changes the ratings table changes public.ratings_all; the view selects the columns
-- the table has today, so a new column needs the view re-made too.
-- Safe to run twice.

BEGIN;

-- Does this person's rating count in public? Not a test, QA, seed or made-up account. SECURITY DEFINER because
-- profiles' own security hides other people's rows, which would make every rating look public. is_synthetic is read
-- through to_jsonb because only some databases have it (ResourceHub's add-profile-preferences.sql added it).
CREATE OR REPLACE FUNCTION public.rating_counts_publicly(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_user
      AND (coalesce(p.internal_account, false) OR coalesce((to_jsonb(p) ->> 'is_synthetic')::boolean, false))
  )
$$;

REVOKE ALL ON FUNCTION public.rating_counts_publicly(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rating_counts_publicly(UUID) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.rating_counts_publicly(UUID) IS
  'STEP 99: true unless the account is a test, QA, seed or made-up one (profiles.internal_account or is_synthetic). Their ratings are kept, and shown only to themselves.';

-- 1 and 2. The table becomes ratings_all, and ratings the view of it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'ratings' AND c.relkind = 'r') THEN
    ALTER TABLE public.ratings RENAME TO ratings_all;
  END IF;
END $$;

CREATE OR REPLACE VIEW public.ratings WITH (security_invoker = true) AS
SELECT r.*
FROM public.ratings_all r
WHERE public.rating_counts_publicly(r.user_id) OR r.user_id = auth.uid();

REVOKE ALL ON public.ratings FROM PUBLIC;
GRANT SELECT ON public.ratings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ratings TO authenticated;
GRANT ALL ON public.ratings TO service_role;

COMMENT ON VIEW public.ratings IS
  'STEP 99: the ratings people see: every rating in ratings_all except those of test, QA, seed and made-up accounts, which only their own author sees. Writes go to ratings_all.';
COMMENT ON TABLE public.ratings_all IS
  'STEP 99: every rating, including test and made-up accounts''. Read public.ratings (the view) for anything people see.';

-- 3. The same rule for anyone reading ratings_all directly (every reading policy, whatever its name, is replaced).
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT polname FROM pg_policy WHERE polrelid = 'public.ratings_all'::regclass AND polcmd = 'r'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.ratings_all', p.polname);
  END LOOP;
END $$;

CREATE POLICY ratings_read_real_people ON public.ratings_all
  FOR SELECT USING (public.rating_counts_publicly(user_id) OR user_id = auth.uid());

-- 4. Wait times, from real people's ratings only (it runs as whoever rated).
CREATE OR REPLACE FUNCTION public.resource_wait_from_ratings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r UUID := coalesce(NEW.resource_id, OLD.resource_id);
  order_of TEXT[] := ARRAY['no_wait', 'under_1_month', '1_3_months', '3_6_months', '6_12_months', 'over_1_year'];
  answers INTEGER[];
  n INTEGER;
BEGIN
  SELECT array_agg(array_position(order_of, rt.wait_bucket) ORDER BY array_position(order_of, rt.wait_bucket))
    INTO answers
    FROM public.ratings_all rt
   WHERE rt.resource_id = r AND rt.wait_bucket IS NOT NULL AND rt.created_at > now() - interval '2 years'
     AND public.rating_counts_publicly(rt.user_id);
  n := coalesce(array_length(answers, 1), 0);
  UPDATE public.resources
     SET wait_reported = CASE WHEN n = 0 THEN NULL ELSE order_of[answers[(n + 1) / 2]] END,
         wait_reports = n
   WHERE id = r;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.resource_wait_from_ratings() FROM PUBLIC, anon, authenticated;

-- The figures already worked out from ratings, worked out again without test accounts' (on 8 November there were
-- none to change: no Users' Choice winners, no reported waits, one service in good standing).
UPDATE public.resources res
   SET wait_reports = 0, wait_reported = NULL
 WHERE coalesce(res.wait_reports, 0) > 0
   AND NOT EXISTS (SELECT 1 FROM public.ratings_all rt
                   WHERE rt.resource_id = res.id AND rt.wait_bucket IS NOT NULL AND public.rating_counts_publicly(rt.user_id));
DELETE FROM public.users_choice WHERE period = to_char(now() AT TIME ZONE 'America/Toronto', 'YYYY-MM');

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 100 — backend/database/migrations/2026_movement_paths_only.sql
-- The order of pages opened (profiles.movement) keeps addresses only: what followed a "?" or "#" (searches, the codes
-- in links that work without signing in) is taken off the logs already saved. Does nothing where the column doesn't
-- exist. Safe to run twice.
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'movement'
  ) THEN
    RAISE NOTICE 'profiles.movement does not exist here: nothing to do';
    RETURN;
  END IF;

  EXECUTE $sql$
    UPDATE public.profiles p
    SET movement = jsonb_set(
      p.movement,
      '{visits}',
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'path', split_part(split_part(v ->> 'path', '?', 1), '#', 1),
            'label', COALESCE(v ->> 'label', ''),
            'at', COALESCE(v ->> 'at', '')
          ) ORDER BY t.ord)
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p.movement -> 'visits') = 'array' THEN p.movement -> 'visits' ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS t(v, ord)
        WHERE jsonb_typeof(v) = 'object' AND jsonb_typeof(v -> 'path') = 'string'
      ), '[]'::jsonb)
    )
    WHERE jsonb_typeof(p.movement) = 'object'
      AND jsonb_typeof(p.movement -> 'visits') = 'array'
  $sql$;
END $$;

-- ============================================================================
-- STEP 101 — backend/database/migrations/2026_ai_safety_events.sql
-- What the safety check on the assistant and on agents found and did, as counts: no words, no account, the time
-- to the hour. Written by the server; read by the team (is_admin) on /admin/ai-safety. Safe to run twice.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_safety_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT date_trunc('hour', now()),
  surface     text NOT NULL CHECK (surface IN ('assistant', 'agent')),
  direction   text NOT NULL CHECK (direction IN ('person', 'reply')),
  severity    smallint NOT NULL CHECK (severity BETWEEN 0 AND 4),
  category    text NOT NULL CHECK (category IN ('none', 'care', 'personal_info', 'sexual', 'violence', 'hate_harassment',
                                                'dangerous', 'jailbreak', 'exploitation', 'medical_advice')),
  action      text NOT NULL CHECK (action IN ('allow', 'hide', 'steer', 'care', 'rewritten', 'dropped')),
  checked_by  text NOT NULL CHECK (checked_by IN ('openai', 'rules', 'unavailable')),
  hidden      text[] CHECK (hidden IS NULL OR hidden <@ ARRAY['email', 'phone', 'id_number', 'address', 'password']::text[])
);

-- The hour, whatever the server sends: a time to the second could be matched with other records.
CREATE OR REPLACE FUNCTION public.ai_safety_events_to_the_hour()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.created_at := date_trunc('hour', now());
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ai_safety_events_to_the_hour() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ai_safety_events_to_the_hour ON public.ai_safety_events;
CREATE TRIGGER trg_ai_safety_events_to_the_hour
  BEFORE INSERT OR UPDATE ON public.ai_safety_events
  FOR EACH ROW EXECUTE FUNCTION public.ai_safety_events_to_the_hour();

CREATE INDEX IF NOT EXISTS ai_safety_events_created_at ON public.ai_safety_events (created_at DESC);

-- Nobody signed in writes or changes a line; the team reads them.
ALTER TABLE public.ai_safety_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_safety_events FROM anon, authenticated;
GRANT SELECT ON public.ai_safety_events TO authenticated;
DROP POLICY IF EXISTS ai_safety_events_team_reads ON public.ai_safety_events;
CREATE POLICY ai_safety_events_team_reads ON public.ai_safety_events
  FOR SELECT TO authenticated
  USING (public.is_admin());

COMMENT ON TABLE public.ai_safety_events IS
  'STEP 101: what the safety check on the assistant and on agents found and did (core/moderation.py), as counts: no words, no account, the time to the hour. Written by the server; read by the team.';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 102 — backend/database/migrations/2026_organization_safety.sql
-- Groups for the safety check: a group's own crisis lines, the counts carry the person's groups (never the
-- person), a group's leaders see its weekly counts (10+ members, 1s and 2s hidden), and two fixes to STEP 17:
-- join codes aren't readable from the browser, and each person reads their own membership rows. Safe to run twice.
-- ============================================================================
BEGIN;

-- 1. A group's own crisis lines: [{"name", "how", "tel", "sms", "smsBody"}], at most 5.
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS crisis_lines jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.organizations DROP CONSTRAINT IF EXISTS organizations_crisis_lines_check;
ALTER TABLE public.organizations ADD CONSTRAINT organizations_crisis_lines_check
  CHECK (CASE WHEN jsonb_typeof(crisis_lines) = 'array' THEN jsonb_array_length(crisis_lines) <= 5 ELSE false END);

-- 2. The counts carry the person's groups, and the journal is counted too.
ALTER TABLE public.ai_safety_events
  ADD COLUMN IF NOT EXISTS org_ids uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS ai_safety_events_org_ids ON public.ai_safety_events USING GIN (org_ids);
ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_surface_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_surface_check
  CHECK (surface IN ('assistant', 'agent', 'journal'));

-- 3. A group's counts, for its leaders and the team.
CREATE OR REPLACE FUNCTION public.organization_safety_counts(p_org uuid, p_days int DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  minimum CONSTANT int := 10;    -- members a group needs before its counts are shown
  smallest CONSTANT int := 3;    -- a count of 1 or 2 is shown as "fewer than 3"
  members int;
  span int := LEAST(GREATEST(COALESCE(p_days, 90), 7), 365);
  result jsonb;
BEGIN
  IF NOT (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.organization_members m
     WHERE m.org_id = p_org AND m.user_id = auth.uid() AND m.role = 'leader')) THEN
    RAISE EXCEPTION 'Only this group''s leaders can see its counts.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT count(*) INTO members FROM public.organization_members WHERE org_id = p_org;
  IF members < minimum THEN
    RETURN jsonb_build_object('members', members, 'enough', false, 'minimum', minimum, 'smallest', smallest, 'days', span);
  END IF;

  WITH ev AS (
    SELECT date_trunc('week', created_at)::date AS week,
           CASE WHEN checked_by = 'unavailable' AND action = 'allow' THEN 'unchecked' ELSE action END AS action
      FROM public.ai_safety_events
     WHERE p_org = ANY (org_ids) AND created_at >= now() - make_interval(days => span)
  ), weeks AS (
    SELECT week,
           count(*) FILTER (WHERE action = 'care') AS care,
           count(*) FILTER (WHERE action = 'steer') AS steer,
           count(*) FILTER (WHERE action = 'hide') AS hide,
           count(*) FILTER (WHERE action IN ('rewritten', 'dropped')) AS answers,
           count(*) FILTER (WHERE action = 'unchecked') AS unchecked
      FROM ev GROUP BY week
  ), totals AS (
    SELECT count(*) FILTER (WHERE action = 'care') AS care,
           count(*) FILTER (WHERE action = 'steer') AS steer,
           count(*) FILTER (WHERE action = 'hide') AS hide,
           count(*) FILTER (WHERE action IN ('rewritten', 'dropped')) AS answers,
           count(*) FILTER (WHERE action = 'unchecked') AS unchecked
      FROM ev
  )
  SELECT jsonb_build_object(
    'members', members, 'enough', true, 'minimum', minimum, 'smallest', smallest, 'days', span,
    'totals', (SELECT jsonb_build_object(
        'care',      CASE WHEN t.care      BETWEEN 1 AND smallest - 1 THEN NULL ELSE t.care END,
        'steer',     CASE WHEN t.steer     BETWEEN 1 AND smallest - 1 THEN NULL ELSE t.steer END,
        'hide',      CASE WHEN t.hide      BETWEEN 1 AND smallest - 1 THEN NULL ELSE t.hide END,
        'answers',   CASE WHEN t.answers   BETWEEN 1 AND smallest - 1 THEN NULL ELSE t.answers END,
        'unchecked', CASE WHEN t.unchecked BETWEEN 1 AND smallest - 1 THEN NULL ELSE t.unchecked END)
      FROM totals t),
    'weeks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'week',      w.week,
        'care',      CASE WHEN w.care      BETWEEN 1 AND smallest - 1 THEN NULL ELSE w.care END,
        'steer',     CASE WHEN w.steer     BETWEEN 1 AND smallest - 1 THEN NULL ELSE w.steer END,
        'hide',      CASE WHEN w.hide      BETWEEN 1 AND smallest - 1 THEN NULL ELSE w.hide END,
        'answers',   CASE WHEN w.answers   BETWEEN 1 AND smallest - 1 THEN NULL ELSE w.answers END,
        'unchecked', CASE WHEN w.unchecked BETWEEN 1 AND smallest - 1 THEN NULL ELSE w.unchecked END)
        ORDER BY w.week DESC) FROM weeks w), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.organization_safety_counts(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.organization_safety_counts(uuid, int) TO authenticated;

-- 4a. The join code isn't readable from the browser: every other column is, as before.
REVOKE SELECT ON public.organizations FROM anon, authenticated;
GRANT SELECT (id, slug, name, description, website, logo_url, is_verified, created_at, crisis_lines)
  ON public.organizations TO anon, authenticated;

-- 4b. Each person reads their own membership rows (no recursion).
DROP POLICY IF EXISTS organization_members_read ON public.organization_members;
CREATE POLICY organization_members_read ON public.organization_members
  FOR SELECT USING (user_id = auth.uid());

COMMENT ON COLUMN public.organizations.crisis_lines IS
  'STEP 102: the group''s own crisis lines (for example its campus counselling), shown on its members'' crisis card: [{name, how, tel, sms, smsBody}], at most 5.';
COMMENT ON COLUMN public.ai_safety_events.org_ids IS
  'STEP 102: the groups of the person a line is about, never the person, so each group''s leaders can see its counts (organization_safety_counts).';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 103 — backend/database/migrations/2026_device_safety_checks.sql
-- The safety check's counts can say the check ran on the person's own device (checked_by 'device'). Safe to run twice.
-- ============================================================================
BEGIN;

ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_checked_by_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_checked_by_check
  CHECK (checked_by IN ('openai', 'device', 'rules', 'unavailable'));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 104 — backend/database/migrations/2026_achievement_unlocks.sql
-- Achievements each person has earned, and when (pull request #3). Already in production since 30 October 2026.
-- Safe to run twice.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.achievement_unlocks (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  achievement_id text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

ALTER TABLE public.achievement_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own achievement unlocks" ON public.achievement_unlocks;
CREATE POLICY "Users can read their own achievement unlocks"
  ON public.achievement_unlocks
  FOR SELECT
  USING (auth.uid() = user_id);

REVOKE ALL ON public.achievement_unlocks FROM anon, authenticated;
GRANT SELECT ON public.achievement_unlocks TO authenticated;

COMMENT ON TABLE public.achievement_unlocks IS
  'STEP 104: the achievements each person has earned (frontend/lib/achievements.ts), and when. Written by the server only.';

COMMIT;

NOTIFY pgrst, 'reload schema';


-- ============================================================================
-- STEP 105 — backend/database/migrations/2026_security_fixes.sql
-- The database half of the 17 November 2026 review (the team's private list of what was found)
--
-- Paste it BEFORE the 18 November 2026 code is pushed: the repository is public, and the code shows where these doors
-- were. The code from before it keeps working with this in place; until the new code is live, ResourceHub's "how
-- people with these norms rated it" breakdowns are empty and a trusted person's new listing waits for review.
-- Safe to run twice.
--
--  1. Notifications: only the server creates them (anyone, even signed out, could put one with any link into
--     anyone's bell). People can delete their own.
--  2. Reviewers' details (their conditions, relationships, groups, connection types) leave the public rows of
--     ratings and product reviews for private tables only the server reads. Anyone could read them with the public
--     key, next to the reviewer's account.
--  3. Listings: a person can only add a listing as "pending" and not as "Autinerary's Own", and can't approve
--     their own.
--  4. Venue scans (who scanned which place, and when) are no longer readable by everyone; the sensory summary is
--     still public.
--  5. Pictures: only the person who uploaded a picture can replace it. Ideal Self portraits get a private bucket.
--  6. Banned and suspended accounts can't post, answer, vote, rate, review or comment.
--  7. profiles.email always equals the sign-in email; people could set it to anyone's.
--  8. The ResourceHub reward function: the server only, with the reward kept between -1 and 1.
--  9. Peer vouches: readable only by the two people involved.
-- 10. Columns only the server sets: post locks (moderators only), "helpful" counts, which listing or product a
--     rating is about, verified norms, and a community profile's suspension and karma.
-- 11. The moderation queue gets the columns the code writes; only the server writes it.
-- 12. Journal entries: people can read their own (Life Stats counted them only at night).
-- 13. community_post_view(): counting a Tidbit's views in one step.
-- 14. collab_group_removals: someone removed from a group can't rejoin by themselves.
-- 15. The first version's unused tables are closed to the public key.
-- 16. Columns and a table that only one-off scripts created, so a rebuilt database matches production.
-- ============================================================================
BEGIN;

-- 1. Notifications ------------------------------------------------------------
DROP POLICY IF EXISTS "System can insert notifications" ON public.notifications;
REVOKE INSERT ON public.notifications FROM anon, authenticated;
DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
GRANT DELETE ON public.notifications TO authenticated;

-- 2. Reviewers' details ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rating_rater_context (
  rating_id              UUID PRIMARY KEY,
  rater_diagnostics      JSONB  NOT NULL DEFAULT '{}',
  rater_relationships    JSONB  NOT NULL DEFAULT '{}',
  rater_org_ids          UUID[] NOT NULL DEFAULT '{}',
  rater_connection_types JSONB  NOT NULL DEFAULT '{}',
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.product_review_rater_context (
  review_id              UUID PRIMARY KEY,
  rater_diagnostics      JSONB  NOT NULL DEFAULT '{}',
  rater_relationships    JSONB  NOT NULL DEFAULT '{}',
  rater_org_ids          UUID[] NOT NULL DEFAULT '{}',
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.rating_rater_context ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_review_rater_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rating_rater_context FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.product_review_rater_context FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rating_rater_context TO service_role;
GRANT ALL ON public.product_review_rater_context TO service_role;
COMMENT ON TABLE public.rating_rater_context IS
  'STEP 105: each rater''s details at the time of their rating (conditions and severity, relationships, groups, connection types), by rating id. Server only: the ratings rows keep these columns empty.';
COMMENT ON TABLE public.product_review_rater_context IS
  'STEP 105: each product reviewer''s details at the time of their review, by review id. Server only: product_reviews keeps these columns empty.';

-- What the app writes into a rating or a review goes to the private table, and the row keeps the columns empty.
-- Named zz_ so it runs after any other BEFORE trigger that reads the row. Writers don't change.
CREATE OR REPLACE FUNCTION public.keep_rater_details_private()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target UUID;
BEGIN
  IF TG_TABLE_NAME = 'ratings_all' THEN
    IF TG_OP = 'INSERT' THEN
      -- An upsert that ends up updating the person's existing rating keeps the details under that rating's id.
      SELECT r.id INTO target FROM public.ratings_all r WHERE r.resource_id = NEW.resource_id AND r.user_id = NEW.user_id;
      target := coalesce(target, NEW.id);
      IF NEW.rater_diagnostics IS DISTINCT FROM '{}'::jsonb OR NEW.rater_relationships IS DISTINCT FROM '{}'::jsonb
         OR NEW.rater_org_ids IS DISTINCT FROM '{}'::uuid[] OR NEW.rater_connection_types IS DISTINCT FROM '{}'::jsonb THEN
        INSERT INTO public.rating_rater_context AS c
          (rating_id, rater_diagnostics, rater_relationships, rater_org_ids, rater_connection_types, updated_at)
        VALUES (target, coalesce(NEW.rater_diagnostics, '{}'), coalesce(NEW.rater_relationships, '{}'),
                coalesce(NEW.rater_org_ids, '{}'), coalesce(NEW.rater_connection_types, '{}'), now())
        ON CONFLICT (rating_id) DO UPDATE SET
          rater_diagnostics = EXCLUDED.rater_diagnostics,
          rater_relationships = EXCLUDED.rater_relationships,
          rater_org_ids = EXCLUDED.rater_org_ids,
          rater_connection_types = EXCLUDED.rater_connection_types,
          updated_at = now();
      END IF;
    ELSIF NEW.rater_diagnostics IS DISTINCT FROM OLD.rater_diagnostics OR NEW.rater_relationships IS DISTINCT FROM OLD.rater_relationships
          OR NEW.rater_org_ids IS DISTINCT FROM OLD.rater_org_ids OR NEW.rater_connection_types IS DISTINCT FROM OLD.rater_connection_types THEN
      -- An update keeps what it didn't change.
      INSERT INTO public.rating_rater_context AS c
        (rating_id, rater_diagnostics, rater_relationships, rater_org_ids, rater_connection_types, updated_at)
      VALUES (OLD.id, coalesce(NEW.rater_diagnostics, '{}'), coalesce(NEW.rater_relationships, '{}'),
              coalesce(NEW.rater_org_ids, '{}'), coalesce(NEW.rater_connection_types, '{}'), now())
      ON CONFLICT (rating_id) DO UPDATE SET
        rater_diagnostics = CASE WHEN NEW.rater_diagnostics IS DISTINCT FROM OLD.rater_diagnostics THEN EXCLUDED.rater_diagnostics ELSE c.rater_diagnostics END,
        rater_relationships = CASE WHEN NEW.rater_relationships IS DISTINCT FROM OLD.rater_relationships THEN EXCLUDED.rater_relationships ELSE c.rater_relationships END,
        rater_org_ids = CASE WHEN NEW.rater_org_ids IS DISTINCT FROM OLD.rater_org_ids THEN EXCLUDED.rater_org_ids ELSE c.rater_org_ids END,
        rater_connection_types = CASE WHEN NEW.rater_connection_types IS DISTINCT FROM OLD.rater_connection_types THEN EXCLUDED.rater_connection_types ELSE c.rater_connection_types END,
        updated_at = now();
    END IF;
    NEW.rater_diagnostics := '{}';
    NEW.rater_relationships := '{}';
    NEW.rater_org_ids := '{}';
    NEW.rater_connection_types := '{}';
  ELSIF TG_TABLE_NAME = 'product_reviews' THEN
    IF TG_OP = 'INSERT' THEN
      SELECT pr.id INTO target FROM public.product_reviews pr WHERE pr.product_id = NEW.product_id AND pr.user_id = NEW.user_id;
      target := coalesce(target, NEW.id);
      IF NEW.rater_diagnostics IS DISTINCT FROM '{}'::jsonb OR NEW.rater_relationships IS DISTINCT FROM '{}'::jsonb
         OR NEW.rater_org_ids IS DISTINCT FROM '{}'::uuid[] THEN
        INSERT INTO public.product_review_rater_context AS c
          (review_id, rater_diagnostics, rater_relationships, rater_org_ids, updated_at)
        VALUES (target, coalesce(NEW.rater_diagnostics, '{}'), coalesce(NEW.rater_relationships, '{}'),
                coalesce(NEW.rater_org_ids, '{}'), now())
        ON CONFLICT (review_id) DO UPDATE SET
          rater_diagnostics = EXCLUDED.rater_diagnostics,
          rater_relationships = EXCLUDED.rater_relationships,
          rater_org_ids = EXCLUDED.rater_org_ids,
          updated_at = now();
      END IF;
    ELSIF NEW.rater_diagnostics IS DISTINCT FROM OLD.rater_diagnostics OR NEW.rater_relationships IS DISTINCT FROM OLD.rater_relationships
          OR NEW.rater_org_ids IS DISTINCT FROM OLD.rater_org_ids THEN
      INSERT INTO public.product_review_rater_context AS c
        (review_id, rater_diagnostics, rater_relationships, rater_org_ids, updated_at)
      VALUES (OLD.id, coalesce(NEW.rater_diagnostics, '{}'), coalesce(NEW.rater_relationships, '{}'),
              coalesce(NEW.rater_org_ids, '{}'), now())
      ON CONFLICT (review_id) DO UPDATE SET
        rater_diagnostics = CASE WHEN NEW.rater_diagnostics IS DISTINCT FROM OLD.rater_diagnostics THEN EXCLUDED.rater_diagnostics ELSE c.rater_diagnostics END,
        rater_relationships = CASE WHEN NEW.rater_relationships IS DISTINCT FROM OLD.rater_relationships THEN EXCLUDED.rater_relationships ELSE c.rater_relationships END,
        rater_org_ids = CASE WHEN NEW.rater_org_ids IS DISTINCT FROM OLD.rater_org_ids THEN EXCLUDED.rater_org_ids ELSE c.rater_org_ids END,
        updated_at = now();
    END IF;
    NEW.rater_diagnostics := '{}';
    NEW.rater_relationships := '{}';
    NEW.rater_org_ids := '{}';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_rater_details_private() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.forget_rater_details()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'ratings_all' THEN
    DELETE FROM public.rating_rater_context WHERE rating_id = OLD.id;
  ELSE
    DELETE FROM public.product_review_rater_context WHERE review_id = OLD.id;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.forget_rater_details() FROM PUBLIC, anon, authenticated;

-- What is already there moves now (other triggers off for this one update: it changes nothing else).
INSERT INTO public.rating_rater_context (rating_id, rater_diagnostics, rater_relationships, rater_org_ids, rater_connection_types)
SELECT r.id, r.rater_diagnostics, r.rater_relationships, r.rater_org_ids, r.rater_connection_types
FROM public.ratings_all r
WHERE r.rater_diagnostics <> '{}'::jsonb OR r.rater_relationships <> '{}'::jsonb
   OR r.rater_org_ids <> '{}'::uuid[] OR r.rater_connection_types <> '{}'::jsonb
ON CONFLICT (rating_id) DO UPDATE SET
  rater_diagnostics = EXCLUDED.rater_diagnostics,
  rater_relationships = EXCLUDED.rater_relationships,
  rater_org_ids = EXCLUDED.rater_org_ids,
  rater_connection_types = EXCLUDED.rater_connection_types,
  updated_at = now();
INSERT INTO public.product_review_rater_context (review_id, rater_diagnostics, rater_relationships, rater_org_ids)
SELECT pr.id, pr.rater_diagnostics, pr.rater_relationships, pr.rater_org_ids
FROM public.product_reviews pr
WHERE pr.rater_diagnostics <> '{}'::jsonb OR pr.rater_relationships <> '{}'::jsonb OR pr.rater_org_ids <> '{}'::uuid[]
ON CONFLICT (review_id) DO UPDATE SET
  rater_diagnostics = EXCLUDED.rater_diagnostics,
  rater_relationships = EXCLUDED.rater_relationships,
  rater_org_ids = EXCLUDED.rater_org_ids,
  updated_at = now();

ALTER TABLE public.ratings_all DISABLE TRIGGER USER;
UPDATE public.ratings_all
   SET rater_diagnostics = '{}', rater_relationships = '{}', rater_org_ids = '{}', rater_connection_types = '{}'
 WHERE rater_diagnostics <> '{}'::jsonb OR rater_relationships <> '{}'::jsonb
    OR rater_org_ids <> '{}'::uuid[] OR rater_connection_types <> '{}'::jsonb;
ALTER TABLE public.ratings_all ENABLE TRIGGER USER;
ALTER TABLE public.product_reviews DISABLE TRIGGER USER;
UPDATE public.product_reviews
   SET rater_diagnostics = '{}', rater_relationships = '{}', rater_org_ids = '{}'
 WHERE rater_diagnostics <> '{}'::jsonb OR rater_relationships <> '{}'::jsonb OR rater_org_ids <> '{}'::uuid[];
ALTER TABLE public.product_reviews ENABLE TRIGGER USER;

DROP TRIGGER IF EXISTS zz_keep_rater_details_private ON public.ratings_all;
CREATE TRIGGER zz_keep_rater_details_private
  BEFORE INSERT OR UPDATE ON public.ratings_all
  FOR EACH ROW EXECUTE FUNCTION public.keep_rater_details_private();
DROP TRIGGER IF EXISTS zz_keep_rater_details_private ON public.product_reviews;
CREATE TRIGGER zz_keep_rater_details_private
  BEFORE INSERT OR UPDATE ON public.product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.keep_rater_details_private();
DROP TRIGGER IF EXISTS forget_rater_details ON public.ratings_all;
CREATE TRIGGER forget_rater_details
  AFTER DELETE ON public.ratings_all
  FOR EACH ROW EXECUTE FUNCTION public.forget_rater_details();
DROP TRIGGER IF EXISTS forget_rater_details ON public.product_reviews;
CREATE TRIGGER forget_rater_details
  AFTER DELETE ON public.product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.forget_rater_details();

-- Users' Choice (STEP 82) reads the details from the private tables now, and leaves out anything held for review.
CREATE OR REPLACE FUNCTION public.users_choice_build(p_min INTEGER DEFAULT 3, p_period TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n INTEGER;
  per TEXT := coalesce(p_period, to_char(now() AT TIME ZONE 'America/Toronto', 'YYYY-MM'));
BEGIN
  WITH rated AS (
    -- Services and articles (resources), with each rater's norms and connections.
    SELECT CASE WHEN r2.category = 'commentary' THEN 'article' ELSE 'service' END AS kind,
           lower(coalesce(r2.category, 'other')) AS grouping, rt.resource_id AS item_id, rt.overall_score::numeric AS score,
           coalesce(c.rater_diagnostics, rt.rater_diagnostics, '{}'::jsonb) AS diag,
           coalesce(c.rater_relationships, rt.rater_relationships, '{}'::jsonb) AS rel
    FROM public.ratings rt
    JOIN public.resources r2 ON r2.id = rt.resource_id
    LEFT JOIN public.rating_rater_context c ON c.rating_id = rt.id
    WHERE r2.status = 'approved' AND rt.overall_score IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.moderation_queue mq
                       WHERE mq.item_type = 'rating' AND mq.item_id = rt.id AND mq.status = 'pending')
    UNION ALL
    SELECT 'product', lower(p.category), pr.product_id, pr.rating::numeric,
           coalesce(pc.rater_diagnostics, pr.rater_diagnostics, '{}'::jsonb),
           coalesce(pc.rater_relationships, pr.rater_relationships, '{}'::jsonb)
    FROM public.product_reviews pr
    JOIN public.products p ON p.id = pr.product_id
    LEFT JOIN public.product_review_rater_context pc ON pc.review_id = pr.id
    WHERE p.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.moderation_queue mq
                       WHERE mq.item_type = 'product_review' AND mq.item_id = pr.id AND mq.status = 'pending')
  ), typed AS (
    SELECT kind, grouping, item_id, score, 'norm:' || lower(regexp_replace(k, '[^a-zA-Z0-9]+', '_', 'g')) AS user_type
    FROM rated, LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(diag) = 'object' THEN diag ELSE '{}'::jsonb END) AS k
    UNION ALL
    SELECT kind, grouping, item_id, score, 'connection:' || v
    FROM rated, LATERAL (SELECT DISTINCT value AS v FROM jsonb_each_text(CASE WHEN jsonb_typeof(rel) = 'object' THEN rel ELSE '{}'::jsonb END)) x
    WHERE v IN ('lived', 'direct_support', 'indirect_support', 'ally')
  ), agg AS (
    SELECT kind, grouping, user_type, item_id, round(avg(score), 2) AS average, count(*) AS ratings
    FROM typed GROUP BY kind, grouping, user_type, item_id
    HAVING count(*) >= p_min
  ), best AS (
    SELECT *, row_number() OVER (PARTITION BY kind, grouping, user_type ORDER BY average DESC, ratings DESC, item_id) AS rk FROM agg
  )
  INSERT INTO public.users_choice (period, kind, grouping, user_type, item_id, average, ratings)
  SELECT per, kind, grouping, user_type, item_id, average, ratings FROM best WHERE rk = 1 AND average >= 4
  ON CONFLICT (period, kind, grouping, user_type) DO UPDATE SET item_id = EXCLUDED.item_id, average = EXCLUDED.average, ratings = EXCLUDED.ratings, computed_at = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('period', per, 'winners', n, 'min_ratings', p_min);
END $$;
REVOKE ALL ON FUNCTION public.users_choice_build(INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.users_choice_build(INTEGER, TEXT) TO service_role;

-- 3. Listings -------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can create resources" ON public.resources;
DROP POLICY IF EXISTS resources_insert_pending_own ON public.resources;
CREATE POLICY resources_insert_pending_own ON public.resources
  FOR INSERT TO authenticated
  WITH CHECK (submitted_by = auth.uid() AND status = 'pending' AND NOT coalesce(is_first_party, false));
DROP POLICY IF EXISTS "Users can update own submitted resources" ON public.resources;
CREATE POLICY "Users can update own submitted resources" ON public.resources
  FOR UPDATE TO authenticated
  USING (submitted_by = auth.uid()) WITH CHECK (submitted_by = auth.uid());

-- Whatever a person sends, a listing they add is pending and not the team's own, and an edit keeps its status.
-- Invoker rights on purpose: current_user is 'authenticated' only when a person writes directly (as STEP 68 does).
CREATE OR REPLACE FUNCTION public.pin_resource_server_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'pending';
      NEW.is_first_party := false;
      NEW.submitted_by := auth.uid();
    ELSE
      NEW.status := OLD.status;
      NEW.is_first_party := OLD.is_first_party;
      NEW.submitted_by := OLD.submitted_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pin_resource_server_columns ON public.resources;
CREATE TRIGGER pin_resource_server_columns
  BEFORE INSERT OR UPDATE ON public.resources
  FOR EACH ROW EXECUTE FUNCTION public.pin_resource_server_columns();

-- 4. Venue scans ------------------------------------------------------------------
DROP POLICY IF EXISTS venue_scans_select_all ON public.venue_scans;
DROP POLICY IF EXISTS venue_scans_select_own ON public.venue_scans;
CREATE POLICY venue_scans_select_own ON public.venue_scans
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
-- The summary reads every scan of a venue, and returns times of day and medians, never who or when exactly.
ALTER FUNCTION public.get_venue_sensory(UUID) SECURITY DEFINER;
ALTER FUNCTION public.get_venue_sensory(UUID) SET search_path = public;
REVOKE ALL ON FUNCTION public.get_venue_sensory(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_venue_sensory(UUID) TO anon, authenticated, service_role;

-- 5. Pictures ---------------------------------------------------------------------
DROP POLICY IF EXISTS "resource_images_auth_update" ON storage.objects;
CREATE POLICY "resource_images_auth_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'resource-images' AND owner = auth.uid())
  WITH CHECK (bucket_id = 'resource-images' AND owner = auth.uid());
-- Ideal Self portraits: private, written and read by the server, shown through links that last an hour.
INSERT INTO storage.buckets (id, name, public)
VALUES ('portraits', 'portraits', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

-- 6. Banned and suspended accounts --------------------------------------------------
CREATE OR REPLACE FUNCTION public.refuse_banned_writer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  -- The server (no signed-in person) checks for itself.
  IF me IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = me AND p.role = 'banned')
     OR EXISTS (SELECT 1 FROM public.community_profiles cp
                 WHERE cp.user_id = me AND cp.is_suspended
                   AND (cp.suspended_until IS NULL OR cp.suspended_until > now())) THEN
    RAISE EXCEPTION 'This account can''t post right now.' USING ERRCODE = 'P0001', HINT = 'unavailable';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.refuse_banned_writer() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT * FROM (VALUES
      ('community_posts', 'INSERT'),
      ('community_answers', 'INSERT'),
      ('community_votes', 'INSERT OR UPDATE'),
      ('community_post_ratings', 'INSERT OR UPDATE'),
      ('resource_comments', 'INSERT OR UPDATE'),
      ('ratings_all', 'INSERT OR UPDATE'),
      ('rating_helpful_votes', 'INSERT'),
      ('product_reviews', 'INSERT OR UPDATE')
    ) AS v(tbl, ops)
  LOOP
    IF to_regclass('public.' || t.tbl) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS refuse_banned_writer ON public.%I', t.tbl);
      EXECUTE format('CREATE TRIGGER refuse_banned_writer BEFORE %s ON public.%I FOR EACH ROW EXECUTE FUNCTION public.refuse_banned_writer()', t.ops, t.tbl);
    END IF;
  END LOOP;
END $$;

-- 7. profiles.email -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.own_sign_in_email()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT u.email::text FROM auth.users u WHERE u.id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.own_sign_in_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.own_sign_in_email() TO authenticated, service_role;

-- Anyone's sign-in email, for the server only (a profile the server makes without one gets it).
CREATE OR REPLACE FUNCTION public.sign_in_email_of(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT u.email::text FROM auth.users u WHERE u.id = p_user_id
$$;
REVOKE ALL ON FUNCTION public.sign_in_email_of(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sign_in_email_of(UUID) TO service_role;

-- A person's own write can't set it: an edit keeps it, and a new profile gets their sign-in email. A profile the
-- server makes without an email gets the sign-in email too.
CREATE OR REPLACE FUNCTION public.keep_profile_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.email := OLD.email;
    ELSIF NEW.id = auth.uid() THEN
      NEW.email := public.own_sign_in_email();
    ELSE
      NEW.email := NULL;
    END IF;
  ELSIF TG_OP = 'INSERT' AND NEW.email IS NULL THEN
    NEW.email := public.sign_in_email_of(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS keep_profile_email ON public.profiles;
CREATE TRIGGER keep_profile_email
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.keep_profile_email();

-- When the sign-in email is set or changed, the profile follows. Never blocks a sign-up or an email change.
CREATE OR REPLACE FUNCTION public.sync_profile_email_from_auth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'profiles.email not synced for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_profile_email_from_auth() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sync_profile_email_from_auth ON auth.users;
CREATE TRIGGER sync_profile_email_from_auth
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_email_from_auth();

-- And every profile now: anything set by hand goes back to the sign-in email.
UPDATE public.profiles p
   SET email = u.email
  FROM auth.users u
 WHERE u.id = p.id AND p.email IS DISTINCT FROM u.email;

-- 8. The ResourceHub reward function ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.attribute_servicehub_reward(
    p_user_id     UUID,
    p_resource_id UUID,
    p_reward      REAL,
    p_window_days INTEGER DEFAULT 30
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows_credited INTEGER := 0;
    v_reward REAL := greatest(-1, least(1, p_reward));
BEGIN
    IF p_user_id IS NULL OR p_resource_id IS NULL THEN
        RETURN 0;
    END IF;

    -- Pure no-op when reward is exactly zero. Neutral ratings carry no
    -- learning signal and we don't want to inflate reward_count.
    IF v_reward IS NULL OR v_reward = 0 THEN
        RETURN 0;
    END IF;

    WITH credited AS (
        INSERT INTO public.servicehub_agent_outcomes
            (agent_name, decision_key, reward_sum, reward_count, last_seen)
        SELECT
            d.agent_name,
            d.decision_key,
            v_reward,
            1,
            now()
        FROM public.servicehub_agent_decisions d
        WHERE d.user_id = p_user_id
          AND d.resource_id = p_resource_id
          AND d.decided_at > now() - (least(greatest(coalesce(p_window_days, 30), 1), 90) * INTERVAL '1 day')
        ON CONFLICT (agent_name, decision_key)
        DO UPDATE SET
            reward_sum   = public.servicehub_agent_outcomes.reward_sum + EXCLUDED.reward_sum,
            reward_count = public.servicehub_agent_outcomes.reward_count + 1,
            last_seen    = now()
        RETURNING 1
    )
    SELECT COUNT(*) INTO v_rows_credited FROM credited;

    RETURN v_rows_credited;
END;
$$;
REVOKE ALL ON FUNCTION public.attribute_servicehub_reward(UUID, UUID, REAL, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attribute_servicehub_reward(UUID, UUID, REAL, INTEGER) TO service_role;

-- 9. Peer vouches -----------------------------------------------------------------------
DROP POLICY IF EXISTS peer_vouches_read ON public.peer_vouches;
CREATE POLICY peer_vouches_read ON public.peer_vouches
  FOR SELECT TO authenticated USING (auth.uid() IN (voucher_id, vouchee_id));

-- 10. Columns only the server sets ----------------------------------------------------------
-- A post's lock: moderators and admins only (people kept a column grant for it, so an author could unlock).
CREATE OR REPLACE FUNCTION public.guard_post_lock()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.is_locked IS DISTINCT FROM OLD.is_locked
          OR NEW.locked_reason IS DISTINCT FROM OLD.locked_reason
          OR NEW.locked_by IS DISTINCT FROM OLD.locked_by
          OR NEW.locked_at IS DISTINCT FROM OLD.locked_at)
     AND NOT public.is_admin()
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'moderator') THEN
    RAISE EXCEPTION 'Only the team can lock or unlock a post.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_post_lock ON public.community_posts;
CREATE TRIGGER guard_post_lock
  BEFORE UPDATE ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.guard_post_lock();

-- A rating or a product review: its "helpful" count (kept by the votes table's trigger), and which listing or
-- product and whose it is, can't be changed by its author.
CREATE OR REPLACE FUNCTION public.pin_rating_server_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.helpful_count := 0;
    ELSE
      NEW.helpful_count := OLD.helpful_count;
      NEW.resource_id := OLD.resource_id;
      NEW.user_id := OLD.user_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pin_rating_server_columns ON public.ratings_all;
CREATE TRIGGER pin_rating_server_columns
  BEFORE INSERT OR UPDATE ON public.ratings_all
  FOR EACH ROW EXECUTE FUNCTION public.pin_rating_server_columns();

CREATE OR REPLACE FUNCTION public.pin_product_review_server_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.helpful_count := 0;
    ELSE
      NEW.helpful_count := OLD.helpful_count;
      NEW.product_id := OLD.product_id;
      NEW.user_id := OLD.user_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pin_product_review_server_columns ON public.product_reviews;
CREATE TRIGGER pin_product_review_server_columns
  BEFORE INSERT OR UPDATE ON public.product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.pin_product_review_server_columns();

-- A norm marked verified (by a professional or a group) is verified by the server, not by its owner.
CREATE OR REPLACE FUNCTION public.pin_norm_verification()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.verification_method := 'self';
      NEW.verified_at := NULL;
      NEW.verified_by_org_id := NULL;
    ELSE
      NEW.verification_method := OLD.verification_method;
      NEW.verified_at := OLD.verified_at;
      NEW.verified_by_org_id := OLD.verified_by_org_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pin_norm_verification ON public.user_barriers;
CREATE TRIGGER pin_norm_verification
  BEFORE INSERT OR UPDATE ON public.user_barriers
  FOR EACH ROW EXECUTE FUNCTION public.pin_norm_verification();

-- A suspension, and karma, are set by the team and the app: the profile's owner could clear their own suspension
-- (its FOR ALL owner policy covers every column).
CREATE OR REPLACE FUNCTION public.pin_community_profile_standing()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_suspended := false;
      NEW.suspended_until := NULL;
      NEW.suspended_reason := NULL;
      NEW.karma := 0;
    ELSE
      NEW.is_suspended := OLD.is_suspended;
      NEW.suspended_until := OLD.suspended_until;
      NEW.suspended_reason := OLD.suspended_reason;
      NEW.karma := OLD.karma;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pin_community_profile_standing ON public.community_profiles;
CREATE TRIGGER pin_community_profile_standing
  BEFORE INSERT OR UPDATE ON public.community_profiles
  FOR EACH ROW EXECUTE FUNCTION public.pin_community_profile_standing();

-- 11. The moderation queue ---------------------------------------------------------------------
ALTER TABLE public.moderation_queue
  ADD COLUMN IF NOT EXISTS submitted_by UUID,
  ADD COLUMN IF NOT EXISTS agent_decision TEXT,
  ADD COLUMN IF NOT EXISTS agent_confidence NUMERIC,
  ADD COLUMN IF NOT EXISTS agent_reasons JSONB,
  ADD COLUMN IF NOT EXISTS review_notes TEXT,
  ADD COLUMN IF NOT EXISTS admin_override BOOLEAN;
CREATE INDEX IF NOT EXISTS moderation_queue_submitted_by_idx ON public.moderation_queue (submitted_by);
CREATE INDEX IF NOT EXISTS moderation_queue_pending_idx ON public.moderation_queue (created_at DESC) WHERE status = 'pending';
-- "Is this rating or review held?" (servicehub-mvp/lib/moderation/queue.ts)
CREATE INDEX IF NOT EXISTS moderation_queue_item_idx ON public.moderation_queue (item_type, item_id, status);
REVOKE INSERT, UPDATE, DELETE ON public.moderation_queue FROM anon, authenticated;

-- 12. Journal entries: your own -------------------------------------------------------------------
DROP POLICY IF EXISTS reflections_read_own ON public.reflections;
CREATE POLICY reflections_read_own ON public.reflections
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- 13. A Tidbit's views, counted in one step ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.community_post_view(p_post_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.community_posts
     SET view_count = view_count + 1
   WHERE id = p_post_id AND is_deleted = FALSE AND status = 'published';
$$;
REVOKE ALL ON FUNCTION public.community_post_view(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.community_post_view(UUID) TO anon, authenticated, service_role;

-- 14. Removed from a group ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.collab_group_removals (
  group_id   UUID NOT NULL REFERENCES public.collab_groups(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  removed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
ALTER TABLE public.collab_group_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collab_group_removals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.collab_group_removals TO service_role;
COMMENT ON TABLE public.collab_group_removals IS
  'STEP 105: people a group''s leader removed. They can''t rejoin by themselves (app/api/collab-groups/membership). Server only.';

-- 15. The first version's unused tables (database/schema.sql): nothing uses them, so nobody reads or writes
--     them with the public key.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'paths', 'races', 'milestones', 'tasks', 'stats', 'tools', 'milestone_tools',
                           'recommended_choices', 'motivation_wheels', 'agent_responses', 'connections', 'reflection_questions']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

-- 16. Made by one-off scripts until now (servicehub-mvp/scripts), so a rebuilt database matches production.
--     The two vector search functions are in servicehub-mvp/lib/supabase/vector-functions.sql: run that file on a
--     new database (not repeated here, so production's own versions aren't replaced).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_synthetic BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS movement JSONB DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS idx_profiles_preferences ON public.profiles USING gin (preferences);
CREATE INDEX IF NOT EXISTS idx_profiles_movement ON public.profiles USING gin (movement);
CREATE TABLE IF NOT EXISTS public.recommendation_memory (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL,
  summary JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recommendation_memory_user_idx ON public.recommendation_memory (user_id, created_at DESC);
ALTER TABLE public.recommendation_memory ENABLE ROW LEVEL SECURITY;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 106 — backend/database/migrations/2026_stream_safety_surface.sql
-- The safety check's counts can include Stream (surface 'stream'). Safe to run twice.
-- ============================================================================
-- STEP 106 — the safety check's counts can include Stream (backend api/routes/stream.py: making sense of a message,
-- from the Humber FAST team's prototype; December 2026). Stream checks what's pasted and what it explains as the
-- assistant does, and records the same counts, never the words. Until this, its lines are refused
-- (ai_safety_events.surface allowed only 'assistant', 'agent' and 'journal'), so they aren't counted; nothing else
-- depends on them. Nothing else changes. Safe to run twice.
BEGIN;

ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_surface_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_surface_check
  CHECK (surface IN ('assistant', 'agent', 'journal', 'stream'));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- STEP 107 — backend/database/migrations/2026_island_company.sql
-- Quiet company on the island (December 2026; docs/island-2026-12.md): your friends' hares on their own islands,
-- seen only when you have both said yes, with cheers and no chat.
--
-- Paste it any time. Nothing in the app uses it until the island's quiet company is built, so nobody sees a change
-- when it goes in. Run after STEP 66 (it uses check_people_pair, connected_pair and blocked_pair). Safe to run twice.
--
-- 1. island_company: who you'd keep company with. Your row (you, them) says "they may see my hare on my island and
--    send me cheers". Only with someone a connection links you to (any kind, accepted) and where neither of you has
--    blocked the other (check_people_pair, STEP 66). You see each other only when you have both chosen each other.
--    Nobody is told that someone chose them, and only you can read your choices.
-- 2. island_presence: whether you are on your island now, today or earlier, and your character's look if you share
--    it (the same choices as setup's Character step, so no free text). There is a row only while you have chosen
--    someone: choose nobody and it is deleted. Written only by island_here() and island_quiet().
--    island_quiet(TRUE) hides you from everyone you chose, and them from you, without forgetting your choices.
-- 3. island_company_now(): the people keeping you company, with their name, picture and look, and whether they are
--    on their island now (the last 5 minutes), today or earlier. Never the exact time.
-- 4. island_cheers: a cheer is one of five kinds (wave, cheer, proud, keep_going, rest_well) and has no text. Only
--    between two people who chose each other and neither of whom has gone quiet. At most 20 a day to one person and
--    100 an hour in all. Only the two people can read a cheer; the person it was sent to marks theirs seen
--    (island_cheers_seen()). Cheers are deleted after 30 days.
-- 5. When a connection ends, or one person blocks the other (block_user), their choices of each other and the cheers
--    between them are deleted, so being connected again starts from no.
-- ============================================================================
BEGIN;

-- 1. Who you'd keep company with ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.island_company (
  owner_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id  UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CONSTRAINT island_company_not_self CHECK (owner_id <> friend_id)
);

CREATE INDEX IF NOT EXISTS island_company_friend_idx ON public.island_company (friend_id);

COMMENT ON TABLE public.island_company IS
  'Quiet company (STEP 107): owner_id lets friend_id see their hare on their island and send them cheers. Seen only when both have chosen each other. Only the owner can read their rows.';

-- 2. Whether you're on your island, and your character's look ---------------------
-- The look is setup's character (frontend/lib/avatar.ts): these six choices, each an id like "shortCurly" or a colour
-- like "724133". Nothing else, so it can't carry a message.
CREATE OR REPLACE FUNCTION public.island_look_ok(look JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN look IS NULL THEN TRUE
    WHEN jsonb_typeof(look) <> 'object' THEN FALSE
    ELSE NOT EXISTS (
      SELECT 1
        FROM jsonb_each(look) AS e(k, v)
       WHERE e.k NOT IN ('hairStyle', 'hairColor', 'skinColor', 'accessory', 'facialHair', 'clothing')
          OR jsonb_typeof(e.v) <> 'string'
          OR (e.v #>> '{}') !~ '^[A-Za-z0-9]{1,32}$'
    )
  END
$$;

REVOKE ALL ON FUNCTION public.island_look_ok(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.island_look_ok(JSONB) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.island_presence (
  user_id      UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  hidden       BOOLEAN     NOT NULL DEFAULT FALSE,
  look         JSONB,
  CONSTRAINT island_presence_look_check CHECK (public.island_look_ok(look))
);

COMMENT ON TABLE public.island_presence IS
  'Quiet company (STEP 107): when someone was last on their island, whether they have gone quiet, and the character look they share. A row exists only while they have chosen someone in island_company. Written only by island_here() and island_quiet().';

-- 3. Cheers ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.island_cheers (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at     TIMESTAMPTZ,
  CONSTRAINT island_cheers_not_self CHECK (sender_id <> receiver_id),
  CONSTRAINT island_cheers_kind_check CHECK (kind IN ('wave', 'cheer', 'proud', 'keep_going', 'rest_well'))
);

CREATE INDEX IF NOT EXISTS island_cheers_receiver_idx ON public.island_cheers (receiver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS island_cheers_sender_idx ON public.island_cheers (sender_id, receiver_id, created_at DESC);

COMMENT ON TABLE public.island_cheers IS
  'Quiet company (STEP 107): a cheer from one hare to another, one of five kinds, with no text. Only between two people keeping each other company. Deleted after 30 days.';

-- 4. Are two people keeping each other company? -----------------------------------
-- Both chose each other, both are using it and neither has gone quiet, they are still connected, and neither has
-- blocked the other.
CREATE OR REPLACE FUNCTION public.island_company_pair(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    a <> b
    AND EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = a AND friend_id = b)
    AND EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = b AND friend_id = a)
    AND EXISTS (SELECT 1 FROM public.island_presence WHERE user_id = a AND NOT hidden)
    AND EXISTS (SELECT 1 FROM public.island_presence WHERE user_id = b AND NOT hidden)
    AND public.connected_pair(a, b)
    AND NOT public.blocked_pair(a, b),
    FALSE)
$$;

REVOKE ALL ON FUNCTION public.island_company_pair(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Forget everything between two people (a connection ended, or a block).
CREATE OR REPLACE FUNCTION public.island_company_forget(a UUID, b UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.island_company
   WHERE (owner_id = a AND friend_id = b) OR (owner_id = b AND friend_id = a);
  DELETE FROM public.island_cheers
   WHERE (sender_id = a AND receiver_id = b) OR (sender_id = b AND receiver_id = a);
$$;

REVOKE ALL ON FUNCTION public.island_company_forget(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 5. Choosing someone ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_new_island_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.owner_id, NEW.friend_id);
  IF (SELECT count(*) FROM public.island_company WHERE owner_id = NEW.owner_id) >= 500 THEN
    RAISE EXCEPTION 'You have chosen as many people as you can' USING ERRCODE = 'P0001', HINT = 'too_many';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.check_new_island_company() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_check_new_island_company ON public.island_company;
CREATE TRIGGER trg_check_new_island_company
  BEFORE INSERT ON public.island_company
  FOR EACH ROW EXECUTE FUNCTION public.check_new_island_company();

-- Your presence row comes with your first choice and goes with your last.
CREATE OR REPLACE FUNCTION public.island_company_presence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.island_presence (user_id) VALUES (NEW.owner_id) ON CONFLICT (user_id) DO NOTHING;
  ELSIF NOT EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = OLD.owner_id) THEN
    DELETE FROM public.island_presence WHERE user_id = OLD.owner_id;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_presence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_presence ON public.island_company;
CREATE TRIGGER trg_island_company_presence
  AFTER INSERT OR DELETE ON public.island_company
  FOR EACH ROW EXECUTE FUNCTION public.island_company_presence();

-- 6. A connection that ends, or a block, forgets the pair -------------------------
CREATE OR REPLACE FUNCTION public.island_company_on_connection_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.target_user_id IS NOT NULL AND NOT public.connected_pair(OLD.owner_id, OLD.target_user_id) THEN
    PERFORM public.island_company_forget(OLD.owner_id, OLD.target_user_id);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_on_connection_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_connection ON public.social_connections;
CREATE TRIGGER trg_island_company_connection
  AFTER DELETE OR UPDATE OF status, target_user_id ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.island_company_on_connection_change();

CREATE OR REPLACE FUNCTION public.island_company_on_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.island_company_forget(NEW.blocker_id, NEW.blocked_id);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_on_block() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_block ON public.user_blocks;
CREATE TRIGGER trg_island_company_block
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.island_company_on_block();

-- 7. Sending a cheer ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_new_island_cheer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.island_company_pair(NEW.sender_id, NEW.receiver_id) THEN
    RAISE EXCEPTION 'Only with someone keeping you company' USING ERRCODE = 'P0001', HINT = 'not_company';
  END IF;
  IF (SELECT count(*) FROM public.island_cheers
       WHERE sender_id = NEW.sender_id AND receiver_id = NEW.receiver_id
         AND created_at > now() - interval '1 day') >= 20
     OR (SELECT count(*) FROM public.island_cheers
          WHERE sender_id = NEW.sender_id AND created_at > now() - interval '1 hour') >= 100 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  -- Cheers last 30 days.
  DELETE FROM public.island_cheers
   WHERE (receiver_id = NEW.receiver_id OR sender_id = NEW.sender_id)
     AND created_at < now() - interval '30 days';
  NEW.created_at := now();
  NEW.seen_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.check_new_island_cheer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_check_new_island_cheer ON public.island_cheers;
CREATE TRIGGER trg_check_new_island_cheer
  BEFORE INSERT ON public.island_cheers
  FOR EACH ROW EXECUTE FUNCTION public.check_new_island_cheer();

-- 8. Who may read and write what ----------------------------------------------------
ALTER TABLE public.island_company ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.island_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.island_cheers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "island_company_read_own" ON public.island_company;
CREATE POLICY "island_company_read_own" ON public.island_company
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_company_choose_as_self" ON public.island_company;
CREATE POLICY "island_company_choose_as_self" ON public.island_company
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_company_unchoose_own" ON public.island_company;
CREATE POLICY "island_company_unchoose_own" ON public.island_company
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_presence_read_own" ON public.island_presence;
CREATE POLICY "island_presence_read_own" ON public.island_presence
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "island_cheers_read_own" ON public.island_cheers;
CREATE POLICY "island_cheers_read_own" ON public.island_cheers
  FOR SELECT TO authenticated
  USING (auth.uid() IN (sender_id, receiver_id));

DROP POLICY IF EXISTS "island_cheers_send_as_self" ON public.island_cheers;
CREATE POLICY "island_cheers_send_as_self" ON public.island_cheers
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid());

REVOKE ALL ON public.island_company, public.island_presence, public.island_cheers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.island_company TO authenticated;
GRANT SELECT ON public.island_presence TO authenticated;
GRANT SELECT, INSERT ON public.island_cheers TO authenticated;

-- 9. What the island calls ----------------------------------------------------------
-- While the island is open: "I'm here", and optionally the look to share ('{}' stops sharing it). Answers 'here',
-- 'quiet' (gone quiet: nothing is recorded) or 'off' (nobody chosen yet: nothing is recorded).
CREATE OR REPLACE FUNCTION public.island_here(my_look JSONB DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  quiet BOOLEAN;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF my_look IS NOT NULL AND NOT public.island_look_ok(my_look) THEN
    RAISE EXCEPTION 'That look is not one of the character choices' USING ERRCODE = '22023', HINT = 'bad_look';
  END IF;
  SELECT p.hidden INTO quiet FROM public.island_presence p WHERE p.user_id = me;
  IF NOT FOUND THEN
    RETURN 'off';
  END IF;
  IF quiet THEN
    RETURN 'quiet';
  END IF;
  UPDATE public.island_presence p
     SET last_seen_at = now(),
         look = CASE WHEN my_look IS NULL THEN p.look WHEN my_look = '{}'::jsonb THEN NULL ELSE my_look END
   WHERE p.user_id = me;
  RETURN 'here';
END;
$$;

COMMENT ON FUNCTION public.island_here(JSONB) IS
  'Quiet company (STEP 107): the island says the signed-in person is on it, now, and optionally the character look they share. Answers here, quiet or off.';

-- Go quiet (TRUE) or come back (FALSE), without forgetting who you chose. Answers 'quiet', 'here' or 'off'.
CREATE OR REPLACE FUNCTION public.island_quiet(go_quiet BOOLEAN)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  UPDATE public.island_presence p
     SET hidden = coalesce(go_quiet, TRUE),
         last_seen_at = CASE WHEN coalesce(go_quiet, TRUE) THEN p.last_seen_at ELSE now() END
   WHERE p.user_id = me;
  IF NOT FOUND THEN
    RETURN 'off';
  END IF;
  RETURN CASE WHEN coalesce(go_quiet, TRUE) THEN 'quiet' ELSE 'here' END;
END;
$$;

COMMENT ON FUNCTION public.island_quiet(BOOLEAN) IS
  'Quiet company (STEP 107): hide from everyone you chose, and them from you (TRUE), or come back (FALSE). Your choices are kept.';

-- The people keeping you company: name, picture, look, and now / today / earlier. Empty while you've gone quiet.
CREATE OR REPLACE FUNCTION public.island_company_now()
RETURNS TABLE (friend_id UUID, name TEXT, avatar_emoji TEXT, avatar_url TEXT, look JSONB, seen TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.friend_id,
         coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.full_name), ''), 'A friend'),
         pr.avatar_emoji,
         pr.avatar_url,
         fp.look,
         CASE WHEN fp.last_seen_at > now() - interval '5 minutes' THEN 'now'
              WHEN fp.last_seen_at > now() - interval '1 day' THEN 'today'
              ELSE 'earlier' END
    FROM public.island_company c
    JOIN public.island_presence fp ON fp.user_id = c.friend_id
    LEFT JOIN public.profiles pr ON pr.id = c.friend_id
   WHERE c.owner_id = auth.uid()
     AND public.island_company_pair(c.owner_id, c.friend_id)
   ORDER BY (fp.last_seen_at > now() - interval '5 minutes') DESC,
            (fp.last_seen_at > now() - interval '1 day') DESC,
            2
$$;

COMMENT ON FUNCTION public.island_company_now() IS
  'Quiet company (STEP 107): the people keeping the signed-in person company (both chose each other, neither quiet), with name, picture, look and whether they are on their island now, today or earlier.';

-- Mark the cheers you were sent as seen (and let go of any older than 30 days). Answers how many were new.
CREATE OR REPLACE FUNCTION public.island_cheers_seen()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  n INTEGER;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  DELETE FROM public.island_cheers
   WHERE (receiver_id = me OR sender_id = me) AND created_at < now() - interval '30 days';
  UPDATE public.island_cheers SET seen_at = now() WHERE receiver_id = me AND seen_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

COMMENT ON FUNCTION public.island_cheers_seen() IS
  'Quiet company (STEP 107): marks the cheers sent to the signed-in person as seen, and deletes their cheers older than 30 days.';

REVOKE ALL ON FUNCTION public.island_here(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_quiet(BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_company_now() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_cheers_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.island_here(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_quiet(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_company_now() TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_cheers_seen() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- STEP 108 — backend/database/migrations/2026_life_stats_optional_mood.sql
-- =============================================================================
-- Apply before releasing the activity-only Life Stats display. Retain older
-- snapshots for exports. No placeholder zero or inferred mood on new rows.
alter table public.life_stats_snapshots
  alter column mentality drop not null,
  alter column happiness drop not null,
  alter column happiness_source drop not null,
  alter column happiness_source drop default;

-- =============================================================================
-- STEP 109 — backend/database/migrations/2026_generation_stages.sql
-- =============================================================================
-- After 2026_common_mistakes.sql. Pool the structural stage only in this
-- aggregate. Never rewrite individual reflections, progress or plan IDs.
CREATE OR REPLACE FUNCTION public.get_common_mistakes(
  p_context_id TEXT, min_samples INT DEFAULT 5, max_results INT DEFAULT 5
)
RETURNS TABLE (indicator TEXT, pct REAL, sample_size INT)
LANGUAGE SQL STABLE
AS $$
  WITH stage AS (
    SELECT '^(milestone_(g[0-9]+_[a-z]+|quality_[0-9]+)_[0-9]+)_p[0-9a-f]{32}$' AS pattern
  ), scoped AS (
    SELECT r.indicators
    FROM public.reflections r CROSS JOIN stage s
    WHERE regexp_replace(r.context_id, s.pattern, '\1') = regexp_replace(p_context_id, s.pattern, '\1')
  ), total AS (
    SELECT COUNT(*)::INT AS n FROM scoped
  ), counted AS (
    SELECT i.indicator, COUNT(*)::INT AS n
    FROM scoped CROSS JOIN LATERAL unnest(indicators) AS i(indicator)
    WHERE i.indicator IN ('task_avoidance', 'sleep_issues', 'social_withdrawal',
                          'sensory_overload', 'energy_crash', 'meal_skipping')
    GROUP BY i.indicator
  )
  SELECT c.indicator, ROUND((c.n::REAL / t.n) * 100)::REAL, t.n
  FROM counted c CROSS JOIN total t
  WHERE t.n >= min_samples
  ORDER BY c.n DESC, c.indicator
  LIMIT max_results;
$$;

GRANT EXECUTE ON FUNCTION public.get_common_mistakes(TEXT, INT, INT) TO authenticated, service_role;

-- ============================================================================
-- STEP 110 — backend/database/migrations/2026_google_safety_checks.sql
-- The safety check's counts can say the check ran on Google's Gemini (checked_by 'google'). Until it is run, those
-- lines are counted as 'rules'. Safe to run twice.
-- ============================================================================
BEGIN;

ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_checked_by_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_checked_by_check
  CHECK (checked_by IN ('google', 'openai', 'device', 'rules', 'unavailable'));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- STEP 111 — backend/database/migrations/2026_private_paths.sql
-- =============================================================================
-- Optional private filters and one independently consented experience per owner.
-- No client grants, including for reviewers: only the authenticated server routes
-- can access these tables. Do not join either to profiles, embeddings or analytics.
BEGIN;

CREATE TABLE IF NOT EXISTS public.private_norms (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  choices jsonb NOT NULL CHECK (jsonb_typeof(choices) = 'array'
    AND jsonb_array_length(choices) BETWEEN 1 AND 30 AND octet_length(choices::text) <= 4096),
  consented_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.path_experiences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  revision uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  story jsonb NOT NULL CHECK (jsonb_typeof(story) = 'object' AND octet_length(story::text) <= 8192
    AND story ?& ARRAY['goal','tried','helped','didntHelp','outcome','firstStep','country']),
  tags jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(tags) = 'array'
    AND jsonb_array_length(tags) <= 6 AND octet_length(tags::text) <= 1024),
  matching_consent boolean NOT NULL CHECK (matching_consent = (tags <> '[]'::jsonb)),
  consent_version smallint NOT NULL CHECK (consent_version = 1),
  consented_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))
);

ALTER TABLE public.private_norms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_experiences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_norms, public.path_experiences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.private_norms, public.path_experiences TO service_role;

-- Changing the submission invalidates a review even if a reviewer still has it open.
CREATE OR REPLACE FUNCTION public.revise_path_experience() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.revision IS DISTINCT FROM OLD.revision
     OR NEW.story IS DISTINCT FROM OLD.story OR NEW.tags IS DISTINCT FROM OLD.tags
     OR NEW.consent_version IS DISTINCT FROM OLD.consent_version THEN
    NEW.status := 'pending';
    NEW.revision := gen_random_uuid();
    NEW.consented_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.revise_path_experience() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS revise_experience ON public.path_experiences;
CREATE TRIGGER revise_experience BEFORE INSERT OR UPDATE ON public.path_experiences
  FOR EACH ROW EXECUTE FUNCTION public.revise_path_experience();

-- Keep sensitive choices out of query strings and responses. The reader picks up to
-- three of their OWN saved choices, the ones that matter most to them. ID AND
-- relationship have to agree, never daily impact. Stories that share all of them are
-- shown; with fewer than three other people there, those that share at least two, then
-- one. Every story comes back with the same number, so none can be told apart as the
-- closest. A group smaller than three looks like no matches.
DROP FUNCTION IF EXISTS public.matching_path_experiences(uuid);
CREATE OR REPLACE FUNCTION public.matching_path_experiences(viewer uuid, picked text[])
RETURNS TABLE(story jsonb, shared integer) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH wanted AS (
    SELECT c.choice - 'impact' AS tag
    FROM public.private_norms p CROSS JOIN LATERAL jsonb_array_elements(p.choices) c(choice)
    WHERE p.user_id = viewer AND cardinality(picked) <= 3 AND c.choice ->> 'id' = ANY (picked)
  ), others AS (
    SELECT e.revision, e.story, count(*)::integer AS same
    FROM public.path_experiences e JOIN wanted w ON e.tags @> jsonb_build_array(w.tag)
    WHERE e.user_id <> viewer AND e.status = 'approved' AND e.consent_version = 1 AND e.matching_consent
    GROUP BY e.user_id
  ), enough AS (
    SELECT max(n.same) AS same FROM others n
    WHERE (SELECT count(*) FROM others o WHERE o.same >= n.same) >= 3
  )
  SELECT o.story, g.same FROM others o JOIN enough g ON o.same >= g.same
  ORDER BY o.revision LIMIT 50;
$$;
REVOKE ALL ON FUNCTION public.matching_path_experiences(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.matching_path_experiences(uuid, text[]) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- STEP 112 — backend/database/migrations/2026_signup_price_interest.sql
-- =============================================================================
-- Optional Hurtle signup research, not billing or a subscription.
-- One volunteered answer per account. No row for a skip or missing consent.
BEGIN;

CREATE TABLE IF NOT EXISTS public.signup_price_interest (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_usd smallint NOT NULL CHECK (monthly_usd IN (0, 5, 10, 20)),
  consent_version smallint NOT NULL CHECK (consent_version = 1),
  consented_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.signup_price_interest.monthly_usd IS
  'V1: highest listed monthly Hurtle price considered in USD. Zero means explicitly would not pay. Not a purchase.';
ALTER TABLE public.signup_price_interest ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signup_price_interest FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON TABLE public.signup_price_interest TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- STEP 113 — backend/database/migrations/2026_us_health_centers.sql
-- =============================================================================
-- =====================================================================
-- US health centers stay out of everybody else's searches (STEP 113)
--
-- scripts/import-health-centers.mjs adds about 16,500 health center sites from
-- the US government's public list (data.hrsa.gov), as source_type 'open_data'.
-- That is half as many places again as ResourceHub has, all in one country.
-- search_resource_page() looks at every place, so without this change a search
-- for "clinic" from Toronto would count and list them.
--
-- The function is the one from STEP 78 with one more condition: 'open_data'
-- places are left out, unless p has open_data = true and a map point. Then the
-- ones within 100 km of that point are searched too. A search for a US city or
-- state reads them another way (centersIn in servicehub-mvp/lib/supabase/queries.ts).
-- The answer also says leaves_out_open_data, which the import checks before it
-- saves anything.
--
-- Run after STEP 78, and before the import. Nothing is deleted or rewritten.
-- Safe to run twice.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.search_resource_page(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  hay CONSTANT TEXT := 'lower(coalesce(r.name, '''') || '' '' || coalesce(r.description, '''') || '' '' || coalesce(r.category, ''''))';
  w TEXT[];
  g JSONB;
  t TEXT;
  ors TEXT[];
  all_terms TEXT[] := '{}';
  score TEXT := '0';
  ord TEXT[] := '{}';
  rule JSONB;
  dir TEXT;
  lat DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lat') = 'number' THEN (p->>'lat')::double precision END;
  lng DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lng') = 'number' THEN (p->>'lng')::double precision END;
  radius DOUBLE PRECISION := coalesce(CASE WHEN jsonb_typeof(p->'radius_km') = 'number' THEN (p->>'radius_km')::double precision END, 50);
  max_km DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'max_km') = 'number' THEN (p->>'max_km')::double precision END;
  prov TEXT := public.province_key(p->>'province');
  near_first BOOLEAN := coalesce((p->>'near_first')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL;
  lim INTEGER := least(greatest(coalesce((p->>'limit')::integer, 20), 1), 100);
  off INTEGER := least(greatest(coalesce((p->>'offset')::integer, 0), 0), 100000);
  categories TEXT[];
  ages TEXT[];
  sources TEXT[];
  cond_ids UUID[];
  allowed UUID[];
  min_price NUMERIC := CASE WHEN jsonb_typeof(p->'min_price') = 'number' THEN (p->>'min_price')::numeric END;
  max_price NUMERIC := CASE WHEN jsonb_typeof(p->'max_price') = 'number' THEN (p->>'max_price')::numeric END;
  result JSONB;

  -- A search term as the app cleans it (lib/search/words.ts): lower case,
  -- letters, digits, spaces, apostrophes, hyphens and underscores.
  clean TEXT;
BEGIN
  w := ARRAY[format('r.status = %L', CASE WHEN p->>'status' = 'pending' THEN 'pending' ELSE 'approved' END)];

  -- Text groups: each must match.
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'groups') = 'array' THEN p->'groups' ELSE '[]'::jsonb END)
  LOOP
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(g) = 'array' THEN g ELSE '[]'::jsonb END)
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
      all_terms := all_terms || clean;
    END LOOP;
    IF array_length(ors, 1) > 0 THEN
      w := w || ('(' || array_to_string(ors, ' OR ') || ')');
    END IF;
  END LOOP;

  FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'soft') = 'array' THEN p->'soft' ELSE '[]'::jsonb END)
  LOOP
    clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
    CONTINUE WHEN clean = '';
    all_terms := all_terms || clean;
  END LOOP;

  -- Relevance: each term in the name 10, in the description 5, as the app scores it.
  FOR t IN SELECT DISTINCT unnest(all_terms)
  LOOP
    score := score || format(' + (CASE WHEN lower(r.name) LIKE %1$L THEN 10 ELSE 0 END) + (CASE WHEN lower(coalesce(r.description, '''')) LIKE %1$L THEN 5 ELSE 0 END)', '%' || t || '%');
  END LOOP;

  IF jsonb_typeof(p->'categories') = 'array' AND jsonb_array_length(p->'categories') > 0 THEN
    SELECT array_agg(value) INTO categories FROM jsonb_array_elements_text(p->'categories');
    w := w || 'r.category ILIKE ANY ($3)'::text;
  END IF;
  IF jsonb_typeof(p->'age_ranges') = 'array' AND jsonb_array_length(p->'age_ranges') > 0 THEN
    SELECT array_agg(value) INTO ages FROM jsonb_array_elements_text(p->'age_ranges');
    w := w || 'r.age_ranges && $4'::text;
  END IF;
  IF coalesce((p->>'first_party')::boolean, false) THEN
    w := w || 'r.is_first_party'::text;
  END IF;
  IF jsonb_typeof(p->'source_types') = 'array' AND jsonb_array_length(p->'source_types') > 0 THEN
    SELECT array_agg(value) INTO sources FROM jsonb_array_elements_text(p->'source_types');
    w := w || 'r.source_type = ANY ($5)'::text;
  END IF;

  -- The US government's list of health centers (STEP 113): only around somebody who is there.
  w := w || CASE WHEN coalesce((p->>'open_data')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL
    THEN '(r.source_type IS DISTINCT FROM ''open_data'' OR d.distance <= 100)'
    ELSE 'r.source_type IS DISTINCT FROM ''open_data''' END;

  -- Price: a place with no price is shown unless a minimum above 0 is set.
  IF min_price IS NOT NULL AND min_price > 0 THEN
    w := w || format('r.price >= %s', min_price);
    IF max_price IS NOT NULL THEN w := w || format('r.price <= %s', max_price); END IF;
  ELSIF max_price IS NOT NULL THEN
    w := w || format('(r.price IS NULL OR r.price <= %s)', max_price);
  END IF;

  -- A life area: any of its keywords.
  IF jsonb_typeof(p->'life') = 'array' AND jsonb_array_length(p->'life') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'life')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- A condition: in the place's text, or among the norms it was rated for.
  IF jsonb_typeof(p->'cond_keys') = 'array' AND jsonb_array_length(p->'cond_keys') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'cond_keys')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF jsonb_typeof(p->'cond_ids') = 'array' AND jsonb_array_length(p->'cond_ids') > 0 THEN
      SELECT array_agg(value::uuid) INTO cond_ids FROM jsonb_array_elements_text(p->'cond_ids');
      ors := ors || 'r.id = ANY ($6)'::text;
    END IF;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- Narrowed by ratings. An empty list means nothing matches.
  IF jsonb_typeof(p->'allowed') = 'array' THEN
    SELECT coalesce(array_agg(value::uuid), '{}') INTO allowed FROM jsonb_array_elements_text(p->'allowed');
    w := w || 'r.id = ANY ($7)'::text;
  END IF;

  -- Tags (STEP 78): every group, any of its tags. The app adds the tags
  -- under a chosen one ("Kindergarten" finds junior and senior kindergarten).
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'tag_groups') = 'array' THEN p->'tag_groups' ELSE '[]'::jsonb END)
  LOOP
    IF jsonb_typeof(g) = 'array' AND jsonb_array_length(g) > 0 THEN
      w := w || format('r.tags && %L::text[]', (
        SELECT array_agg(value) FROM jsonb_array_elements_text(g) WHERE value ~ '^[a-z0-9_]{1,60}$'
      ));
    END IF;
  END LOOP;

  -- Free or paid, online or in person, and how long ago it started (STEP 78).
  IF p->>'cost_type' IN ('free', 'paid') THEN
    w := w || format('r.cost_type = %L', p->>'cost_type');
  END IF;
  IF p->>'delivery' = 'online' THEN
    w := w || 'r.delivery IN (''online'', ''both'')'::text;
  ELSIF p->>'delivery' = 'in_person' THEN
    w := w || 'r.delivery IN (''in_person'', ''both'')'::text;
  END IF;
  IF coalesce(p->>'started_after', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN
    w := w || format('coalesce(r.started_on, r.created_at::date) >= %L::date', p->>'started_after');
  END IF;

  -- Order: near first when asked, then each sort rule, then id.
  IF near_first THEN
    ord := ord || 'near_group'::text || 'CASE WHEN near_group = 1 THEN no_province::int END'::text || 'distance ASC NULLS LAST'::text;
  END IF;
  FOR rule IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'sort') = 'array' THEN p->'sort' ELSE '[{"key": "relevance", "direction": "desc"}]'::jsonb END)
  LOOP
    dir := CASE WHEN rule->>'direction' = 'asc' THEN 'ASC' ELSE 'DESC' END;
    CASE rule->>'key'
      WHEN 'cost' THEN ord := ord || ('price ' || dir || ' NULLS LAST');
      WHEN 'rating' THEN ord := ord || ('avg_rating ' || dir) || 'n DESC'::text;
      WHEN 'reviews' THEN ord := ord || ('n ' || dir);
      WHEN 'distance' THEN ord := ord || (CASE WHEN dir = 'ASC' THEN 'distance ASC NULLS LAST' ELSE 'distance DESC NULLS FIRST' END);
      WHEN 'newest' THEN ord := ord || ('created_at ' || dir);
      ELSE ord := ord || ('score ' || dir) || 'n DESC'::text;
    END CASE;
  END LOOP;
  ord := ord || 'id'::text;

  EXECUTE format($q$
    WITH s AS (
      SELECT resource_id, avg(overall_score)::double precision AS avg_rating, count(*)::int AS n
      FROM public.ratings
      GROUP BY resource_id
    ),
    m AS (
      SELECT r.id,
             (%1$s) + coalesce(s.avg_rating, 0) AS score,
             coalesce(s.avg_rating, 0) AS avg_rating,
             coalesce(s.n, 0) AS n,
             r.price,
             r.created_at,
             d.distance,
             r.geo_province IS NULL AS no_province,
             CASE
               WHEN d.distance IS NOT NULL THEN CASE WHEN d.distance <= $8 THEN 0 ELSE 2 END
               WHEN r.geo_province IS NULL THEN 1
               WHEN $9::text IS NOT NULL AND r.geo_province = $9::text THEN 1
               ELSE 2
             END AS near_group
      FROM public.resources r
      LEFT JOIN s ON s.resource_id = r.id
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN $1::double precision IS NULL OR $2::double precision IS NULL OR r.geo_lat IS NULL OR r.geo_lng IS NULL THEN NULL
          ELSE 6371 * 2 * asin(least(1, sqrt(
            power(sin(radians((r.geo_lat - $1::double precision) / 2)), 2)
            + cos(radians($1::double precision)) * cos(radians(r.geo_lat))
              * power(sin(radians((r.geo_lng - $2::double precision) / 2)), 2)
          )))
        END AS distance
      ) d
      WHERE %2$s
    ),
    k AS (
      SELECT m.*, row_number() OVER (ORDER BY %3$s) AS ord
      FROM m
      WHERE $10::double precision IS NULL OR m.distance IS NULL OR m.distance <= $10::double precision
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM k),
      'near_count', (SELECT count(*) FROM k WHERE k.near_group = 0),
      'leaves_out_open_data', true,
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', k.id, 'distance', k.distance, 'avg', k.avg_rating, 'n', k.n) ORDER BY k.ord)
        FROM k WHERE k.ord > $11 AND k.ord <= $11 + $12
      ), '[]'::jsonb)
    )
  $q$, score, array_to_string(w, ' AND '), array_to_string(ord, ', '))
  INTO result
  USING lat, lng, categories, ages, sources, cond_ids, allowed, radius, prov, max_km, off, lim;

  RETURN result;
END
$fn$;

COMMENT ON FUNCTION public.search_resource_page(JSONB) IS
  'One page of ResourceHub search results: the filters, near-first order and counts of servicehub-mvp/lib/supabase/queries.ts, done in the database. Runs with the caller''s rights (STEP 77; tags, cost, delivery and age, STEP 78; open data only near the person, STEP 113).';

GRANT EXECUTE ON FUNCTION public.search_resource_page(JSONB) TO anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
