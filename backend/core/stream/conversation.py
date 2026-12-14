"""
A chat screenshot, read (prompts.SCREENSHOT_SYSTEM), checked before the page sees it: the transcript, and a short map
of who is in the conversation, what they talked about, and how each seems to feel, with the evidence and how sure.
Every link must name a person or topic that is in the map; every feeling is from its list; confidence is 0 to 1.
"""
import re
from typing import Any, Dict, List, Optional

from core.stream.prompts import ATTITUDES_TO_PEOPLE, ATTITUDES_TO_TOPICS, RELATIONS, TOPIC_KINDS

MAX_LINES = 80
MAX_PEOPLE = 8
MAX_TOPICS = 10
MAX_LINKS = 40


def _text(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _choice(value: Any, allowed: List[str], fallback: str) -> str:
    word = re.sub(r"\s+", " ", str(value or "").strip().lower()).replace("_", " ")
    for option in allowed:
        if word == option or word == option.replace(" ", "_"):
            return option
    return fallback


def _confidence(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.5
    if number > 1:  # 80 meaning 80%
        number = number / 100
    return round(max(0.0, min(1.0, number)), 2)


def _list(value: Any) -> List[Dict[str, Any]]:
    return [x for x in value if isinstance(x, dict)] if isinstance(value, list) else []


def tidy(raw: Any) -> Dict[str, Any]:
    raw = raw if isinstance(raw, dict) else {}
    transcript = []
    for line in _list(raw.get("transcript")):
        words = str(line.get("text") or "").strip()[:600]
        if words:
            transcript.append({"speaker": _text(line.get("speaker"), 40) or "Someone", "time": _text(line.get("time"), 20),
                               "text": words})
        if len(transcript) >= MAX_LINES:
            break

    analysis = raw.get("conversation_analysis") if isinstance(raw.get("conversation_analysis"), dict) else {}
    people: List[Dict[str, str]] = []
    for p in _list(analysis.get("participants")):
        pid, label = _text(p.get("id"), 40), _text(p.get("label"), 40)
        if pid and label and pid not in {x["id"] for x in people}:
            people.append({"id": pid, "label": label})
        if len(people) >= MAX_PEOPLE:
            break
    topics: List[Dict[str, str]] = []
    for t in _list(analysis.get("topics")):
        tid, label = _text(t.get("id"), 40), _text(t.get("label"), 60)
        if tid and label and tid not in {x["id"] for x in topics}:
            topics.append({"id": tid, "label": label, "kind": _choice(t.get("kind"), TOPIC_KINDS, "other"),
                           "description": _text(t.get("description"), 200)})
        if len(topics) >= MAX_TOPICS:
            break
    person_ids = {p["id"] for p in people}
    topic_ids = {t["id"] for t in topics}

    def links(rows: Any, a: str, b: str, ids_a: set, ids_b: set, field: str, allowed: List[str]) -> List[Dict[str, Any]]:
        out = []
        for row in _list(rows):
            x, y = _text(row.get(a), 40), _text(row.get(b), 40)
            if x in ids_a and y in ids_b and not (ids_a is ids_b and x == y):
                out.append({a: x, b: y, field: _choice(row.get(field), allowed, "unclear"),
                            "evidence": _text(row.get("evidence"), 200), "confidence": _confidence(row.get("confidence"))})
            if len(out) >= MAX_LINKS:
                break
        return out

    is_chat = raw.get("is_chat_screenshot") is not False and bool(transcript)
    return {
        "is_chat": is_chat,
        "summary": _text(raw.get("summary") or analysis.get("summary"), 240) if is_chat else "",
        "transcript": transcript if is_chat else [],
        "text": "\n".join(f"{line['speaker']}: {line['text']}" for line in transcript) if is_chat else "",
        "map": {
            "participants": people,
            "topics": topics,
            "person_topic": links(analysis.get("person_topic_attitudes"), "person_id", "topic_id", person_ids, topic_ids,
                                  "attitude", ATTITUDES_TO_TOPICS),
            "person_person": links(analysis.get("person_person_attitudes"), "from", "to", person_ids, person_ids,
                                   "attitude", ATTITUDES_TO_PEOPLE),
            "topic_topic": links(analysis.get("topic_topic_relations"), "from_topic_id", "to_topic_id", topic_ids,
                                 topic_ids, "relationship", RELATIONS),
        } if is_chat else {"participants": [], "topics": [], "person_topic": [], "person_person": [], "topic_topic": []},
    }


def words_in(result: Dict[str, Any]) -> str:
    """Everything in the map that a person would read, for the safety check on the answer."""
    parts: List[Optional[str]] = [result.get("summary")]
    for t in result["map"]["topics"]:
        parts += [t["label"], t["description"]]
    for kind in ("person_topic", "person_person", "topic_topic"):
        parts += [row["evidence"] for row in result["map"][kind]]
    return "\n".join(p for p in parts if p)
