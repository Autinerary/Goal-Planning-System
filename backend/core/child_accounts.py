"""
Accounts that belong to someone under 18: nothing they write goes to Google's Gemini.

Autinerary is for adults, with one exception: an account a parent or guardian approved for their child
(api/auth_guard.py). Google's terms for its AI services (Service Specific Terms, "Generative AI Services", Age
Restrictions; read 25 December 2026) don't allow them in what people under 18 use. So while Gemini answers for the
app, a child's account works as one with No-AI mode on does: a plan from the templates, a journal entry saved without
a reading, no assistant. The crisis lines still show, because those are our own word rules. A model on the child's
own device, or one we run ourselves, isn't Google's, so it can still answer (core/llm.py, resolve).

An adult planning for a child uses their own account, so that isn't affected.

How a request is known to be a child's: the sign-in token says so. Supabase puts the account's metadata in it, and
the app sets managed_by_guardian and the date of birth there when the account is made (frontend app/api/auth/signup,
app/api/family). NoAiMiddleware (core/no_ai.py) reads it before the route runs. As there, the signature isn't checked:
the answer can only take AI away, and every route still checks the token itself.
"""
from __future__ import annotations

import contextlib
from contextvars import ContextVar
from datetime import date
from typing import Any, Dict, Optional

ADULT_AGE = 18

# Said to the person where something only a model can do is asked for.
UNAVAILABLE = "AI answers aren't available on accounts for people under 18. Everything else here works without them."

_current: ContextVar[bool] = ContextVar("childs_account", default=False)


def _age(born: Any) -> Optional[int]:
    try:
        birthday = date.fromisoformat(str(born)[:10])
    except ValueError:
        return None
    today = date.today()
    return today.year - birthday.year - ((today.month, today.day) < (birthday.month, birthday.day))


def in_claims(claims: Optional[Dict[str, Any]]) -> bool:
    """Whether a sign-in token's contents are a child's: a guardian manages the account, or its date of birth is
    under 18 years ago. Where our server and the person's own profile disagree about the date, ours counts."""
    if not isinstance(claims, dict):
        return False
    ours, theirs = (claims.get(k) if isinstance(claims.get(k), dict) else {} for k in ("app_metadata", "user_metadata"))
    if ours.get("managed_by_guardian") or theirs.get("managed_by_guardian"):
        return True
    age = _age(ours.get("date_of_birth") or theirs.get("date_of_birth") or "")
    return age is not None and age < ADULT_AGE


def read(user_id: str, sb: Any) -> bool:
    """The same, from the account's profile: for work done with nobody signed in (core/pattern_reindex.py).
    Synchronous (supabase-py). Raises when the database doesn't answer, so the work waits for the next time."""
    rows = getattr(sb.table("profiles").select("managed_by_guardian, date_of_birth").eq("id", user_id).limit(1)
                   .execute(), "data", None) or []
    return in_claims({"app_metadata": rows[0]}) if rows else False


def current() -> bool:
    """Whether the request being answered is from a child's account."""
    return _current.get()


@contextlib.contextmanager
def noted(child: bool):
    """Everything in this block is for a child's account, or isn't."""
    token = _current.set(bool(child))
    try:
        yield
    finally:
        _current.reset(token)
