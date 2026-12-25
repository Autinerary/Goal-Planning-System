"""Deterministic quality gates for generated agent output.

LLM output is untrusted data. These checks keep malformed, empty, repetitive,
or placeholder content from propagating through downstream agents. Repairs use
stable templates rather than another model call, so a failed generation cannot
cascade into a worse retry.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple
from uuid import uuid4

# The Calendar appends ~YYYY-MM-DD to a moved occurrence (120 characters total).
_MAX_TASK_ID = 120 - len('~YYYY-MM-DD')

_BAD_PHRASES = (
    "as an ai",
    "i cannot",
    "i can't",
    "lorem ipsum",
    "placeholder",
    "insert here",
    "undefined",
    "null response",
)


def _clean_text(value: Any, *, minimum: int, maximum: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    lowered = text.lower()
    if len(text) < minimum or any(phrase in lowered for phrase in _BAD_PHRASES):
        return ""
    return text[:maximum].rstrip()


_FALLBACK_STAGES = (
    ("Clarify the next outcome", "Define a concrete result and the support needed to reach it."),
    ("Prepare a workable environment", "Set up tools, accommodations, and a realistic starting routine."),
    ("Take one measurable step", "Complete a small action that creates visible progress toward the goal."),
    ("Review and adjust the plan", "Use the result of the first step to keep, change, or simplify the approach."),
)


def _fallback_for_goal(raw_goal: str, goal_index: int) -> List[Dict[str, Any]]:
    """Stable template milestones for ONE goal (keeps its real raceId/index)."""
    goal = _clean_text(raw_goal, minimum=2, maximum=160) or "General wellbeing"
    milestones: List[Dict[str, Any]] = []
    # The wording can repeat across plans. The saved completion must not.
    generation = uuid4().hex
    for stage_index, (name, description) in enumerate(_FALLBACK_STAGES):
        milestones.append({
            "id": f"milestone_quality_{goal_index}_{stage_index}_p{generation}",
            "raceId": f"race_{goal_index}",
            "name": name,
            "description": f"{description} Goal: {goal}",
            "order": stage_index,
            "status": "in_progress" if stage_index == 0 else "not_started",
            "estimatedDays": 7,
            # Provenance, matching path_planning_agent. These four stages are
            # the same for every goal and every user; without the marker they
            # are indistinguishable downstream from a plan written for this
            # person, which is exactly how generic content got presented as
            # personalised before.
            "nameSource": "template",
            "goal": goal,
            "dimension": "general",
            "dimensionLabel": "General",
            "category": "other",
            "barrierAware": True,
            "strategies": [],
            "recommendedChoices": [],
        })
    return milestones


def _fallback_milestones(goals: List[str]) -> List[Dict[str, Any]]:
    milestones: List[Dict[str, Any]] = []
    for goal_index, raw_goal in enumerate(goals or ["General wellbeing"]):
        milestones.extend(_fallback_for_goal(raw_goal, goal_index))
    return milestones


def _fallback_tasks(milestones: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    tasks: List[Dict[str, Any]] = []
    for milestone in milestones:
        milestone_id = milestone["id"]
        task_id = f"task_{milestone_id}_quality"
        if len(task_id) > _MAX_TASK_ID or not re.search(r"_p[0-9a-f]{32}$", milestone_id):
            task_id = f"task_quality_{uuid4().hex}"
        tasks.append({
            "id": task_id,
            "milestoneId": milestone_id,
            "name": f"Start: {milestone['name']}",
            "description": "Choose one action that can be completed in the next 20 minutes.",
            "status": "pending",
            "estimatedDuration": 20,
            "difficulty": "easy",
            "priority": "high",
            "helperTricks": ["Make the first action small and observable"],
        })
    return tasks


def ensure_generation_quality(
    response: Dict[str, Any],
    goals: List[str],
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Return a repaired path response plus an auditable quality report."""
    source = response if isinstance(response, dict) else {}
    raw_milestones = source.get("milestones")
    milestones: List[Dict[str, Any]] = []
    seen_ids = set()
    # Dedupe names PER GOAL (raceId/goal scope), not globally. Different goals
    # legitimately produce same-named milestones across the shared life
    # dimensions (health, relationships, …); a global dedupe silently deleted
    # every later goal's overlapping milestones — leaving goals 2..n with
    # empty races.
    seen_names_by_race: Dict[str, set] = {}

    for raw in raw_milestones if isinstance(raw_milestones, list) else []:
        if not isinstance(raw, dict):
            continue
        name = _clean_text(raw.get("name"), minimum=3, maximum=100)
        race_key = str(raw.get("raceId") or _clean_text(raw.get("goal"), minimum=1, maximum=160) or "race_0")
        seen_names = seen_names_by_race.setdefault(race_key, set())
        if not name or name.lower() in seen_names:
            continue
        milestone_id = _clean_text(raw.get("id"), minimum=3, maximum=121)
        if not milestone_id or len(milestone_id) > 120 or milestone_id in seen_ids:
            milestone_id = f"milestone_repaired_p{uuid4().hex}"
        description = _clean_text(raw.get("description"), minimum=12, maximum=500)
        if not description:
            description = f"Take a concrete, manageable step toward {name}."
        try:
            estimated_days = max(1, min(180, int(raw.get("estimatedDays") or 7)))
        except (TypeError, ValueError):
            estimated_days = 7
        repaired = dict(raw)
        repaired.update({
            "id": milestone_id,
            "name": name,
            "description": description,
            "estimatedDays": estimated_days,
        })
        milestones.append(repaired)
        seen_ids.add(milestone_id)
        seen_names.add(name.lower())

    # Per-goal backfill: any goal that ended up with ZERO milestones gets its
    # stable template stages — without nuking the real milestones other goals
    # produced (the old behaviour replaced everything wholesale).
    def _norm(value: Any) -> str:
        return re.sub(r"\s+", " ", str(value or "")).strip().lower()

    goals_backfilled: List[str] = []
    for goal_index, goal in enumerate(goals or []):
        race_id = f"race_{goal_index}"
        has_milestone = any(
            m.get("raceId") == race_id or _norm(m.get("goal")) == _norm(goal)
            for m in milestones
        )
        if not has_milestone:
            milestones.extend(_fallback_for_goal(goal, goal_index))
            goals_backfilled.append(goal)

    used_fallback = bool(goals_backfilled)
    if not milestones:
        milestones = _fallback_milestones(goals)
        used_fallback = True

    milestone_ids = {milestone["id"] for milestone in milestones}
    raw_tasks = source.get("tasks")
    tasks: List[Dict[str, Any]] = []
    task_ids = set()
    for raw in raw_tasks if isinstance(raw_tasks, list) else []:
        if not isinstance(raw, dict) or raw.get("milestoneId") not in milestone_ids:
            continue
        name = _clean_text(raw.get("name"), minimum=3, maximum=140)
        if not name:
            continue
        description = _clean_text(raw.get("description"), minimum=8, maximum=500)
        task_id = _clean_text(raw.get("id"), minimum=3, maximum=_MAX_TASK_ID + 1)
        if not task_id or len(task_id) > _MAX_TASK_ID or task_id in task_ids:
            task_id = f"task_repaired_{uuid4().hex}"
        task_ids.add(task_id)
        repaired = dict(raw)
        repaired.update({
            "id": task_id,
            "name": name,
            "description": description or f"Complete one clear step for {name}.",
        })
        tasks.append(repaired)

    # Pad tasks per milestone instead of replacing the whole list: milestones
    # without any task get one starter task; real tasks are never discarded.
    covered = {task.get("milestoneId") for task in tasks}
    tasks_padded = 0
    for milestone in milestones:
        if milestone["id"] not in covered:
            tasks.extend(_fallback_tasks([milestone]))
            tasks_padded += 1
    if not tasks:
        tasks = _fallback_tasks(milestones)
        used_fallback = True

    cleaned = dict(source)
    cleaned["milestones"] = milestones
    cleaned["tasks"] = tasks
    cleaned["qualityValidated"] = True
    report = {
        "passed": True,
        "usedFallback": used_fallback,
        "milestoneCount": len(milestones),
        "taskCount": len(tasks),
        "goalsBackfilled": goals_backfilled,
        "tasksPadded": tasks_padded,
    }
    cleaned["qualityReport"] = report
    return cleaned, report
