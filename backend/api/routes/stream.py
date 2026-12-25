"""
Stream: make sense of a message (core/stream; docs/stream-2026-12.md). From "Autinerary Stream", the Humber FAST
team's prototype (August 2026), brought into Autinerary.

POST /api/stream/explain     { "text", "llm_config"? }
  → { "configured", "text", "words": [{ word, category, simple, in_context, sure, start, end }], "model", "modelLabel",
      "safety" }: the words that may not mean what they say, each with where it is in the text (start and end in
      UTF-16 units, as JavaScript counts) and what it means.
POST /api/stream/tasks       { "text", "llm_config"? }
  → { "configured", "plan": { has_tasks, summary, tasks: [...], hidden_meanings, questions, reply }, "model",
      "modelLabel", "safety" }: what the message asks the reader to do, in order.
POST /api/stream/screenshot  { "image": "data:image/...;base64,...", "llm_config"? }
  → { "configured", "is_chat", "summary", "transcript": [{ speaker, time, text }], "text", "map": {...}, "model",
      "modelLabel", "safety" }: a chat screenshot read out, and who seems to feel what about what.

Signed in only (it spends the person's AI budget). Each goes through the safety check, as the assistant does
(core/moderation.py), read as a message they were sent ("received") and an explanation of it ("explained"): contact
details hidden from the AI, the crisis lines whenever the words suggest someone may be at risk (even when no model
answers, or at a limit), and an answer that fails the check left out. A screenshot is read by the model first, so its
words are checked once read. With No-AI mode on (core/no_ai.py) nothing is sent: the answer says so. Nothing is kept:
not the words, the picture, nor the answer.
"""
import re
from typing import Any, Dict, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from api.auth_guard import current_user_id
from core import budget, llm, moderation
from core.stream import conversation, plans, prompts, spans

router = APIRouter()

AGENT = "stream"
MAX_TEXT = 6000
# A screenshot as a data URL: the page makes it smaller first (frontend lib/photoToSend.ts, about 3 MB at most).
MAX_IMAGE = 4_000_000
_IMAGE = re.compile(r"data:image/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+")

NOT_SET_UP = "Stream isn't set up on this server yet."
NO_ANSWER = "Stream couldn't read that just now. Please try again in a minute."
LEFT_OUT = ("Stream's answer didn't pass the safety check, so it's left out. Try a different part of the message, or "
            "ask someone you trust about it.")
NO_PICTURES = ("The AI model you chose reads words only, so it can't read a screenshot. Copy the messages and paste "
               "them as text instead, or choose the default model in Settings.")
# The crisis lines, without a model: not when none is set up, not at a limit.
CARE = {"by": "rules", "care": True, "hidden": [], "rewritten": False, "dropped": False}


class TextIn(BaseModel):
    text: str = Field(default="", max_length=60_000)
    llm_config: Optional[Dict[str, Any]] = None


class ImageIn(BaseModel):
    image: str = Field(default="", max_length=6_000_000)
    llm_config: Optional[Dict[str, Any]] = None


def _words(text: str) -> str:
    """The text as given, with Windows line ends made plain and the ends trimmed: the page marks places in this."""
    return str(text or "").replace("\r\n", "\n").replace("\r", "\n").strip()


def _too_long(text: str) -> None:
    if len(text) < 2:
        raise HTTPException(status_code=400, detail="Paste a message or some text first.")
    if len(text) > MAX_TEXT:
        raise HTTPException(status_code=413, detail=f"That's longer than Stream reads at once ({MAX_TEXT:,} characters). "
                                                    "Try one part of it.")


def _in_danger(text: str) -> bool:
    return moderation.enabled() and bool(moderation.crisis_in(text))


def _off(in_danger: bool) -> Dict[str, Any]:
    """No model answers: No-AI mode for this account, a child's account (core/child_accounts.py), or none set up."""
    from core import child_accounts, no_ai
    safety = dict(CARE) if in_danger else None
    if no_ai.blocked():
        return {"configured": False, "noAi": True, "message": no_ai.REFUSED, "safety": safety}
    if child_accounts.current():
        return {"configured": False, "noAi": True, "message": child_accounts.UNAVAILABLE, "safety": safety}
    return {"configured": False, "message": NOT_SET_UP, "safety": safety}


async def _check_asked(text: str) -> Tuple[Optional[moderation.Verdict], str, str]:
    """The safety check on what the person gave: (its verdict or None, where the words go, the words the AI may read,
    with contact details hidden unless they stay on the person's own device)."""
    if not moderation.enabled():
        return None, "unchecked", text
    where = moderation.where_words_go()
    if where == "none":
        return None, where, text
    asked = await moderation.check_message(text, where, direction="received")
    return asked, where, asked.text


async def _check_answer(words: str, asked: Optional[moderation.Verdict], where: str):
    """The safety check on the answer: (its verdict or None, "dropped" when it must be left out, else None)."""
    if asked is None or not words.strip():
        return None, None
    replied = await moderation.check_reply(words, where, direction="explained")
    return replied, ("dropped" if replied.action == "rewrite" else None)


def _safety(asked, replied=None, outcome=None) -> Optional[Dict[str, Any]]:
    return moderation.for_screen(asked, replied, outcome) if asked is not None else None


def _finish(body: Dict[str, Any], asked, replied, outcome: Optional[str], used: Optional[str]) -> Dict[str, Any]:
    if outcome == "dropped":
        # Our own words replace it, so it carries no model and no AI label.
        return {"configured": True, "dropped": True, "message": LEFT_OUT, "safety": _safety(asked, replied, outcome)}
    return {"configured": True, **body, "model": used, "modelLabel": moderation.model_label(used),
            "safety": _safety(asked, replied, outcome)}


async def _at_limit(e: budget.LimitExceeded, asked, in_danger: bool, actor: str) -> Dict[str, Any]:
    """A limit was reached. Someone who may be at risk still gets the crisis lines, with the limit said beside them."""
    if in_danger or (asked is not None and asked.action == "care"):
        await moderation.record(AGENT, asked, None, None, actor=actor)
        return {"configured": True, "error": e.message, "safety": _safety(asked) or dict(CARE)}
    raise HTTPException(status_code=429, detail=e.message)


def _passage(label: str, text: str) -> str:
    return f"{llm.USER_TEXT_RULE}\n\n{label}:\n{llm.user_text(text, MAX_TEXT)}"


@router.post("/explain")
async def explain(req: TextIn, actor: str = Depends(current_user_id)):
    text = _words(req.text)
    _too_long(text)
    in_danger = _in_danger(text)
    asked = replied = outcome = None
    try:
        with llm.use_selection(llm.parse_selection(req.llm_config), actor=actor, verified=True):
            if not llm.is_enabled():
                return _off(in_danger)
            asked, where, shown = await _check_asked(text)
            raw = await llm.complete_json(prompts.EXPLAIN_SYSTEM, _passage("Passage", shown), temperature=0.1,
                                          max_tokens=2500, agent=AGENT)
            used = llm.active_model_id(AGENT)
            if not isinstance(raw, dict):
                await moderation.record(AGENT, asked, None, None, actor=actor)
                return {"configured": True, "error": NO_ANSWER, "safety": _safety(asked)}
            words = spans.place_all(text, raw.get("difficultWords") or raw.get("difficult_words"))
            replied, outcome = await _check_answer(
                "\n".join(f"{w['word']}: {w['simple']} {w['in_context']}" for w in words), asked, where)
    except budget.LimitExceeded as e:
        return await _at_limit(e, asked, in_danger, actor)
    await moderation.record(AGENT, asked, replied, outcome, actor=actor)
    return _finish({"text": text, "words": words}, asked, replied, outcome, used)


@router.post("/tasks")
async def tasks(req: TextIn, actor: str = Depends(current_user_id)):
    text = _words(req.text)
    _too_long(text)
    in_danger = _in_danger(text)
    asked = replied = outcome = None
    try:
        with llm.use_selection(llm.parse_selection(req.llm_config), actor=actor, verified=True):
            if not llm.is_enabled():
                return _off(in_danger)
            asked, where, shown = await _check_asked(text)
            raw = await llm.complete_json(prompts.TASKS_SYSTEM, _passage("Message", shown), temperature=0.1,
                                          max_tokens=2200, agent=AGENT)
            used = llm.active_model_id(AGENT)
            if not isinstance(raw, dict):
                await moderation.record(AGENT, asked, None, None, actor=actor)
                return {"configured": True, "error": NO_ANSWER, "safety": _safety(asked)}
            plan = plans.tidy(raw)
            replied, outcome = await _check_answer(plans.words_in(plan), asked, where)
    except budget.LimitExceeded as e:
        return await _at_limit(e, asked, in_danger, actor)
    await moderation.record(AGENT, asked, replied, outcome, actor=actor)
    return _finish({"plan": plan}, asked, replied, outcome, used)


@router.post("/screenshot")
async def screenshot(req: ImageIn, actor: str = Depends(current_user_id)):
    image = (req.image or "").strip()
    if not _IMAGE.fullmatch(image):
        raise HTTPException(status_code=400, detail="Add a screenshot as a picture (PNG, JPEG, WebP or GIF).")
    if len(image) > MAX_IMAGE:
        raise HTTPException(status_code=413, detail="That picture is too large. Try a tighter crop.")
    asked = replied = outcome = None
    in_danger = False
    try:
        with llm.use_selection(llm.parse_selection(req.llm_config), actor=actor, verified=True):
            if not llm.is_enabled():
                return _off(False)
            if not llm.reads_images(AGENT):
                return {"configured": True, "readsImages": False, "message": NO_PICTURES}
            raw = await llm.complete_json_image(prompts.SCREENSHOT_SYSTEM, "Read this screenshot.", image,
                                                temperature=0.1, max_tokens=2500, agent=AGENT)
            used = llm.active_model_id(AGENT)
            if not isinstance(raw, dict):
                return {"configured": True, "error": NO_ANSWER}
            result = conversation.tidy(raw)
            # The picture has been read: its words are checked now, as a message is (the crisis lines, the record),
            # and what the map says is checked as an answer.
            if result["text"]:
                in_danger = _in_danger(result["text"])
                asked, where, _shown = await _check_asked(result["text"])
                replied, outcome = await _check_answer(conversation.words_in(result), asked, where)
    except budget.LimitExceeded as e:
        return await _at_limit(e, asked, in_danger, actor)
    await moderation.record(AGENT, asked, replied, outcome, actor=actor)
    return _finish(result, asked, replied, outcome, used)
