"""Explicit event dates, as in lib/search/events.js. Never use a service's age."""
import re
from calendar import monthrange
from datetime import date, datetime, timezone
from typing import Any, Mapping

_EVENT = re.compile(r'\b(?:conference|convention|webinar|workshop|seminar|symposium|summit|festival|meetup|event)\b', re.I)
_IGNORE = re.compile(r'\b(?:since|founded|established|opened|launched|updated|deadline|register by|registration closes)(?: on| in)?\s*$', re.I)
_MONTHS: tuple[str, ...] = ('jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec')
_MONTH = r'(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?'
_DAY = r'(\d{1,2})(?:st|nd|rd|th)?'
_TO = r'\s*(?:[-–—]|to|through|until)\s*'
_DATE = re.compile(rf'\b(?:(20\d\d)-(\d\d)-(\d\d)|{_MONTH} +(?:{_DAY}(?:{_TO}{_DAY})?,? +)?(20\d\d)|{_DAY} +{_MONTH},? +(20\d\d))\b', re.I)


def event_ended(row: Mapping[str, Any], today: date | None = None) -> bool:
    """Exclude only after the last explicitly dated occurrence has finished."""
    title = f"{row.get('name') or ''} {row.get('category') or ''}"
    text = f"{title}. {row.get('description') or ''}"
    if '20' not in text or not _EVENT.search(text):
        return False
    named = _EVENT.search(title)
    days: list[date] = []
    for m in _DATE.finditer(text):
        before = text[max(0, m.start() - 95):m.start()]
        if _IGNORE.search(before) or (not named and not _EVENT.search(re.split(r'[.!?]', before)[-1])):
            continue
        year = int(m[1] or m[7] or m[10])
        month = int(m[2]) if m[2] else _MONTHS.index((m[4] or m[9])[:3].lower()) + 1
        try:
            day = int(m[3] or m[6] or m[5] or m[8] or monthrange(year, month)[1])
            days.append(date(year, month, day))
        except ValueError:
            continue  # An invalid date is not evidence of expiry.
    return bool(days) and max(days) < (today or datetime.now(timezone.utc).date())