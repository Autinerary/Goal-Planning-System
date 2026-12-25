"""
Reflection API Routes — Step 6: Journal/Reflection View

This endpoint can improve the system when the user supplies an explicit outcome.

When a journal entry comes in we now:
  1. Run the full LangGraph adaptation pipeline (reflection_analysis →
     adaptation → optional calendar → synthesis) — the orchestration that
     already existed but the previous in-memory version of this route
     wasn't calling.
    2. Compute a reward only from explicit user feedback (never agent output).
  3. Persist the full (state, action, reward) tuple to Supabase
     (`reflections` table) so we have a real labeled corpus growing with use.
  4. Update online learning signals so the NEXT run is better:
       - learned_patterns        — replaces the agent's hardcoded
                                   coupled_events dict over time
       - adaptation_outcomes     — closes the bandit loop for past decisions
                                   and logs new ones
       - pattern_user_embeddings — re-indexes the user with the latest
                                   success_rate so similar-user retrieval
                                   re-ranks toward people who actually do well

  5. Every step degrades gracefully if Supabase isn't configured. The
     OpenAI calls inside the agents are also optional. Marginal cost per
     entry with everything off: $0. With OpenAI on: < $0.001.
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib
import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from api.auth_guard import current_user_id, require_self_or_guardian
from core import learning, llm, moderation
from database.supabase_client import get_supabase

if TYPE_CHECKING:
    from core.orchestrator import Orchestrator

router = APIRouter()

# Shared orchestrator instance for this router. Reuses the same agents across
# requests; initialize() is idempotent. Mirrors how paths.py / onboarding.py
# do it.
_orchestrator: Optional["Orchestrator"] = None

# Lightweight fallback log so the GET endpoint still has something to return
# when Supabase isn't configured. Holds only the most recent entries per
# process; not authoritative.
_in_memory_reflections: List[Dict[str, Any]] = []
_IN_MEMORY_MAX = 50


async def _get_orchestrator() -> "Orchestrator":
    global _orchestrator
    if _orchestrator is None:
        # Imported on first use, in a worker thread: it loads LangGraph and
        # all six agents, which the server used to do at startup before it
        # could answer anything (bug audit, 17 November 2026, item 36).
        module = await asyncio.to_thread(importlib.import_module, "core.orchestrator")
        if _orchestrator is None:       # unless another request made it meanwhile
            _orchestrator = module.Orchestrator()
    if not _orchestrator.initialized:
        await _orchestrator.initialize()
    return _orchestrator


def _verified_user_id(authorization: Optional[str]) -> Optional[str]:
    """Resolve the authenticated Supabase user; never trust a client user id.

    A network call (supabase-py is synchronous): async code runs it with
    asyncio.to_thread.
    """
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Invalid authorization header")
    client = get_supabase()
    if client is None:
        return None
    try:
        response = client.auth.get_user(token)
        user = getattr(response, "user", None)
        return str(user.id) if user and getattr(user, "id", None) else None
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session")


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class ReflectionRequest(BaseModel):
    contextType: str
    contextId: str
    questions: List[dict]
    freeFormText: Optional[str] = None
    learningFeedback: Optional["LearningFeedback"] = None
    # False: no AI reads it, only the agents' rules. Sent when the person uses their own model and it isn't ready
    # (frontend lib/ownModelRoute.ts), so the entry is still saved and nothing goes to a cloud model.
    aiReading: bool = True


class LearningFeedback(BaseModel):
    """Explicit user outcome required before shared behavior may change."""

    outcome: Literal["helped", "no_change", "made_worse", "not_sure"]
    completionRate: Optional[float] = None
    usedToolIds: List[str] = Field(default_factory=list, max_length=50)
    pathHelpful: Optional[bool] = None
    calendarHelpful: Optional[bool] = None


ReflectionRequest.model_rebuild()


class ReflectionResponse(BaseModel):
    reflectionId: str
    insights: dict
    adaptations: Optional[dict] = None
    reward: float
    learning: dict
    # The safety check on the entry (core/moderation.py): {"care": true, "by": ...} when it sounds like they, or
    # someone they're worried about, may be in danger, so the journal shows the crisis lines. None when it didn't run.
    safety: Optional[dict] = None


# ---------------------------------------------------------------------------
# POST /api/reflections/
# ---------------------------------------------------------------------------

@router.post("/", response_model=ReflectionResponse)
async def create_reflection(
    request: ReflectionRequest,
    authorization: Optional[str] = Header(default=None),
):
    """Create a reflection, trigger adaptation, and close the learning loop.

    The database and sign-in calls run in worker threads: supabase-py is
    synchronous, and on the event loop each one held every other request on
    the server (bug audit, 17 November 2026, item 34).
    """

    # Anonymous reflections still receive insights but cannot persist or alter
    # any personal/global learning state. The session is checked once.
    verified = await asyncio.to_thread(_verified_user_id, authorization)
    user_id = verified or "user_123"

    orchestrator = await _get_orchestrator()

    # Shape the reflection payload the LangGraph adaptation pipeline expects.
    reflection_data: Dict[str, Any] = {
        "freeFormText": request.freeFormText,
        "questions": request.questions,
        "contextType": request.contextType,
        "contextId": request.contextId,
        "user_profile": {},  # filled when we have a real user lookup
        # The answer to "Did this suggestion help you?", so the analysis
        # counts this entry's outcome (core/reflection_analysis.py).
        "learningFeedback": request.learningFeedback.model_dump() if request.learningFeedback else None,
    }

    # 1. Run reflection_analysis + adaptation (+ optional calendar) via
    #    the existing LangGraph adaptation_graph. This is the same graph the
    #    orchestrator was wired with — we just hadn't been calling it from
    #    this route before.
    async def adapt() -> Dict[str, Any]:
        with contextlib.nullcontext() if request.aiReading else llm.without_a_model():
            return await orchestrator.adapt_path(
                user_id=user_id,
                path_id=request.contextId or "default",
                reflection_data=reflection_data,
            )

    # The safety check on the entry, alongside (9 November 2026): the journal is where people write how things are
    # going, so a sign of danger there shows the crisis lines. Our rules always; the checker as well when an OpenAI
    # model reads the entry anyway. Not for imported old entries: one from months ago isn't a sign of danger now.
    entry = ((request.freeFormText or "").strip()
             or "\n".join(str((q or {}).get("answer") or "") for q in request.questions).strip())

    async def check() -> Optional["moderation.Verdict"]:
        if not moderation.enabled() or not entry or request.contextType == "imported":
            return None
        try:
            with llm.use_selection(None, actor=verified, verified=verified is not None):
                where = moderation.where_words_go() if request.aiReading else "none"
                return await moderation.check_message(entry[:4000], where)
        except Exception as e:
            print(f"[reflections] safety check skipped: {type(e).__name__}")
            return None

    pipeline, entry_check = await asyncio.gather(adapt(), check())
    care = entry_check is not None and entry_check.action == "care"
    if care:
        # Only crisis moments are counted for the journal: nothing is hidden from or steered in its reading.
        await moderation.record("journal", entry_check, None, None, actor=verified)

    agent_responses = pipeline.get("agentResponses", [])
    reflection_response: Dict[str, Any] = {}
    adaptation_response: Dict[str, Any] = {}
    for entry in agent_responses:
        if entry.get("agentId") == "reflection_analysis":
            reflection_response = entry.get("result", {}) or {}
        elif entry.get("agentId") == "adaptation":
            adaptation_response = entry.get("result", {}) or {}

    # 2. Shared learning is gated on an explicit user outcome. Agent-inferred
    # sentiment/patterns still power the response, but never become labels for
    # future users. `not_sure` is observational and carries no reward.
    feedback = request.learningFeedback
    learning_enabled = feedback is not None and feedback.outcome != "not_sure"
    reward = learning.compute_explicit_reward(feedback.model_dump()) if learning_enabled else 0.0
    indicators: List[str] = []

    # 4. Close the bandit loop for past adaptations and persist the new
    #    reflection record.
    closed = (
        await learning.close_previous_adaptation_loops(user_id, reward)
        if learning_enabled else 0
    )
    # Keep the entry's own answer with it. Only its reward was stored, and
    # "no change", "not sure" and no answer all store 0, so the outcomes
    # recorded couldn't be counted.
    stored_response = {
        **reflection_response,
        "explicitFeedback": feedback.model_dump() if feedback else None,
    }
    reflection_id = await asyncio.to_thread(
        learning.persist_reflection,
        user_id=user_id,
        context_type=request.contextType,
        context_id=request.contextId,
        questions=request.questions,
        free_form_text=request.freeFormText,
        reflection_response=stored_response,
        adaptation_response=adaptation_response,
        reward_signal=reward,
        indicators=indicators,
    )
    # Deliberately do not update learned_patterns from reflection-agent output.

    # 5. A rule that fires is not an adaptation: nothing is changed unless
    #    the person accepts it when it is offered, and offers are recorded
    #    where they are made (api/routes/adaptations.py). Logging fired rules
    #    here fed a threshold policy, and there is none this round.
    rules_logged = 0

    # 5b. Close the universal-agent feedback loops.
    #     The orchestrator snapshotted (profile_signature, milestone_count,
    #     est_days_avg, recommended_tool_ids, scheduled_buckets,
    #     retrieved_user_ids, barriers) when it generated the user's path.
    #     We read that snapshot back and attribute today's reward to every
    #     individual decision in parallel. Each call is best-effort; all
    #     degrade to False/None when Supabase isn't configured.
    path_outcome_recorded = False
    tool_outcomes_recorded = False
    calendar_outcomes_recorded = False
    pattern_feedback_recorded = False
    latest_ctx = await learning.get_user_latest_context(user_id) if learning_enabled else None
    if latest_ctx and feedback:
        try:
            learning_calls = []
            learning_labels = []
            if feedback.pathHelpful is not None:
                learning_calls.append(learning.record_path_outcome(
                    profile_signature=str(latest_ctx.get("profile_signature") or ""),
                    milestone_count=int(latest_ctx.get("milestone_count") or 0),
                    est_days_avg=latest_ctx.get("est_days_avg"),
                    reward=1.0 if feedback.pathHelpful else -1.0,
                ))
                learning_labels.append("path")
            used_tool_ids = [str(tool_id) for tool_id in feedback.usedToolIds if tool_id]
            if used_tool_ids:
                # Only tools we recommended to them in their latest plan, and
                # each once a day: the ids come from the browser, and every
                # one sent used to count toward the shared ranking, as often
                # as it was sent (bug audit, 17 November 2026, item 11).
                learning_calls.append(learning.record_tool_outcomes_for(
                    user_id=user_id,
                    used_tool_ids=used_tool_ids,
                    recommended_tool_ids=list(latest_ctx.get("recommended_tool_ids") or []),
                    barriers=list(latest_ctx.get("barriers") or []),
                    reward=reward,
                ))
                learning_labels.append("tools")
            if feedback.calendarHelpful is not None:
                learning_calls.append(learning.record_calendar_outcomes(
                    user_id=user_id,
                    time_buckets=list(latest_ctx.get("scheduled_buckets") or []),
                    reward=1.0 if feedback.calendarHelpful else -1.0,
                ))
                learning_labels.append("calendar")
            results = await asyncio.gather(*learning_calls, return_exceptions=True)
            recorded = {
                label: result is True
                for label, result in zip(learning_labels, results)
            }
            path_outcome_recorded = recorded.get("path", False)
            tool_outcomes_recorded = recorded.get("tools", False)
            calendar_outcomes_recorded = recorded.get("calendar", False)
        except Exception as e:
            print(f"[reflections] universal loop close skipped: {e}")

    # 6. Re-index this user's embedding with the latest success signal so the
    #    similar-user retrieval ranker prefers them when they're doing well.
    #    success_rate is in [0, 1]; reward is in [-1, 1].
    #
    #    Only the success signal comes from the reflection. The rest is the
    #    person's stored profile (core/pattern_reindex.current_profile). This
    #    used to pass the reflection's user_profile, which is {} here, and a
    #    "goals" key the analysis never returns, so every reflection with an
    #    outcome replaced their goals and conditions with nothing and rebuilt
    #    the vector as "conditions: none shared". Someone with no vector yet
    #    is left alone rather than indexed from an empty profile.
    success_rate = max(0.0, min(1.0, (reward + 1.0) / 2.0))
    indexed = False
    if learning_enabled:
        try:
            from core.pattern_reindex import current_profile

            supa = get_supabase()
            state = await asyncio.to_thread(current_profile, supa, user_id) if supa is not None else None
            if state is not None:
                indexed = await orchestrator.index_user(
                    user_id=user_id,
                    user_profile=state["profile"],
                    goals=state["goals"],
                    barriers=state["barriers"],
                    agent_result={"path": state["path"], "milestones": []},
                    success_rate=success_rate,
                )
        except Exception as e:
            print(f"[reflections] index_user skipped: {e}")

    # 7. Best-effort in-memory mirror so the GET endpoint stays useful in
    #    development without Supabase.
    summary = ""
    if request.questions:
        first = (request.questions[0] or {}).get("answer", "") or ""
        summary = (first[:100] + "...") if len(first) > 100 else first
    _in_memory_reflections.insert(0, {
        "id": reflection_id or str(uuid.uuid4()),
        "userId": user_id,
        "date": datetime.now().strftime("%Y-%m-%d"),
        "contextType": request.contextType,
        "contextId": request.contextId,
        "contextName": f"{request.contextType.capitalize()} Reflection",
        "sentiment": (reflection_response.get("sentiment") or {}).get("label"),
        "summary": summary or "Reflection recorded",
        "questions": [
            {"q": q.get("question", ""), "a": q.get("answer", "")}
            for q in (request.questions or [])
        ],
        "insights": [
            *((reflection_response.get("insights") or {}).get("recommendations") or []),
        ][:5],
        "freeFormText": request.freeFormText,
        "reward": reward,
    })
    if len(_in_memory_reflections) > _IN_MEMORY_MAX:
        del _in_memory_reflections[_IN_MEMORY_MAX:]

    return ReflectionResponse(
        safety={"care": care, "by": entry_check.by} if entry_check is not None else None,
        reflectionId=reflection_id or "in-memory",
        insights=reflection_response.get("insights", {}) or {
            "sentiment": (reflection_response.get("sentiment") or {}).get("label"),
            "analysis": reflection_response.get("status"),
        },
        adaptations=adaptation_response or None,
        reward=reward,
        learning={
            "explicit_feedback": learning_enabled,
            "persisted": bool(reflection_id),
            "indicators_logged": len(indicators),
            "previous_adaptations_resolved": closed,
            "adaptation_rules_logged": rules_logged,
            "user_reindexed": bool(indexed),
            "path_outcome_recorded":     path_outcome_recorded,
            "tool_outcomes_recorded":    tool_outcomes_recorded,
            "calendar_outcomes_recorded": calendar_outcomes_recorded,
            "pattern_feedback_recorded": pattern_feedback_recorded,
        },
    )


# ---------------------------------------------------------------------------
# GET /api/reflections/user/{user_id}
# ---------------------------------------------------------------------------

@router.get("/user/{user_id}")
async def get_user_reflections(
    user_id: str,
    caller_id: str = Depends(current_user_id),
    latest_only: bool = False,
    include_text: bool = False,
):
    """Return a user's reflection history, from Supabase: their own entries,
    newest first, and [] when they have none. 503 when they can't be read.

    Only for the person themselves, or their guardian. It had no check, and
    read with the service role, so anyone who knew an account id could read
    that person's journal entries.

    It used to answer someone with no entries (or a failed read) with three
    made-up entries, which the journal showed as their own (bug audit,
    17 November 2026, item 18).
    """
    try:
        await asyncio.to_thread(require_self_or_guardian, user_id, caller_id)
    except HTTPException:
        raise HTTPException(status_code=404, detail="No reflections found.")

    uid = learning._try_parse_uuid(user_id)
    supa = get_supabase()
    limit = 1 if latest_only else 50
    # The local review may need words beyond the 140-character preview. Don't
    # expand the response for other consumers, including a guardian's history.
    include_text = include_text and caller_id == user_id
    if supa is None or uid is None:
        # Without a database (local runs), only the entries this process saw.
        own = [r.copy() for r in _in_memory_reflections if r.get("userId") == user_id][:limit]
        for row in own:
            text = row.pop("freeFormText", None)
            if include_text and isinstance(text, str):
                row["freeFormText"] = text[:16000]
        return own
    try:
        rows = await asyncio.to_thread(_read_reflections, supa, uid, limit)
    except Exception as e:
        print(f"[reflections] read failed: {type(e).__name__}")
        raise HTTPException(status_code=503, detail="Your journal couldn't be loaded just now. Please try again.")
    result = []
    for row in rows[:limit]:
        entry = _row_to_legacy_shape(row)
        text = row.get("free_form_text")
        if include_text and isinstance(text, str):
            entry["freeFormText"] = text[:16000]
        result.append(entry)
    return result


def _read_reflections(supa, uid: str, limit: int = 50) -> List[Dict[str, Any]]:
    """Their newest entries. Raises when the read fails."""
    res = (
        supa.table("reflections")
        .select(
            "id, created_at, context_type, context_id, sentiment_label, "
            "reward_signal, free_form_text, questions, reflection_response"
        )
        .eq("user_id", uid)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )
    return res.data or []


def _row_to_legacy_shape(row: Dict[str, Any]) -> Dict[str, Any]:
    """Map a Supabase reflections row into the JSON shape the frontend
    already consumes."""
    refl = row.get("reflection_response") or {}
    return {
        "id": row.get("id"),
        "date": (row.get("created_at") or "")[:10],
        "contextType": row.get("context_type"),
        "contextId": row.get("context_id"),
        "contextName": f"{(row.get('context_type') or 'Path').capitalize()} Reflection",
        "sentiment": row.get("sentiment_label") or "neutral",
        "reward": row.get("reward_signal"),
        "summary": (row.get("free_form_text") or "")[:140] or "Reflection recorded",
        "questions": [
            {"q": q.get("question", ""), "a": q.get("answer", "")}
            for q in (row.get("questions") or [])
        ],
        "insights": ((refl.get("insights") or {}).get("recommendations") or [])[:5],
    }


# ---------------------------------------------------------------------------
# GET /api/reflections/questions/{context_type}
# ---------------------------------------------------------------------------

@router.get("/questions/{context_type}")
async def get_reflection_questions(context_type: str):
    """Get reflection questions for context type"""
    questions = {
        "path": [
            "How was your overall progress?",
            "What worked well?",
            "What would you improve?"
        ],
        "race": [
            "How is this race going?",
            "What milestones are you proud of?",
            "What challenges are you facing?"
        ],
        "milestone": [
            "How did this milestone go?",
            "What tools helped?",
            "What would you do differently?"
        ],
        "task": [
            "How was this task?",
            "Did the helper tricks work?",
            "How do you feel about completing it?"
        ],
        "calendar": [
            "How was your day?",
            "Did you stick to the schedule?",
            "What would you change?"
        ]
    }
    return {"questions": questions.get(context_type, [])}
