"""The five lines under a step, when the AI didn't write them.

The planner asks the AI for five small tasks per step. When it couldn't answer (its credits ran out in December
2026) or may not be asked (No-AI mode, a child's account), every step of every plan got the same five: "Research and
gather information: <step>" down to "Complete and celebrate: <step>". Instead:

  * starter_lines: five things to do that fit the kind of step;
  * write: the next time the plan is opened (POST /api/paths/me/step-lines), the AI writes the lines it missed.
    Only lines nobody has ticked, and everywhere the plan keeps them, under the same task ids and times, so the
    calendar and the person's progress stay as they are.
"""
from __future__ import annotations

import copy
import re
from datetime import datetime, timezone
from typing import Any, Collection, Dict, List, Optional, Tuple

from core import child_accounts, llm
from core.milestone_guidance import _retry_due, plan_milestones
from core.step_fit import TRANSIT, _ACCESS, _GROUP

# How the lines of plans made before 26 December 2026 start.
_OLD = re.compile(r"^(?:Research and gather information|Create action plan|Take first small step|"
                  r"Review and adjust approach|Complete and celebrate): ")

Line = Tuple[str, str, int]   # what to do, one sentence about it, minutes

_KINDS: List[Tuple[re.Pattern[str], List[Line]]] = [
    (TRANSIT, [
        ("Write down both places and your arrival time", "Where you start, where you're going, and when you need to be there.", 10),
        ("Look up one route and its fare", "A trip planner or a map app shows both.", 15),
        ("Ask about a reduced or free fare", "Many transit agencies have student, low-income or accessible fares.", 15),
        ("Try the trip once with nothing riding on it", "Go at a quiet time, and note the part that was hard.", 30),
        ("Choose a back-up for a hard day", "A second route, a ride from someone, or asking to meet online.", 10),
    ]),
    (_ACCESS, [
        ("Find the accessibility office's contact page", "Keep the email address or the form open in a tab.", 10),
        ("Write down two things that would help", "For example: extra time, notes in advance, or a quiet room.", 15),
        ("Ask what they need from you", "You can ask this before you say anything about a diagnosis.", 15),
        ("Send your request and keep a copy", "Two or three sentences are enough.", 20),
        ("Set a reminder to follow up in a week", "If there's no answer, reply to your own email and ask again.", 10),
    ]),
    (_GROUP, [
        ("Pick two groups that could suit you", "Start with the services on this step, near you or online.", 15),
        ("Write one question to ask them", "For example: “Can I just listen the first time?”", 10),
        ("Send the question to one group", "A short message is fine. You don't have to explain yourself.", 15),
        ("Put the first meeting in your calendar", "Add a time you can leave, so going feels less final.", 10),
        ("Go once, then note how it felt", "One line: go again, try the other group, or leave it for now.", 30),
    ]),
    (re.compile(r"\b(?:therap\w*|counsel\w*|psych\w*|doctors?|clinics?|specialists?|diagnos\w*|assess\w*|coach\w*)\b", re.I), [
        ("Write down what you want help with", "Two or three lines you could read out loud.", 15),
        ("Pick two people or places to ask", "Check where they are, and whether they work online.", 20),
        ("Ask about the cost before booking", "For example: “Do you have a sliding scale or a free first call?”", 15),
        ("Book one first visit", "One is enough. You can change your mind after it.", 15),
        ("After it, note one thing to keep", "And one question for next time.", 10),
    ]),
    (re.compile(r"\b(?:appl(?:y|ying|ications?)|forms?|bursar\w*|scholarships?|grants?|funding|financial aid|disability benefit\w*|tax credits?|register|enrol\w*)\b", re.I), [
        ("Open the official page and copy the deadline", "No date? Write down who to ask.", 10),
        ("List what it asks for", "Papers, letters and numbers, one per line.", 15),
        ("Find or ask for one missing item", "Start with the one that takes other people the longest.", 20),
        ("Fill in the first part only", "Save it and stop. The rest can wait for another day.", 25),
        ("Check it once, send it, keep a copy", "Write down the date you sent it.", 20),
    ]),
    (re.compile(r"\b(?:jobs?|resum\w*|résum\w*|interviews?|careers?|employ\w*|workplace|cover letters?|co ?op)\b", re.I), [
        ("Choose one job or role to aim at", "A real posting is easier to work from than an idea.", 15),
        ("List three things you've done that fit", "Paid, unpaid and school work all count.", 20),
        ("Write your answer to one likely question", "For example: “What helps you do your best work?”", 20),
        ("Ask one person to look it over", "Say which part you're least sure about.", 10),
        ("Send one application or message", "One is enough for today.", 20),
    ]),
    (re.compile(r"\b(?:stud(?:y|ying)|essays?|assignments?|read(?:ing)?|exams?|courses?|homework|class(?:es)?|revision|credits?)\b", re.I), [
        ("Open the material and pick one part", "The shortest one is a good place to start.", 10),
        ("Turn it into one question", "For example, make the first heading a question.", 10),
        ("Work on that question for 15 minutes", "Stop when the timer rings, even in the middle.", 15),
        ("Write down where you stopped", "One line, so starting again is easy.", 5),
        ("Ask about one part that isn't clear", "A classmate, a tutor or the teacher.", 15),
    ]),
    (re.compile(r"\b(?:budget\w*|money|costs?|fees?|afford\w*|pay(?:ing|ments?)?|debts?|bills?|savings?)\b", re.I), [
        ("Write down what comes in each month", "A rough number is fine.", 10),
        ("List the costs that can't wait", "Rent, food, medicine and travel come first.", 15),
        ("Choose one cost to lower or pause", "The one you'd miss the least.", 10),
        ("Ask one place about help with it", "A company, a school or a community agency may have a plan for this.", 20),
        ("Put a ten-minute check in your calendar", "Once a month is enough.", 5),
    ]),
    (re.compile(r"\b(?:hous\w*|apartments?|rent(?:al|ing)?|roommates?|mov(?:e|ing) (?:out|in|home)|living (?:space|on my own|independently))\b", re.I), [
        ("Write down what your home must have", "Cost, quiet, light, travel time: pick your top three.", 15),
        ("Look at three places", "Only to compare. You aren't deciding yet.", 20),
        ("List the papers a landlord asks for", "Often identification, proof of income and a reference.", 15),
        ("Contact one place with two questions", "For example: what's included, and when you can see it.", 15),
        ("Visit one, and bring someone if you can", "Take a photo or a note of what you liked and didn't.", 30),
    ]),
    (re.compile(r"\b(?:routines?|habits?|sleep\w*|exercis\w*|meditat\w*|breath\w*|morning|evening|bedtime|meals?|cook\w*|walk\w*|clean\w*|organi[sz]\w*)\b", re.I), [
        ("Choose the smallest version of it", "So small that it still works on a low-energy day.", 10),
        ("Link it to something you already do", "After breakfast, before a shower, or when you get home.", 5),
        ("Set out what you need the night before", "The fewer steps in the moment, the better.", 10),
        ("Do it once, for any length of time", "Two minutes counts.", 15),
        ("After three days, keep it or change it", "If it isn't working, the plan is wrong, not you.", 10),
    ]),
    (re.compile(r"\b(?:(?:e ?)?mail\w*|call(?:ing)?|contact\w*|reach out|messag\w*|talk\w*|ask(?:ing)?|appointments?|book(?:ing)?|meet(?:ing)?s?|mentors?)\b", re.I), [
        ("Find the right person or address", "One name or one contact page is enough.", 10),
        ("Write your first two sentences", "Who you are, and why you're writing.", 15),
        ("Add the one thing you're asking for", "One clear question gets the quickest answer.", 10),
        ("Send it, or call when it's quiet", "Reading from your notes is fine.", 15),
        ("Choose a day to follow up", "Put it in your calendar now, so you don't have to remember.", 5),
    ]),
]
_ANY: List[Line] = [
    ("Write one line: what would “done” look like?", "Something you could point at, even if it's small.", 10),
    ("Find the one thing you need to start", "A link, a paper, a person or a tool. Leave the rest.", 15),
    ("Work on it for ten minutes", "Stop when the timer rings. Starting is the hard part.", 10),
    ("Write down what got in the way", "One line. It helps your plan fit you.", 5),
    ("Choose the next small piece, or stop here", "Both are fine.", 10),
]
# A child's account never reaches the AI, and nothing here sends them somewhere alone.
_CHILD: List[Line] = [
    ("Show this step to an adult you trust", "Tell them which part you want help with.", 10),
    ("Pick the smallest part to do first", "Something you can finish today.", 10),
    ("Do that part together, or with them nearby", "Stop whenever you need a break.", 15),
    ("Tell them one thing that was hard", "They can help you find another way.", 5),
    ("Choose what to do next time", "Or say you're done for now. Both are fine.", 5),
]


def starter_lines(step: Dict[str, Any]) -> List[Line]:
    """Five things to do for this kind of step, without the AI."""
    if child_accounts.current():
        return _CHILD
    name = str(step.get("name") or "")
    return next((lines for kind, lines in _KINDS if kind.search(name.replace("-", " "))), _ANY)


def starter_tasks(step: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The same, in the shape the AI answers in."""
    return [{"name": name, "description": about, "minutes": minutes} for name, about, minutes in starter_lines(step)]


def _tasks(milestone: Dict[str, Any], payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    own = [t for t in milestone.get("tasks") or [] if isinstance(t, dict)]
    if own:
        return own
    for response in payload.get("agentResponses") or []:
        if isinstance(response, dict) and response.get("agentId") == "path_planning":
            return [t for t in (response.get("result") or {}).get("tasks") or []
                    if isinstance(t, dict) and t.get("milestoneId") == milestone.get("id")]
    return []


def unwritten(payload: Dict[str, Any], done: Collection[str] = (), ai_on: Optional[bool] = None) -> List[Dict[str, Any]]:
    """The plan's steps whose lines the AI should write: those with an old fixed line, and, while the AI is on, those
    with starter lines (not sooner than ten minutes after the last try). Each step comes with just those lines, and
    `places`: which of the step's five each one is."""
    if ai_on is None:
        ai_on = llm.is_enabled()
    retry = ai_on and _retry_due({"writtenAt": (payload.get("stepLines") or {}).get("triedAt")}, datetime.now(timezone.utc))
    out = []
    for milestone in plan_milestones(payload):
        every = _tasks(milestone, payload)
        places = {t["id"]: i for i, t in enumerate(every) if isinstance(t.get("id"), str)}
        lines = [t for t in every if t.get("id") in places and t["id"] not in done
                 and (_OLD.match(str(t.get("name") or "")) or (retry and t.get("general") is True))]
        if lines and milestone.get("status") != "completed":
            out.append({**milestone, "tasks": lines, "places": places})
    return out


async def write(payload: Dict[str, Any], steps: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """New words for these steps' lines, by task id: the AI's where it answers, starter lines otherwise."""
    from core.agents.path_planning_agent import PathPlanningAgent, supported_person

    profile = payload.get("userProfile") or {}
    who = supported_person(profile.get("audience"))
    asked = [{**step, "forPerson": step.get("forPerson") or who} for step in steps]
    written = await PathPlanningAgent()._generate_tasks_batch(asked, [str(b) for b in profile.get("barrierTypes") or [] if b])
    out: Dict[str, Dict[str, Any]] = {}
    for step in steps:
        fresh, starters = written.get(str(step.get("id"))) or [], starter_tasks(step)
        for task in step["tasks"]:
            # With two of five ticked, the other three are the last three of the new ones, not the first.
            i = step["places"][task["id"]]
            line = fresh[i] if i < len(fresh) else starters[i % len(starters)]
            words = {"was": task.get("name"), "name": str(line.get("name") or "").strip()[:120],
                     "description": str(line.get("description") or "").strip()[:300], "general": i >= len(fresh)}
            if words["name"]:
                out[task["id"]] = words
    return out


def apply(payload: Dict[str, Any], lines: Dict[str, Dict[str, Any]]) -> Tuple[Dict[str, Any], int]:
    """A copy of the plan with the new words in every copy of each task (the step's own, the planner's list, the
    calendar's days), and how many lines changed. One reworded since is left alone."""
    out = copy.deepcopy(payload)
    changed = set()

    def visit(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                visit(item)
        elif isinstance(node, dict):
            new = lines.get(node["id"]) if isinstance(node.get("id"), str) else None
            if new and node.get("name") == new["was"]:
                node.update(name=new["name"], description=new["description"])
                node.pop("general", None)
                if new["general"]:
                    node["general"] = True
                changed.add(node["id"])
            for value in node.values():
                visit(value)

    visit(out)
    out["stepLines"] = {"triedAt": datetime.now(timezone.utc).isoformat()}
    return out, len(changed)
