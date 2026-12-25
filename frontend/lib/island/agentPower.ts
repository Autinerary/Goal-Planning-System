/**
 * The model behind each of the island's robots, and its power level: only what is true.
 *
 * - Which model: the person's choice in Settings > Models (lib/modelPrefs.ts: one for everything, or one per agent),
 *   the server's list and default (GET /api/models), and their own model (lib/localModel.ts, "Use my own model").
 *   The server decides in the same order (backend/core/llm.py, resolve): their own device first, then our own model
 *   when PRIVATE_MODE is on, then the choice, and the default for a choice it can't serve.
 * - Power: the thinking effort (Low, Medium, High) that Settings > Models sets for each agent. It is a real setting
 *   (backend/core/model_registry.py, EFFORTS: how long and how carefully the model writes), so it is the one number
 *   shown as a power level. Where there is no writing model there is no power level: Pattern Recognition only turns
 *   people into numbers (an embedding model). Reflection Analysis writes with a model like the other four: it reads
 *   journal entries for feelings and themes (backend/core/agents/reflection_analysis_agent.py, _analyze_sentiment).
 * - No-AI mode: no model for anyone.
 *
 * Pure: no storage, no fetch. Tested in agentPower.test.mjs.
 */
import type { AgentKey } from '../agentInsights'

export type Effort = 'low' | 'medium' | 'high'
export type ModelKind = 'cloud' | 'ours' | 'device' | 'embedding' | 'off'

export interface PowerPrefs {
  model?: string
  effort: Effort
  agents: Record<string, { model?: string; effort?: Effort } | undefined>
}

export interface PowerCatalogue {
  models: { id: string; label: string; provider_label: string; description: string; available: boolean }[]
  efforts: { id: Effort; label: string; description: string }[]
  default_model: string | null
  default_effort?: Effort
  /** PRIVATE_MODE on the server: 'prefer' or 'require' send every prompt to our own model. Older servers omit it. */
  private_mode?: string
}

export interface AgentPower {
  /** The model's name: "Gemini 3.5 Flash-Lite", "llama3.2:3b", "gemini-embedding-001". */
  model: string
  /** Who makes or runs it: "Google", "Your device". */
  maker: string | null
  kind: ModelKind
  /** One sentence about what the model does for this agent. */
  about: string
  /** 1 to 3 from the thinking effort; 0 where there is none to set. */
  power: 0 | 1 | 2 | 3
  /** "Medium", or why there's no level. */
  powerWord: string
  powerAbout: string
  /** Its model and power can be changed (Settings > Models; the power on the agent's card). */
  tunable: boolean
  /** For a bubble. */
  short: string
}

/** The server's list as of December 2026 (backend/core/model_registry.py), for when it can't be reached. */
export const KNOWN_MODELS: Record<string, { label: string; maker: string; about: string }> = {
  'gemini-flash-lite': { label: 'Gemini 3.5 Flash-Lite', maker: 'Google', about: 'Fast and inexpensive. The default for everything.' },
  'gemini-flash': { label: 'Gemini 3.8 Flash', maker: 'Google', about: 'Stronger reasoning, slower, at higher cost.' },
  'gpt-4o-mini': { label: 'GPT-4o mini', maker: 'OpenAI', about: 'Fast and inexpensive. The default for onboarding.' },
  'gpt-4o': { label: 'GPT-4o', maker: 'OpenAI', about: 'Stronger general reasoning at higher cost.' },
  'o4-mini': { label: 'o4-mini', maker: 'OpenAI', about: 'Reasoning model; honours thinking effort natively.' },
  'claude-sonnet': { label: 'Claude Sonnet', maker: 'Anthropic', about: 'Strong long-form planning and careful instructions.' },
  'claude-opus': { label: 'Claude Opus', maker: 'Anthropic', about: 'Highest-capability Anthropic model.' },
  'llama-groq': { label: 'Llama 3.3 70B', maker: 'Groq', about: 'Open-weight model served at low latency.' },
  private: { label: 'Autinerary’s own model', maker: 'Autinerary', about: 'An open-weight model on a server we run, so people’s words stay with us.' },
  'local-fused': { label: 'Local fine-tune', maker: 'Local fine-tune', about: 'A fine-tune running on our machine.' },
}

export const KNOWN_EFFORTS: Record<Effort, { label: string; about: string }> = {
  low: { label: 'Low', about: 'Shortest, cheapest answers. Good for quick drafts.' },
  medium: { label: 'Medium', about: 'Balanced depth and cost. The default.' },
  high: { label: 'High', about: 'Longer, more thorough reasoning. Slower and costlier.' },
}

const LEVEL: Record<Effort, 1 | 2 | 3> = { low: 1, medium: 2, high: 3 }
const isEffort = (e: unknown): e is Effort => e === 'low' || e === 'medium' || e === 'high'

/** The agents that write with a model: every one that calls backend/core/llm.py with its own name (agent="..."). */
export const WRITES: Record<AgentKey, boolean> = {
  path_planning: true,
  tool_recommendation: true,
  calendar_optimization: true,
  adaptation: true,
  reflection_analysis: true,
  pattern_recognition: false,
}

const NO_LEVEL = 'No power level'

function shortName(label: string): string {
  return label === 'Autinerary’s own model' ? 'Our own model' : label
}

export interface PowerContext {
  prefs: PowerPrefs
  catalogue: PowerCatalogue | null
  /** Settings, "Use my own model" (lib/localModel.ts, loadOwnModel). */
  own: { enabled: boolean; model: string } | null
  noAi: boolean
}

export function agentPower(agent: AgentKey, { prefs, catalogue, own, noAi }: PowerContext): AgentPower {
  if (noAi) {
    return {
      model: 'No AI', maker: null, kind: 'off', short: 'No AI', tunable: false,
      about: 'No-AI mode is on, so nothing you type goes to a model. It works by its rules.',
      power: 0, powerWord: 'Off', powerAbout: 'No model runs while No-AI mode is on.',
    }
  }
  if (agent === 'pattern_recognition') {
    // backend/core/agents/pattern_recognition_agent.py: no embedding while a plan is made on the person's device.
    if (own?.enabled) {
      return {
        model: 'None while your own model is on', maker: null, kind: 'off', short: 'Paused', tunable: false,
        about: 'Your own model is on, so nothing about you goes to an embedding model, and it doesn’t look for people like you.',
        power: 0, powerWord: NO_LEVEL, powerAbout: 'It writes nothing, so there is no thinking effort to set.',
      }
    }
    // The server uses Google's embedding model whenever Google's models are on, and OpenAI's otherwise.
    const google = !catalogue || catalogue.models.some((m) => m.available && m.id.startsWith('gemini'))
    return {
      model: google ? 'gemini-embedding-001' : 'text-embedding-ada-002', maker: google ? 'Google' : 'OpenAI',
      kind: 'embedding', short: google ? 'Gemini embeddings' : 'ada-002 embeddings', tunable: false,
      about: 'Turns your goals and norms (as categories, never your words) into numbers, and finds people whose numbers are close. It writes nothing.',
      power: 0, powerWord: NO_LEVEL, powerAbout: 'It writes nothing, so there is no thinking effort to set.',
    }
  }

  const choice = prefs.agents?.[agent] ?? {}
  const effort: Effort = isEffort(choice.effort) ? choice.effort : isEffort(prefs.effort) ? prefs.effort : catalogue?.default_effort ?? 'medium'
  const effortWords = catalogue?.efforts.find((e) => e.id === effort)
  const power = {
    power: LEVEL[effort],
    powerWord: effortWords?.label ?? KNOWN_EFFORTS[effort].label,
    powerAbout: effortWords?.description ?? KNOWN_EFFORTS[effort].about,
  }
  const wanted = choice.model || prefs.model || null

  // Their own device first, as on the server.
  if (own?.enabled || wanted === 'device') {
    const name = own?.enabled ? own.model : 'Small open model on your device'
    return {
      model: name, maker: 'Your device', kind: 'device', short: name, tunable: false,
      about: 'Your own model, on your device: what it writes doesn’t go to an AI company.',
      power: 0, powerWord: 'Set on your device', powerAbout: 'Thinking effort is for the models on our servers; your own model runs the way you set it up.',
    }
  }

  const listed = (id: string | null | undefined) => (id ? catalogue?.models.find((m) => m.id === id) : undefined)
  const ours = listed('private')
  const mode = (catalogue?.private_mode || 'off').toLowerCase()
  let id: string | null
  if ((mode === 'prefer' || mode === 'require') && ours?.available) id = 'private'
  else if (mode === 'require') {
    return {
      model: 'No model now', maker: null, kind: 'off', short: 'No model', tunable: false,
      about: 'Our server keeps every prompt on our own model, and it isn’t running, so this agent uses its rules.',
      power: 0, powerWord: NO_LEVEL, powerAbout: 'No model is running for it.',
    }
  } else if (!catalogue) id = wanted
  else {
    const pick = listed(wanted)
    id = pick?.available ? pick.id : catalogue.default_model
  }

  const fromList = listed(id)
  const known = id ? KNOWN_MODELS[id] : undefined
  if (!id || (!fromList && !known)) {
    return {
      model: 'Our default model', maker: null, kind: 'cloud', short: 'Default model', tunable: true,
      about: 'The model our server uses when none is chosen.', ...power,
    }
  }
  const label = fromList?.label ?? known!.label
  return {
    model: label,
    maker: fromList?.provider_label ?? known!.maker,
    kind: id === 'private' ? 'ours' : 'cloud',
    short: shortName(label),
    about: fromList?.description ?? known!.about,
    tunable: true,
    ...power,
  }
}

/** The six, in the island's order (lib/island/agents.ts, ISLAND_AGENTS). */
export function agentPowers(keys: AgentKey[], ctx: PowerContext): AgentPower[] {
  return keys.map((k) => agentPower(k, ctx))
}

/** Settings with one agent's power changed (saved by the page with lib/modelPrefs.ts, saveModelPrefs). */
export function withEffort<P extends PowerPrefs>(prefs: P, agent: AgentKey, effort: Effort): P {
  return { ...prefs, agents: { ...prefs.agents, [agent]: { ...(prefs.agents?.[agent] ?? {}), effort } } }
}
