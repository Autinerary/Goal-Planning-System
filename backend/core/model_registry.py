"""Catalogue of selectable LLMs and thinking-effort levels.

The product is a harness: the six agents are fixed, the model behind any one of
them is not. This module is the single place that knows which models exist,
which provider serves them, and which environment variable unlocks them.

Everything here is configuration, not agent output — the same category as path
category names and blurbs. No number in this file is presented to a user as a
measurement.

Adding a provider is one entry in PROVIDERS plus its models in MODELS; nothing
else in the codebase needs to change, because every provider below speaks the
OpenAI chat-completions wire protocol.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from dotenv import load_dotenv

# This module is imported before main.py calls load_dotenv(), so it loads its
# own env rather than depending on import order.
load_dotenv()


@dataclass(frozen=True)
class Provider:
    id: str
    label: str
    api_key_env: str
    # None means "the SDK default" (OpenAI itself).
    base_url: Optional[str] = None
    # OpenAI and Gemini enforce response_format={'type':'json_object'} the way our
    # JSON helper expects. Everything else relies on the prompt suffix.
    supports_json_mode: bool = False


PROVIDERS: Dict[str, Provider] = {
    "openai": Provider(
        id="openai",
        label="OpenAI",
        api_key_env="OPENAI_API_KEY",
        supports_json_mode=True,
    ),
    "anthropic": Provider(
        id="anthropic",
        label="Anthropic",
        api_key_env="ANTHROPIC_API_KEY",
        base_url="https://api.anthropic.com/v1",
    ),
    # Gemini, through our own Google Cloud project (25 December 2026), not the separate Gemini API: there, Google
    # doesn't train on what is sent, and it is processed in the United States only (docs/gemini.md). Where it is
    # called is google_base_url(). While its key is set, Google's models answer in place of OpenAI's
    # (is_model_available); take the key away and OpenAI's are back.
    "google": Provider(
        id="google",
        label="Google",
        api_key_env="GOOGLE_VERTEX_API_KEY",
        base_url=None,
        supports_json_mode=True,
    ),
    "groq": Provider(
        id="groq",
        label="Groq",
        api_key_env="GROQ_API_KEY",
        base_url="https://api.groq.com/openai/v1",
    ),
    "openrouter": Provider(
        id="openrouter",
        label="OpenRouter",
        api_key_env="OPENROUTER_API_KEY",
        base_url="https://openrouter.ai/api/v1",
    ),
    # Our own open-weight model on a server we run (vLLM's OpenAI-compatible API), so the prompts
    # that carry people's words don't go to a third party. Unlocked by PRIVATE_LLM_BASE_URL and
    # PRIVATE_LLM_API_KEY; which prompts go to it is core.llm's PRIVATE_MODE.
    "private": Provider(
        id="private",
        label="Autinerary's own model",
        api_key_env="PRIVATE_LLM_API_KEY",
        base_url=None,
        supports_json_mode=True,
    ),
    # A small open model on the person's own laptop, reached through their browser (core/device_llm.py): our
    # server can't reach their localhost, so prompts go down their open connection and answers come back. No key or
    # base URL here; it's usable only inside that connection, so it is never "available" to the server on its own.
    # Ollama can return JSON when asked (response_format), and the browser drops the request if a model can't.
    "device": Provider(
        id="device",
        label="Your device",
        api_key_env="",
        base_url=None,
        supports_json_mode=True,
    ),
    # The on-device LoRA fine-tune. Unlocked by a base URL rather than a key.
    "local": Provider(
        id="local",
        label="Local fine-tune",
        api_key_env="",
        base_url=None,
    ),
}


@dataclass(frozen=True)
class Model:
    id: str
    label: str
    provider: str
    # Wire name sent to the provider. Differs from `id` only where two
    # providers would otherwise collide on the same key.
    model_name: str
    description: str
    # Models that accept OpenAI's `reasoning_effort` parameter directly.
    native_reasoning: bool = False
    max_output_tokens: int = 4096
    # How much a Gemini model is asked to think at each of our effort levels. A level that isn't here isn't sent:
    # Flash-Lite then answers without thinking, in a few seconds.
    thinking: Dict[str, str] = field(default_factory=dict)


MODELS: Dict[str, Model] = {
    m.id: m
    for m in [
        Model(
            id="gpt-4o-mini",
            label="GPT-4o mini",
            provider="openai",
            model_name="gpt-4o-mini",
            description="Fast and inexpensive. The default for onboarding.",
        ),
        Model(
            id="gpt-4o",
            label="GPT-4o",
            provider="openai",
            model_name="gpt-4o",
            description="Stronger general reasoning at higher cost.",
        ),
        Model(
            id="o4-mini",
            label="o4-mini",
            provider="openai",
            model_name="o4-mini",
            description="Reasoning model; honours thinking effort natively.",
            native_reasoning=True,
        ),
        Model(
            id="claude-sonnet",
            label="Claude Sonnet",
            provider="anthropic",
            model_name="claude-sonnet-4-20250514",
            description="Strong long-form planning and careful instructions.",
        ),
        Model(
            id="claude-opus",
            label="Claude Opus",
            provider="anthropic",
            model_name="claude-opus-4-20250514",
            description="Highest-capability Anthropic model.",
        ),
        Model(
            id="gemini-flash-lite",
            label="Gemini 3.5 Flash-Lite",
            provider="google",
            model_name="google/gemini-3.5-flash-lite",
            description="Fast and inexpensive. The default for everything.",
            thinking={"high": "medium"},
        ),
        Model(
            id="gemini-flash",
            label="Gemini 3.8 Flash",
            provider="google",
            model_name="google/gemini-3.8-flash",
            description="Stronger reasoning, slower, at higher cost.",
            # It can't be asked not to think ("minimal" is refused), and left to itself it thinks at length.
            thinking={"low": "low", "medium": "low", "high": "medium"},
        ),
        Model(
            id="llama-groq",
            label="Llama 3.3 70B",
            provider="groq",
            model_name="llama-3.3-70b-versatile",
            description="Open-weight model served at low latency.",
        ),
        Model(
            id="private",
            label="Autinerary's own model",
            provider="private",
            # Resolved per call: PRIVATE_LLM_MODEL, the name the server gives it.
            model_name="",
            description="An open-weight model on a server we run, so people's words stay with us.",
        ),
        Model(
            id="device",
            label="Small open model on your device",
            provider="device",
            # The browser uses the model name the person set in Settings; this one is only a label.
            model_name="device",
            description="Runs on your own laptop with Ollama, reached through your browser.",
        ),
        Model(
            id="local-fused",
            label="Local fine-tune",
            provider="local",
            # Resolved per call: the env may not be loaded at import time.
            model_name="",
            description="Your LoRA fine-tune. Runs on your machine at no cost.",
        ),
    ]
}


# ---------- thinking effort ----------

@dataclass(frozen=True)
class Effort:
    id: str
    label: str
    description: str
    # Multiplies the caller's max_tokens budget.
    token_multiplier: float
    # Added to the caller's temperature, then clamped to [0, 1].
    temperature_delta: float


EFFORTS: Dict[str, Effort] = {
    e.id: e
    for e in [
        Effort(
            id="low",
            label="Low",
            description="Shortest, cheapest answers. Good for quick drafts.",
            token_multiplier=0.6,
            temperature_delta=-0.1,
        ),
        Effort(
            id="medium",
            label="Medium",
            description="Balanced depth and cost. The default.",
            token_multiplier=1.0,
            temperature_delta=0.0,
        ),
        Effort(
            id="high",
            label="High",
            description="Longer, more thorough reasoning. Slower and costlier.",
            token_multiplier=1.8,
            temperature_delta=0.05,
        ),
    ]
}

DEFAULT_EFFORT = "medium"


# The six agents a user can point at different models.
AGENT_IDS: List[str] = [
    "path_planning",
    "pattern_recognition",
    "tool_recommendation",
    "reflection_analysis",
    "adaptation",
    "calendar_optimization",
]

AGENT_LABELS: Dict[str, str] = {
    "path_planning": "Path Planning",
    "pattern_recognition": "Pattern Recognition",
    "tool_recommendation": "Tool Recommendation",
    "reflection_analysis": "Reflection Analysis",
    "adaptation": "Adaptation",
    "calendar_optimization": "Calendar Optimization",
}


# Where Google Cloud answers: its "us" address keeps the processing in the United States; "global" may use any country.
_GOOGLE_HOSTS = {"global": "aiplatform.googleapis.com", "us": "aiplatform.us.rep.googleapis.com",
                 "eu": "aiplatform.eu.rep.googleapis.com"}


def _google_place(location: str) -> str:
    project = os.getenv("GOOGLE_VERTEX_PROJECT", "").strip() or "autinerary-ai"
    host = _GOOGLE_HOSTS.get(location, f"{location}-aiplatform.googleapis.com")
    return f"https://{host}/v1/projects/{project}/locations/{location}"


def google_base_url() -> str:
    """Our Google Cloud project's address for Gemini, in the OpenAI format. Only the key has to be set; the project
    and the place have defaults. GOOGLE_VERTEX_BASE_URL replaces the whole address (the tests' stand-in server)."""
    return (os.getenv("GOOGLE_VERTEX_BASE_URL", "").strip().rstrip("/")
            or _google_place(os.getenv("GOOGLE_VERTEX_LOCATION", "").strip().lower() or "us") + "/endpoints/openapi")


# Google's model for the numbers a profile summary becomes (Pattern Recognition). It isn't on the "us" address, so a
# region in the United States answers.
GOOGLE_EMBEDDING_MODEL = "gemini-embedding-001"


def google_embedding_url() -> str:
    region = os.getenv("GOOGLE_VERTEX_EMBEDDING_REGION", "").strip().lower() or "us-central1"
    return f"{_google_place(region)}/publishers/google/models/{GOOGLE_EMBEDDING_MODEL}:predict"


def uses_google() -> bool:
    """Whether Google's models answer for the app (its key is set), in place of OpenAI's."""
    return bool(os.getenv(PROVIDERS["google"].api_key_env, "").strip())


def provider_credentials(provider_id: str) -> tuple[Optional[str], Optional[str]]:
    """Return (api_key, base_url) for a provider, or (None, None) if unset."""
    provider = PROVIDERS.get(provider_id)
    if provider is None:
        return (None, None)

    if provider.id == "private":
        base = os.getenv("PRIVATE_LLM_BASE_URL", "").rstrip("/")
        key = os.getenv("PRIVATE_LLM_API_KEY", "")
        return (key, base) if base and key else (None, None)

    if provider.id == "local":
        base = os.getenv("LOCAL_LLM_BASE_URL", "").rstrip("/")
        if not base:
            return (None, None)
        # The local server needs no auth, but the OpenAI SDK rejects an empty key.
        return ("local-no-auth", base)

    if provider.id == "google":
        key = os.getenv(provider.api_key_env, "").strip()
        return (key, google_base_url()) if key else (None, None)

    if provider.id == "openai" and uses_google():
        # One of the two at a time, so words go to the company the Privacy Policy names. Someone who had chosen an
        # OpenAI model gets the default instead. OPENAI_API_KEY can stay set: a few checks still use it on their own
        # (docs/gemini.md).
        return (None, None)

    key = os.getenv(provider.api_key_env, "")
    if not key:
        return (None, None)
    return (key, provider.base_url)


def wire_name(model: "Model") -> str:
    """The model name sent to the provider, resolved at call time."""
    if model.provider == "local":
        return os.getenv("LOCAL_LLM_MODEL", "").strip() or "fused"
    if model.provider == "private":
        return os.getenv("PRIVATE_LLM_MODEL", "").strip() or "gpt-oss-20b"
    return model.model_name


def is_model_available(model_id: str) -> bool:
    model = MODELS.get(model_id)
    if model is None:
        return False
    key, _base = provider_credentials(model.provider)
    return key is not None


def available_model_ids() -> List[str]:
    return [mid for mid in MODELS if is_model_available(mid)]


def resolve_effort(effort_id: Optional[str]) -> Effort:
    return EFFORTS.get((effort_id or "").lower(), EFFORTS[DEFAULT_EFFORT])


def default_model_id() -> Optional[str]:
    """The model used when a request expresses no preference.

    Order matters: the local fine-tune wins when it is running because it is
    free, which preserves the routing precedence this system already had.
    """
    if is_model_available("local-fused"):
        return "local-fused"

    # Honour an explicitly configured OpenAI model name when it is one we list.
    configured = os.getenv("OPENAI_MODEL", "").strip()
    if configured and configured in MODELS and is_model_available(configured):
        return configured

    for candidate in ("gemini-flash-lite", "gpt-4o-mini", "gpt-4o", "claude-sonnet"):
        if is_model_available(candidate):
            return candidate

    available = available_model_ids()
    return available[0] if available else None


def catalogue() -> Dict[str, object]:
    """Everything the UI needs to render a picker, with availability."""
    return {
        "models": [
            {
                "id": m.id,
                "label": m.label,
                "provider": m.provider,
                "provider_label": PROVIDERS[m.provider].label,
                "description": m.description,
                "native_reasoning": m.native_reasoning,
                "available": is_model_available(m.id),
            }
            for m in MODELS.values()
            # Our own model is listed only once its server is set up, so the picker doesn't show it greyed out first.
            # A model on the person's device isn't a server choice: Settings, "Use my own model", turns it on.
            if (m.provider != "private" or is_model_available(m.id)) and m.provider != "device"
        ],
        "efforts": [
            {"id": e.id, "label": e.label, "description": e.description}
            for e in EFFORTS.values()
        ],
        "agents": [
            {"id": a, "label": AGENT_LABELS[a]} for a in AGENT_IDS
        ],
        "default_model": default_model_id(),
        "default_effort": DEFAULT_EFFORT,
    }
