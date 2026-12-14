"""
Goal Planning System - FastAPI Backend
Multi-Agent Orchestration System with AutoGen
"""

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import asyncio
import os
import re
from dotenv import load_dotenv

# races / milestones / tasks / calendar / tools were stub routers: every
# handler returned a hardcoded literal ("Race 1", "Graduate University",
# "Task 1") under a `# In production: Query database` comment, and nothing
# in either frontend ever called them. Unregistered rather than left serving
# fabricated data on a public API — the real equivalents live under
# /api/onboarding/* and read from user_paths.
from api.routes import onboarding, paths, reflections, messaging, calls, memes, memory, assistant, models, milestone_ratings, pattern, similar_group, schedule_feedback, adaptations, device, training, adapters, shared_agents, stream
from database.connection import init_db

load_dotenv()

# Match on the PROJECT prefix, not the production hostname. A Vercel preview is <project>-<hash>-<team>.vercel.app, so
# the deployment for "goal-planning-app" is served from goal-planning-<hash>-<team>: the literal "app" never appears,
# and a pattern built around the production hostname rejects every preview it was meant to allow. Then the app's own
# address (docs/campaign/README.md), and local dev on any port. The device sockets check the same (api/routes/device.py).
CORS_ORIGIN_REGEX = (
    r"https://(goal-planning|servicehub)[a-z0-9\-]*\.vercel\.app"
    r"|https://app\.autinerary\.ca"
    r"|http://(localhost|127\.0\.0\.1):\d+"
)


def cors_origin_allowed(origin: str) -> bool:
    """The same rule as the CORS middleware: on the list, or matching the pattern."""
    return origin in _cors_origins() or re.fullmatch(CORS_ORIGIN_REGEX, origin) is not None


def _cors_origins() -> list:
    """Browser origins allowed to call this API.

    Local dev origins are always included, and CORS_ORIGINS is merged on top
    rather than replacing them. Previously CORS_ORIGINS overrode the defaults
    entirely, so setting it to the production domain silently locked out
    localhost — the request reaches the server, the browser discards the
    response, and the app reports "cannot connect to server" about a backend
    that is healthy.
    """
    defaults = [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
    ]
    configured = [
        o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
    ]
    # dict.fromkeys keeps order and drops duplicates.
    return list(dict.fromkeys(defaults + configured))


def _deployed_commit():
    """Short SHA of the commit this server was built from, or None.

    Render sets RENDER_GIT_COMMIT on Git-backed services. Without it, the only
    way to tell whether a push had deployed was a trip to the dashboard. None
    (not a guess) when the variable is absent: local runs, or a deploy that did
    not come from Git.
    """
    sha = os.getenv("RENDER_GIT_COMMIT", "").strip()
    return sha[:7] or None


# Choose orchestrator based on environment
USE_AUTOGEN = os.getenv("USE_AUTOGEN", "false").lower() == "true"


class _LazyOrchestrator:
    """The server's own orchestrator (the reindex sweep and /health use it),
    made the first time something needs it.

    Making it imports LangGraph and all six agents: about 1.5 s of CPU on a
    laptop, far longer on Render's small instance. The server used to do that,
    and set the agents up, before it could answer anything, /health included,
    every time it woke from sleep (bug audit, 17 November 2026, item 36).
    Requests make their own (api/routes/onboarding.py, reflections.py).
    """

    def __init__(self):
        self._real = None

    def _get(self):
        if self._real is None:
            if USE_AUTOGEN:
                from core.autogen_orchestrator import AutoGenOrchestrator
                self._real = AutoGenOrchestrator()
            else:
                from core.orchestrator import Orchestrator
                self._real = Orchestrator()
        return self._real

    async def initialize(self):
        await self._get().initialize()

    async def cleanup(self):
        if self._real is not None:
            await self._real.cleanup()

    async def health_check(self):
        if self._real is None:
            # Not made yet, so not loaded: nothing has needed it since the server started.
            return {"initialized": False, "orchestrator": "autogen" if USE_AUTOGEN else "langgraph",
                    "loaded": False, "agents": {}}
        return await self._real.health_check()

    def __getattr__(self, name):
        # Anything else (index_user, generate_path, ...) is the real one's.
        return getattr(self._get(), name)


orchestrator = _LazyOrchestrator()
print("🤖 Using AutoGen Multi-Agent Orchestrator" if USE_AUTOGEN else "Using LangGraph Multi-Agent Orchestrator")

# Rebuild profile vectors whose person's conditions changed since they were
# written (STEP 56, core/pattern_reindex.py): every REINDEX_EVERY_SECONDS while
# the server is awake, the first REINDEX_FIRST_SECONDS after it starts. That
# used to be 30 s: the server wakes for someone who is waiting on it, and the
# sweep loaded every agent and read the database while they waited (item 36).
REINDEX_EVERY_SECONDS = 600
REINDEX_FIRST_SECONDS = 600


async def _reindex_loop():
    from core.pattern_reindex import reindex_pending
    from database.supabase_client import get_supabase

    await asyncio.sleep(REINDEX_FIRST_SECONDS)
    while True:
        sb = get_supabase()
        if sb is not None:
            try:
                # Made (and LangGraph loaded, the first time) in a worker thread, not on the event loop.
                await asyncio.to_thread(orchestrator._get)
                result = await reindex_pending(sb, orchestrator)
                if result.get("pending"):
                    print(f"[pattern_reindex] {result}")
            except Exception as e:
                print(f"[pattern_reindex] sweep skipped: {str(e)[:120]}")
        await asyncio.sleep(REINDEX_EVERY_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup. The orchestrator is set up when it's first used (_LazyOrchestrator).
    await init_db()
    reindex_task = asyncio.create_task(_reindex_loop())
    yield
    # Shutdown
    reindex_task.cancel()
    await orchestrator.cleanup()

app = FastAPI(
    title="Goal Planning System API",
    description="Agentic AI system for personalized life planning with AutoGen support",
    version="1.0.0",
    lifespan=lifespan
)

# No-AI mode (core/no_ai.py): whose request this is, and whether they have it on, before any route runs. Added
# before CORS, so CORS stays outermost and its headers are on every answer.
from core.no_ai import NoAiMiddleware
app.add_middleware(NoAiMiddleware)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    # Vercel gives every preview deployment its own hostname, so an explicit
    # allow-list can never cover them. Scope the pattern to OUR two projects
    # rather than all of *.vercel.app, which would let any Vercel app call
    # this API with credentials attached.
    # Two patterns an explicit list can never cover:
    #   * Vercel gives every preview deployment its own hostname.
    #   * Next.js walks to the next free port (3002, 3003 …) when 3000 is busy,
    #     so pinning two dev ports still locks out a developer at random.
    # Scoped to our own project names — a bare *.vercel.app would let any
    # Vercel app call this API with credentials attached.
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
# /api/auth/login and /register were stubs that took any email and password
# and answered "mock_token"; sign-in is Supabase's, from the apps. Removed
# 11 October 2026.
app.include_router(onboarding.router, prefix="/api/onboarding", tags=["onboarding"])
app.include_router(paths.router, prefix="/api/paths", tags=["paths"])
app.include_router(reflections.router, prefix="/api/reflections", tags=["reflections"])
app.include_router(messaging.router, tags=["messaging"])
app.include_router(calls.router, tags=["calls"])
app.include_router(memes.router, prefix="/api/memes", tags=["memes"])
app.include_router(memory.router, prefix="/api/memory", tags=["memory"])
app.include_router(assistant.router, prefix="/api/assistant", tags=["assistant"])
app.include_router(milestone_ratings.router, prefix="/api/milestone-ratings", tags=["milestone-ratings"])
app.include_router(schedule_feedback.router, prefix="/api/schedule-feedback", tags=["schedule-feedback"])
app.include_router(adaptations.router, prefix="/api/adaptations", tags=["adaptations"])
app.include_router(pattern.router, prefix="/api/pattern", tags=["pattern"])
app.include_router(models.router, prefix="/api/models", tags=["models"])
app.include_router(device.router, prefix="/api/device", tags=["device"])
app.include_router(training.router, prefix="/api/training", tags=["training"])
app.include_router(adapters.router, prefix="/api/adapters", tags=["adapters"])
app.include_router(shared_agents.router, prefix="/api/shared-agents", tags=["shared-agents"])
app.include_router(stream.router, prefix="/api/stream", tags=["stream"])
app.include_router(similar_group.router, prefix="/api/pattern", tags=["pattern"])

@app.get("/")
async def root():
    return {
        "message": "Goal Planning System API",
        "version": "1.0.0",
        "status": "operational",
        "orchestrator": "AutoGen" if USE_AUTOGEN else "LangGraph"
    }

@app.get("/health")
async def health_check():
    """Health + CAPABILITY.

    `status: healthy` used to mean only "the agents constructed", which is true
    whether or not a model is reachable. Without an LLM every agent silently
    falls back to templates, so the check now reports what the agents can
    actually do — otherwise there is no way to tell from outside the server
    whether the product is generating plans or serving canned ones.
    """
    from core import llm
    from core import model_registry
    from database.supabase_client import get_supabase

    llm_on = llm.is_enabled()
    catalogue = get_supabase() is not None

    if llm_on and catalogue:
        capability, note = "full", "Generating plans and ranking real resources."
    elif llm_on:
        capability, note = "degraded", "LLM live, but no resource catalogue — tool recommendations will be empty."
    elif catalogue:
        capability, note = "degraded", "No LLM: milestones fall back to templates and tools rank on ratings only."
    else:
        capability, note = "templates_only", "No LLM and no catalogue — output is template text, not generated."

    return {
        "status": "healthy",
        "commit": _deployed_commit(),
        "capability": capability,
        "note": note,
        "llm_enabled": llm_on,
        "active_model": llm.active_model_id(),
        "available_models": model_registry.available_model_ids(),
        "resource_catalogue": catalogue,
        "orchestrator_type": "AutoGen" if USE_AUTOGEN else "LangGraph",
        "orchestrator": await orchestrator.health_check()
    }

@app.get("/config")
async def get_config():
    """Get current configuration"""
    return {
        "use_autogen": USE_AUTOGEN,
        "simulation_mode": os.getenv("APP_MODE", "simulation") == "simulation",
        "agents": [
            "Path Planning Agent",
            "Pattern Recognition Agent", 
            "Tool Recommendation Agent",
            "Reflection Analysis Agent",
            "Adaptation Agent",
            "Calendar Optimization Agent"
        ]
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
