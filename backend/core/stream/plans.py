"""
The task list from a message (prompts.TASKS_SYSTEM), checked before the page sees it: only the fields it shows, each
a short string; the kind of deadline and the priority from their lists; the tasks in the order the model gave (its
rules put what blocks another task first), numbered from 1.
"""
import re
from typing import Any, Dict, List

from core.stream.prompts import DEADLINE_TYPES, PRIORITIES

MAX_TASKS = 15
MAX_HIDDEN = 12
MAX_QUESTIONS = 5
FIELDS = {"what_to_do": 240, "depends_on": 160, "deliverable": 160, "contact": 80, "why": 200, "watch_out": 200}


def _text(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _choice(value: Any, allowed: List[str], fallback: str) -> str:
    word = re.sub(r"[\s-]+", "_", str(value or "").strip().lower())
    return word if word in allowed else fallback


def _order(value: Any, fallback: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


def tidy(raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    tasks: List[Dict[str, Any]] = []
    for index, item in enumerate(raw.get("tasks") or []):
        if not isinstance(item, dict):
            continue
        name = _text(item.get("task"), 80)
        what = _text(item.get("what_to_do"), FIELDS["what_to_do"])
        if not (name or what):
            continue
        task = {
            "task": name or what[:80],
            "priority": _choice(item.get("priority"), PRIORITIES, "unclear"),
            "deadline": _text(item.get("deadline"), 80) or "unclear",
            "deadline_type": _choice(item.get("deadline_type"), DEADLINE_TYPES, "no_clear_deadline"),
            "_rank": (_order(item.get("order"), index + 1), index),
        }
        for field, limit in FIELDS.items():
            task[field] = _text(item.get(field), limit)
        tasks.append(task)
        if len(tasks) >= MAX_TASKS:
            break
    tasks.sort(key=lambda t: t["_rank"])
    for number, task in enumerate(tasks, start=1):
        del task["_rank"]
        task["order"] = number

    hidden = []
    for item in raw.get("hidden_meanings") or []:
        if not isinstance(item, dict):
            continue
        phrase = _text(item.get("phrase"), 160)
        meaning = _text(item.get("meaning") or item.get("workplace_meaning"), 240)
        if phrase and meaning:
            hidden.append({"phrase": phrase, "literal": _text(item.get("literal") or item.get("literal_meaning"), 200),
                           "meaning": meaning})
        if len(hidden) >= MAX_HIDDEN:
            break

    questions = [q for q in (_text(q, 200) for q in raw.get("questions") or [] if isinstance(q, str)) if q][:MAX_QUESTIONS]
    return {
        # What the list holds decides, not the flag: a "true" with no tasks is nothing to do.
        "has_tasks": bool(tasks),
        "summary": _text(raw.get("summary"), 240),
        "tasks": tasks,
        "hidden_meanings": hidden,
        "questions": questions,
        "reply": str(raw.get("reply") or "").strip()[:900] if tasks else "",
    }


def words_in(plan: Dict[str, Any]) -> str:
    """Everything in the plan that a person would read, for the safety check on the answer."""
    parts: List[str] = [plan["summary"], plan["reply"], *plan["questions"]]
    for t in plan["tasks"]:
        parts += [t["task"], t["what_to_do"], t["deliverable"], t["why"], t["watch_out"]]
    for h in plan["hidden_meanings"]:
        parts += [h["phrase"], h["meaning"]]
    return "\n".join(p for p in parts if p)
