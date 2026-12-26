"""Per-user, per-model spend and rate limits for the LLM harness.

Letting users pick the model makes cost a user-controlled variable: high effort
on a large model is a multiple of the default path, and nothing before this
stopped one account from running that repeatedly.

Three limits, checked in this order:

  1. Requests per minute — catches a runaway loop or a stuck retry.
  2. Tokens per day     — the real spend proxy. Effort and model size both
                          land here, so no separate "expensive model" rule is
                          needed: high effort simply consumes the budget faster.
  3. Dollars per day    — only when the operator has configured prices.

Prices are NOT hardcoded. Provider pricing is a real-world fact that changes
without notice, and a stale table would produce confident, wrong dollar
figures. Set MODEL_PRICING to opt in:

    MODEL_PRICING='{"gemini-flash-lite":{"in":0.33,"out":2.75}}'  # USD per 1M, see docs/gemini.md

Only show a dollar total if every recorded call has a price. The spend guard
still counts known costs, and token limits apply whether priced or not.

State lives in Supabase (public.llm_usage) so it survives a restart and is
shared across workers. In-memory counters are kept in front of it as a
per-process cache: the pre-call check must not add a database round trip to
every LLM call on a ~55s generation path. The cache is refreshed from the
ledger when it is cold, so a restart reloads the real total instead of
silently granting everyone a fresh allowance.

Without Supabase configured this degrades to memory only — still a runaway
guard, just not durable.

Nothing here makes a request wait on the database (bug audit, 17 November
2026, item 34): the ledger's row for each call is written in the background
(_write_later), and the occasional re-read of a person's total is done
outside the lock, which code on the event loop takes. check() can still read
the ledger, so async code runs it in a worker thread (core/llm.py, _guard).
"""

from __future__ import annotations

import json
import math
import os
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Deque, Dict, List, Optional, Tuple

from core import model_registry as registry
from database.supabase_client import get_supabase

TABLE = "llm_usage"
DAY_SECONDS = 86_400
MINUTE_SECONDS = 60

# How long a per-user total is trusted before it is re-read from the ledger.
# Keeps the hot path in memory while bounding drift between workers.
CACHE_TTL_SECONDS = 60


def _int_env(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default
    return value if value > 0 else default


def _float_env(name: str) -> Optional[float]:
    raw = os.getenv(name, "").strip()
    if not raw:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if math.isfinite(value) and value > 0 else None


REQUESTS_PER_MINUTE = _int_env("LLM_REQUESTS_PER_MINUTE", 30)
TOKENS_PER_DAY = _int_env("LLM_TOKENS_PER_DAY", 300_000)
SPEND_PER_DAY_USD = _float_env("LLM_SPEND_PER_DAY_USD")

# Anonymous callers share one bucket. Without it, a single unauthenticated
# client could mint a fresh identity per request and bypass the limit entirely.
ANONYMOUS = "anonymous"


# Warn even if only one model's price was unusable.
PRICING_ERROR: Optional[str] = None


def _vertex_names() -> Dict[str, Tuple[str, ...]]:
    """The ledger uses the stable id. Operators may have priced the exact wire name instead."""
    aliases = {}
    for model in registry.MODELS.values():
        if model.provider == "google":
            wire = registry.wire_name(model)
            names = (model.id, wire, wire.removeprefix("google/"))
            for name in names:
                aliases[name] = names
    return aliases


_VERTEX_NAMES = _vertex_names()


def _dollars(value: object) -> Optional[float]:
    # A database numeric can also arrive as a string. Never count a bad value as zero.
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        amount = float(value)
    except (ValueError, OverflowError):
        return None
    return amount if math.isfinite(amount) and amount >= 0 else None


def _valid_price(name: str, entry: object) -> bool:
    # Exactly two JSON numbers in USD per million. Don't silently ignore a different unit.
    if not isinstance(entry, dict) or entry.keys() != {"in", "out"}:
        return False
    for rate in entry.values():
        if not isinstance(rate, (int, float)) or _dollars(rate) is None:
            return False
        # Both US Vertex chat rates, if entered per token or per thousand, fall below a cent.
        # Reject the wrong scale rather than guessing a multiplier or substituting a price.
        if name in _VERTEX_NAMES and rate < 0.01:
            return False
    return True


def _load_pricing() -> Dict[str, Dict[str, float]]:
    """USD per 1M tokens, keyed by model id. Empty when unconfigured."""
    global PRICING_ERROR
    PRICING_ERROR = None
    raw = os.getenv("MODEL_PRICING", "").strip()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except ValueError:
        PRICING_ERROR = 'Invalid MODEL_PRICING JSON. Each model needs "in" and "out" prices in USD per 1M tokens.'
        print(f"[budget] {PRICING_ERROR}")
        return {}

    prices: Dict[str, Dict[str, float]] = {}
    if not isinstance(parsed, dict):
        PRICING_ERROR = "MODEL_PRICING must be a JSON object keyed by model id."
        print(f"[budget] {PRICING_ERROR}")
        return prices
    for model_id, entry in parsed.items():
        if model_id and model_id == model_id.strip() and _valid_price(model_id, entry):
            prices[model_id] = {"in": float(entry["in"]), "out": float(entry["out"])}

    if not prices or len(prices) != len(parsed):
        PRICING_ERROR = (
            'Invalid MODEL_PRICING entries ignored. Supply both "in" and "out" as numbers in USD per 1M tokens. '
            'For Vertex chat check for rates below $0.01 per million.'
        )
        print(f"[budget] {PRICING_ERROR}")
    return prices


PRICING = _load_pricing()


def pricing_configured() -> bool:
    return bool(PRICING)


class LimitExceeded(RuntimeError):
    """Raised when a call would exceed a configured limit."""

    def __init__(self, limit: str, message: str):
        super().__init__(message)
        self.limit = limit
        self.message = message


@dataclass(frozen=True)
class _LedgerTotals:
    tokens: int = 0
    usd: float = 0.0  # Known costs only, even if some calls were unpriced.
    unpriced_calls: int = 0


@dataclass
class _Usage:
    requests: Deque[float] = field(default_factory=deque)
    # [timestamp, tokens, usd or None, written] — this process's own calls only.
    # `written` turns True once the call's ledger row has been written (or the
    # write gave up), so a re-read of the ledger knows which calls it counts.
    spend: Deque[List] = field(default_factory=deque)
    # Totals loaded from the ledger, covering calls this process never saw.
    persisted: _LedgerTotals = _LedgerTotals()
    loaded_at: float = 0.0
    # Only a session-verified id exists in auth.users, which the ledger's
    # foreign key requires. An unverified id is also a spoofing vector: it
    # would let a caller bill their spend to someone else's account.
    verified: bool = False

    def prune(self, now: float) -> None:
        while self.requests and now - self.requests[0] > MINUTE_SECONDS:
            self.requests.popleft()
        while self.spend and now - self.spend[0][0] > DAY_SECONDS:
            self.spend.popleft()

    def tokens_today(self) -> int:
        return self.persisted.tokens + sum(e[1] for e in self.spend)

    def usd_today(self) -> float:
        return self.persisted.usd + sum(e[2] for e in self.spend if e[2] is not None)

    def unpriced_calls(self) -> int:
        return self.persisted.unpriced_calls + sum(e[2] is None for e in self.spend)


_usage: Dict[str, _Usage] = {}
_lock = threading.Lock()

# None = untried. Set from real read/write outcomes, because "Supabase is
# configured" is not the same claim as "the ledger works" — the table may not
# be migrated yet, and reporting durable counts that silently reset is worse
# than admitting they are volatile.
_ledger_ok: Optional[bool] = None


def _is_uuid(value: str) -> bool:
    """Onboarding can run before a session exists, so ids are not always UUIDs."""
    try:
        from uuid import UUID
        UUID(str(value))
        return True
    except (ValueError, AttributeError, TypeError):
        return False


def _load_persisted(actor: str, verified: bool) -> Optional[Tuple[int, float, int]]:
    """Sum the last 24h from the ledger. None when it could not be read.

    None and (0, 0.0, 0) must stay distinct: the first means "unknown, keep what
    this process counted", the second means "genuinely nothing used today".
    Conflating them let a failed read erase the in-memory total, which removed
    the limit entirely.
    """
    sb = get_supabase()
    if sb is None:
        return None

    global _ledger_ok
    since = (datetime.now(timezone.utc) - timedelta(seconds=DAY_SECONDS)).isoformat()
    try:
        q = sb.table(TABLE).select("total_tokens, cost_usd").gte("created_at", since)
        # Unverified and signed-out callers share the NULL-user rows.
        q = q.eq("user_id", actor) if verified else q.is_("user_id", "null")
        rows = q.execute().data
        if not isinstance(rows, list):
            raise ValueError("missing usage rows")
        tokens = sum(int(r["total_tokens"]) for r in rows)
        costs = [_dollars(r.get("cost_usd")) for r in rows]
    except Exception as e:
        # A ledger read failure must not block generation; fall back to memory.
        _ledger_ok = False
        print(f"[budget] usage read failed: {type(e).__name__}: {e}")
        return None

    _ledger_ok = True
    return tokens, sum(cost for cost in costs if cost is not None), costs.count(None)


def _refresh(key: str, now: float) -> None:
    """Reload the ledger total when the cached one is cold or stale.

    Called without _lock held: the read is a round trip to the database, and
    record() takes the lock on the event loop, so holding it here would stall
    the whole server for as long as the database takes to answer.
    """
    with _lock:
        usage = _usage.setdefault(key, _Usage())
        if now - usage.loaded_at < CACHE_TTL_SECONDS:
            return
        verified = usage.verified
        # Calls whose row is in the ledger when the read starts are in the
        # total it returns.
        written = [entry for entry in usage.spend if entry[3]]
    loaded = _load_persisted(key, verified)
    if loaded is None:
        # Keep counting in memory rather than granting a fresh allowance.
        return
    with _lock:
        usage.persisted = _LedgerTotals(*loaded)
        usage.loaded_at = now
        # Those calls are now included in the ledger figure; keeping them
        # would double-count. Calls whose row is still being written stay.
        counted = {id(entry) for entry in written}
        usage.spend = deque(entry for entry in usage.spend if id(entry) not in counted)


# _persist's default: look the client up at the time of the call (see _write_later).
_CLIENT_NOW = object()


def _persist(
    actor: str,
    verified: bool,
    model_id: str,
    agent_id: Optional[str],
    prompt_tokens: int,
    completion_tokens: int,
    usd: Optional[float],
    sb=_CLIENT_NOW,
) -> None:
    # The client _write_later took in the caller's context (None: no database there); only a direct call looks it up.
    if sb is _CLIENT_NOW:
        sb = get_supabase()
    if sb is None:
        return
    global _ledger_ok
    try:
        sb.table(TABLE).insert({
            "user_id": actor if verified else None,
            "model_id": model_id,
            "agent_id": agent_id,
            "prompt_tokens": max(0, int(prompt_tokens)),
            "completion_tokens": max(0, int(completion_tokens)),
            "cost_usd": usd,
        }).execute()
        _ledger_ok = True
    except Exception as e:
        # A dropped write costs one call's worth of accounting, not the total.
        _ledger_ok = False
        print(f"[budget] usage write failed: {type(e).__name__}: {e}")


# The ledger's rows are written here, one at a time, after the call they count
# has returned to its caller.
_writer = ThreadPoolExecutor(max_workers=1, thread_name_prefix="llm-usage")


def _write_later(entry: List, *row) -> None:
    """Write one call's ledger row (_persist's arguments) in the background,
    then mark its in-memory entry as written.

    The database client is taken now, in the caller's context, and handed to
    the writer. Taken later on the writer thread, it escaped whatever the
    caller had in place (a test's stand-in), and a local test run with the
    real keys sent its rows to the live database (18 November 2026)."""
    sb = get_supabase()

    def write() -> None:
        try:
            _persist(*row, sb=sb)
        finally:
            with _lock:
                entry[3] = True

    try:
        _writer.submit(write)
    except RuntimeError:
        # The process is shutting down and the writer has stopped.
        write()


def cost_usd(model_id: str, prompt_tokens: int, completion_tokens: int) -> Optional[float]:
    """Cost of one call, or None when this model has no configured price."""
    names = _VERTEX_NAMES.get(model_id, (model_id,))
    price = next((PRICING[name] for name in names if name in PRICING), None)
    if price is None or not _valid_price(model_id, price):
        return None
    return _dollars((prompt_tokens * price["in"] + completion_tokens * price["out"]) / 1_000_000)


def check(actor: Optional[str], model_id: str, planned_tokens: int, verified: bool = False) -> None:
    """Raise LimitExceeded if this call should not proceed.

    `planned_tokens` is the caller's max output budget, so a request is
    rejected before it can push the account past the daily cap rather than
    after.

    It may read the ledger (once a minute per account), so async code runs it
    in a worker thread.
    """
    key = actor or ANONYMOUS
    now = time.time()

    with _lock:
        usage = _usage.setdefault(key, _Usage())
        usage.verified = usage.verified or verified
        usage.prune(now)
    _refresh(key, now)

    with _lock:
        if len(usage.requests) >= REQUESTS_PER_MINUTE:
            raise LimitExceeded(
                "requests_per_minute",
                "Too many requests in the last minute. Please wait a moment and try again.",
            )

        if usage.tokens_today() + planned_tokens > TOKENS_PER_DAY:
            raise LimitExceeded(
                "tokens_per_day",
                "You've reached today's usage limit for AI generation. "
                "It resets in 24 hours, or you can switch to a lower thinking effort.",
            )

        if SPEND_PER_DAY_USD is not None and usage.usd_today() >= SPEND_PER_DAY_USD:
            raise LimitExceeded(
                "spend_per_day",
                "You've reached today's AI budget. It resets in 24 hours.",
            )

        usage.requests.append(now)


def seconds_until_slot(actor: Optional[str]) -> float:
    """Seconds until this caller can start another call within the per-minute
    limit: 0 when a slot is free now. The daily limits are not counted here."""
    key = actor or ANONYMOUS
    now = time.time()
    with _lock:
        usage = _usage.setdefault(key, _Usage())
        usage.prune(now)
        over = len(usage.requests) - REQUESTS_PER_MINUTE
        if over < 0:
            return 0.0
        # The call that has to leave the window before one more fits.
        return max(0.0, usage.requests[over] + MINUTE_SECONDS - now)


def record(
    actor: Optional[str],
    model_id: str,
    prompt_tokens: int,
    completion_tokens: int,
    agent_id: Optional[str] = None,
    verified: bool = False,
) -> None:
    """Record real measured usage from a completed call.

    Counted in memory at once; its ledger row is written in the background,
    so the request that made the call doesn't wait for the database.
    """
    key = actor or ANONYMOUS
    now = time.time()
    prompt_tokens, completion_tokens = max(0, int(prompt_tokens)), max(0, int(completion_tokens))
    usd = cost_usd(model_id, prompt_tokens, completion_tokens)
    entry = [now, prompt_tokens + completion_tokens, usd, False]

    with _lock:
        usage = _usage.setdefault(key, _Usage())
        usage.verified = usage.verified or verified
        usage.prune(now)
        usage.spend.append(entry)
        is_verified = usage.verified

    _write_later(entry, key, is_verified, model_id, agent_id, prompt_tokens, completion_tokens, usd)


def snapshot(actor: Optional[str], verified: bool = False) -> Dict[str, object]:
    """What this account has used. Never present a known subtotal as a full estimate.

    It may read the ledger, so async code runs it in a worker thread.
    """
    key = actor or ANONYMOUS
    now = time.time()
    with _lock:
        usage = _usage.setdefault(key, _Usage())
        usage.verified = usage.verified or verified
        usage.prune(now)
    _refresh(key, now)
    with _lock:
        tokens = usage.tokens_today()
        unpriced = usage.unpriced_calls()
        complete = pricing_configured() and not unpriced and _ledger_ok is not False
        usd = _dollars(usage.usd_today()) if complete else None
        requests = len(usage.requests)

    return {
        "requests_last_minute": requests,
        "requests_per_minute_limit": REQUESTS_PER_MINUTE,
        "tokens_today": tokens,
        "tokens_per_day_limit": TOKENS_PER_DAY,
        "tokens_remaining": max(0, TOKENS_PER_DAY - tokens),
        "unpriced_calls": unpriced,
        # 6dp, matching the column: a real call can cost $0.00004, and rounding
        # that to 0.0 reports "free" for something that was not.
        "usd_today": round(usd, 6) if usd is not None else None,
        "usd_per_day_limit": SPEND_PER_DAY_USD,
        "cost_tracking": bool(PRICING),
        # False means counts reset when the process restarts, so the UI can say
        # so instead of implying a durable total.
        "durable": bool(_ledger_ok),
    }


def limits() -> Dict[str, object]:
    return {
        "requests_per_minute": REQUESTS_PER_MINUTE,
        "tokens_per_day": TOKENS_PER_DAY,
        "usd_per_day": SPEND_PER_DAY_USD,
        "cost_tracking": bool(PRICING),
        "priced_models": sorted(PRICING.keys()),
        "pricing_error": PRICING_ERROR,
    }
