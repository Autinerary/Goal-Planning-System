"""
No-AI mode: nothing a person types or has saved is sent to an AI model.

The team, December 2026: "No AI mode / AI-less mode", "a toggle that no information is going through the AI". One
switch in Settings, kept with the account (profiles.preferences.noAi) and honoured by all three apps. In this one:

  - no model answers anything for them (core/llm.py: resolve and is_enabled), a cloud model or their own device's,
    so every agent takes the path it already has for "no model": a plan from the templates, a journal entry saved
    without a reading, general guidance, the assistant saying it isn't available;
  - no summary of them is embedded (core/agents/pattern_recognition_agent.py), and the sweep that rebuilds vectors
    takes theirs out instead (core/pattern_reindex.py);
  - the safety check uses its word rules only: with no model there is nowhere to send words (core/moderation.py);
  - sharing an agent needs an AI check for harmful content, so it is refused (api/routes/shared_agents.py);
  - jobs on their own device's model are refused (api/routes/device.py), and so is the training tools' scrubber,
    which is a model too (api/routes/training.py);
  - the fine-tuning exports leave their rows out (scripts/export_reflections_for_lora.py, scripts/modal_app.py).

How a request is known to be theirs: NoAiMiddleware reads the account id from the request's sign-in token and, for
requests that change something, looks the switch up once, off the event loop, before the route runs. Anything else
that reaches a model looks it up at that moment. The id is taken from the token without checking its signature.
That is safe here because the answer can only take AI away: a made-up token gains nothing, and every route still
checks the token itself before doing anything for that person.

If the switch can't be read (the database didn't answer), the request is treated as No-AI: a plan from the
templates is better than a promise broken.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import re
from contextvars import ContextVar
from typing import Any, Dict, Iterable, Optional, Set

from core import child_accounts

# The key in profiles.preferences. The app's Settings writes it (frontend/lib/noAi.ts) and ResourceHub reads it too.
PREFERENCE = "noAi"

# Said to the person wherever something is refused because of it.
REFUSED = "No-AI mode is on, so this isn't available. You can turn it off in Settings."

# How long a request waits for the switch before going on as a No-AI one.
READ_SECONDS = 4.0

# The account the current request's sign-in token names, and what has been read for accounts in this request.
_caller: ContextVar[Optional[str]] = ContextVar("no_ai_caller", default=None)
_memo: ContextVar[Optional[Dict[str, bool]]] = ContextVar("no_ai_memo", default=None)

_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def claims_in(token: Optional[str]) -> Dict[str, Any]:
    """What a sign-in token says, or {}. Not verified: see the module's note."""
    if not token or token.count(".") != 2:
        return {}
    try:
        body = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:
        return {}
    return claims if isinstance(claims, dict) else {}


def account_in(token: Optional[str]) -> Optional[str]:
    """The account id a sign-in token names ("sub"), or None. Not verified: see the module's note."""
    sub = claims_in(token).get("sub")
    return sub if isinstance(sub, str) and _UUID.match(sub) else None


def _bearer(authorization: Optional[str]) -> Optional[str]:
    parts = (authorization or "").split(" ", 1)
    return parts[1].strip() or None if len(parts) == 2 and parts[0].lower() == "bearer" else None


def switch_in(preferences: Any) -> bool:
    """Whether saved preferences have No-AI mode on. Only a real `true` counts."""
    if isinstance(preferences, str):
        try:
            preferences = json.loads(preferences)
        except ValueError:
            return False
    return isinstance(preferences, dict) and preferences.get(PREFERENCE) is True


def read(user_id: str, sb: Any = None) -> bool:
    """Looks the switch up now. Synchronous (supabase-py): from async code, run it with asyncio.to_thread.

    No database configured means no accounts, so no switch. A database that doesn't answer means we can't tell,
    and then it is on.
    """
    if sb is None:
        from database.supabase_client import get_supabase
        sb = get_supabase()
    if sb is None:
        return False
    try:
        rows = getattr(sb.table("profiles").select("preferences").eq("id", user_id).limit(1).execute(), "data", None) or []
    except Exception as e:
        print(f"[no_ai] the switch couldn't be read ({type(e).__name__}); treating this request as No-AI")
        return True
    return switch_in(rows[0].get("preferences") if rows else None)


def is_on(user_id: Optional[str]) -> bool:
    """Whether this account has No-AI mode on, read at most once per request."""
    if not user_id:
        return False
    memo = _memo.get()
    if memo is not None and user_id in memo:
        return memo[user_id]
    on = read(user_id)
    if memo is not None:
        memo[user_id] = on
    return on


def blocked() -> bool:
    """Whether the account this request is from has No-AI mode on. False for a request from nobody in particular."""
    return is_on(_caller.get())


@contextlib.contextmanager
def acting_for(user_id: Optional[str], on: Optional[bool] = None):
    """Work done for one account outside an ordinary request: a socket, or a job. `on` is the switch if the caller
    has already read it (off the event loop), so it isn't read again here."""
    memo: Dict[str, bool] = dict(_memo.get() or {})
    if user_id and on is not None:
        memo[user_id] = on
    caller, known = _caller.set(user_id), _memo.set(memo)
    try:
        yield
    finally:
        _caller.reset(caller)
        _memo.reset(known)


def accounts_on(sb: Any) -> Set[str]:
    """Every account with No-AI mode on: for jobs that read many people's rows at once. Raises if it can't tell,
    so such a job stops instead of going ahead without knowing."""
    ids: Set[str] = set()
    start, page = 0, 1000
    while True:
        rows = getattr(sb.table("profiles").select("id, preferences").eq(f"preferences->>{PREFERENCE}", "true")
                       .range(start, start + page - 1).execute(), "data", None) or []
        ids.update(str(r["id"]) for r in rows if r.get("id") and switch_in(r.get("preferences")))
        if len(rows) < page:
            return ids
        start += page


def without(rows: Iterable[Dict[str, Any]], off: Set[str], key: str = "user_id") -> list:
    """`rows` without those belonging to accounts in `off`."""
    return [r for r in rows if str(r.get(key)) not in off]


class NoAiMiddleware:
    """Notes whose request this is (and whether it's a child's account: core/child_accounts.py), and reads their switch
    before a request that changes something runs."""

    # Requests that only read never start work with a model; anything that does looks the switch up itself.
    _READS = {"GET", "HEAD", "OPTIONS"}

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            # Sockets carry their token in the first message: api/routes/device.py checks there.
            await self.app(scope, receive, send)
            return
        authorization = next((v.decode("latin-1") for k, v in scope.get("headers") or [] if k == b"authorization"), None)
        token = _bearer(authorization)
        user_id = account_in(token)
        memo: Dict[str, bool] = {}
        if user_id and scope.get("method") not in self._READS:
            try:
                memo[user_id] = await asyncio.wait_for(asyncio.to_thread(read, user_id), READ_SECONDS)
            except asyncio.TimeoutError:
                # The database is slow: the request goes on, as a No-AI one, instead of waiting on this.
                print("[no_ai] the switch wasn't read in time; treating this request as No-AI")
                memo[user_id] = True
        caller, known = _caller.set(user_id), _memo.set(memo)
        try:
            with child_accounts.noted(child_accounts.in_claims(claims_in(token))):
                await self.app(scope, receive, send)
        finally:
            _caller.reset(caller)
            _memo.reset(known)
