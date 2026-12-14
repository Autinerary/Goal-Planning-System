"""
Where each explained phrase is in the text, so the page can mark it.

From the Humber FAST team's span logic (their backend/services/span_utils.py): every place a phrase appears is marked,
as a whole word when it begins and ends with a letter or digit ("bank" is never the end of "riverbank"); a one-word
item that is only a small common word is dropped; and the same phrase, place and category is kept once. The list is in
reading order (theirs was by category: the page groups them when it needs to).

Sturdier here:
- curly and straight quotes match each other ("I’m" in the text, "I'm" from the model), and so do a line break or two
  spaces inside a phrase and the single space the model writes;
- a phrase with punctuation the text doesn't have ("Great job!" for "Great job,") is found without it;
- an emoji can be an item (a laughing face after a complaint);
- the places are counted as the browser counts them (UTF-16), because an emoji is one character here and two there:
  without that, every mark after the first emoji would be in the wrong place.
"""
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

from core.stream.prompts import CATEGORIES

CATEGORY_ORDER = {name: i for i, name in enumerate(CATEGORIES)}
# Items a single word can carry (the prompt allows these); for the rest, a lone small word is noise.
ONE_WORD_KINDS = {"Multiple Meanings", "Abstract Concept", "Emotion/Feeling"}
CUE_KINDS = {"Social Cue", "Sarcasm/Irony"}
STOP_WORDS = {"the", "a", "an", "and", "or", "but", "to", "of", "in", "on", "at", "for", "with", "by", "from", "as",
              "is", "are", "was", "were", "be", "been", "it", "its", "i", "me", "my", "you", "your", "he", "him", "his",
              "she", "her", "we", "us", "our", "they", "them", "their", "this", "that", "there", "here", "then", "than",
              "so", "do", "if", "not"}
MAX_ITEMS = 60
MAX_PLACES_PER_PHRASE = 10

_QUOTES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'", "“": '"', "”": '"'})
_EDGE_PUNCTUATION = re.compile(r"""^[\s"'“”‘’«»(\[]+|[\s"'“”‘’«».,!?;:)\]…]+$""")


def _fold(text: str) -> str:
    """Curly quotes as straight ones, one character for one, so places in the folded text are places in the text."""
    return text.translate(_QUOTES)


def _text(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _pattern(phrase: str) -> Optional[re.Pattern]:
    words = _fold(phrase).split()
    if not words:
        return None
    body = r"\s+".join(re.escape(w) for w in words)
    start = r"(?<!\w)" if re.match(r"\w", words[0]) else ""
    end = r"(?!\w)" if re.search(r"\w$", words[-1]) else ""
    return re.compile(start + body + end, re.IGNORECASE)


def places(text: str, phrase: str) -> List[Tuple[int, int]]:
    """Every (start, end) where the phrase is in the text, in Python's character counts."""
    folded = _fold(text)
    for candidate in (phrase, _EDGE_PUNCTUATION.sub("", phrase)):
        pattern = _pattern(candidate) if candidate else None
        if pattern is None:
            continue
        found = [(m.start(), m.end()) for m in pattern.finditer(folded)]
        if found:
            return found[:MAX_PLACES_PER_PHRASE]
    return []


def _noise(word: str, category: str) -> bool:
    """A one-word item that is only a small common word. Not for the kinds a single word can carry, and a short reply
    ("k", "ok") can be a cue: in a chat, "k." after a long message says something."""
    single = word.strip().lower()
    if len(single.split()) != 1 or category in ONE_WORD_KINDS:
        return False
    if single in STOP_WORDS:
        return True
    return len(single) <= 2 and single.isascii() and category not in CUE_KINDS


def _utf16(text: str) -> List[int]:
    """For each character index (and the end), the same place counted in UTF-16 units, as JavaScript counts."""
    out = [0]
    for ch in text:
        out.append(out[-1] + (2 if ord(ch) > 0xFFFF else 1))
    return out


def place_all(text: str, items: Optional[Iterable[Any]]) -> List[Dict[str, Any]]:
    """The model's items, each at every place it is in the text: {word, category, simple, in_context, sure, start, end},
    with start and end in UTF-16 units. Items that aren't in the text, or aren't a known category, are dropped."""
    text = str(text or "")
    found: List[Dict[str, Any]] = []
    seen = set()
    for item in items or []:
        if not isinstance(item, dict):
            continue
        category = _text(item.get("category"), 40)
        if category not in CATEGORY_ORDER:
            continue
        phrase = _text(item.get("phrase") or item.get("word"), 200)
        simple = _text(item.get("simple"), 300)
        in_context = _text(item.get("in_context"), 600)
        if not phrase or not (simple or in_context):
            continue
        for start, end in places(text, phrase):
            word = text[start:end]
            if _noise(word, category):
                continue
            key = (start, end, category)
            if key in seen:
                continue
            seen.add(key)
            found.append({"word": word, "category": category, "simple": simple, "in_context": in_context,
                          "sure": item.get("sure") is not False, "start": start, "end": end})
    # In the order they're read, then by kind, the longer first where two start together.
    found.sort(key=lambda w: (w["start"], CATEGORY_ORDER[w["category"]], -(w["end"] - w["start"])))
    found = found[:MAX_ITEMS]
    units = _utf16(text)
    for w in found:
        w["start"], w["end"] = units[w["start"]], units[w["end"]]
    return found
