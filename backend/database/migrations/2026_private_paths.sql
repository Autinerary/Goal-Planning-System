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