/**
 * No-AI mode in ResourceHub: nothing a person types or has saved is sent to
 * an AI model. One switch for both apps, in the app's Settings, kept with the
 * account (profiles.preferences.noAi; frontend/lib/noAi.ts; the backend's is
 * backend/core/no_ai.py).
 *
 * The rule, with no imports, so it can be tested (lib/noAi.test.mjs).
 * lib/noAiServer.ts reads the switch; the places that reach a model ask it:
 *
 *   - lib/llm.ts: the AI search bar, recommendation and summary explanations,
 *     the content check. Each already has rules for when no model answers;
 *   - lib/embeddings/generator.ts: the model that runs on our own server to
 *     compare meanings. Nothing leaves the server, but it is a model: a No-AI
 *     person's search is matched by its words, and no vector of them is kept;
 *   - lib/community/moderation.ts: the outside moderation service. The word
 *     rules (moderateText) still run, and so do reports and moderators.
 */

/** The key in the saved preferences. */
export const NO_AI_KEY = 'noAi'

/** Whether saved preferences have No-AI mode on. Only a real `true` counts. */
export const noAiOn = (preferences: unknown): boolean =>
  !!preferences && typeof preferences === 'object' && (preferences as Record<string, unknown>)[NO_AI_KEY] === true

/** Thrown where a model would have been used, so the caller's own "couldn't" path runs. */
export class NoAiError extends Error {
  noAi = true
  constructor() {
    super('No-AI mode is on for this account.')
    this.name = 'NoAiError'
  }
}
