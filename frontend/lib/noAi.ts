/**
 * No-AI mode: nothing a person types or has saved is sent to an AI model.
 *
 * The team, December 2026: "No AI mode / AI-less mode", "a toggle that no
 * information is going through the AI". One switch in Settings, kept with the
 * account (profiles.preferences.noAi), so it holds on every device and in
 * ResourceHub too. The servers enforce it, whatever a page does:
 *
 *   - the backend (backend/core/no_ai.py): no model answers, cloud or the
 *     person's own device; nothing is embedded; the safety check uses word
 *     rules only; training exports leave their rows out;
 *   - this app's server routes that call a model (lib/noAiServer.ts);
 *   - ResourceHub (servicehub-mvp/lib/noAi.ts).
 *
 * In the browser it also turns off what never passes a server of ours: the
 * person's own model (lib/localModel.ts) and voice control, which sends
 * speech to the browser maker's service.
 *
 * Everything still works, without AI: a plan from our templates, a journal
 * entry saved without a reading, search by your own words. NO_AI_CHANGES says
 * it in the words Settings and Help show.
 *
 * Plain data and functions, no imports. Tested in lib/noAi.test.mjs.
 */

/** The key in the saved preferences. The backend and ResourceHub read the same one. */
export const NO_AI_KEY = 'noAi'

/** Whether saved preferences have No-AI mode on. Only a real `true` counts. */
export const noAiOn = (prefs: unknown): boolean =>
  !!prefs && typeof prefs === 'object' && (prefs as Record<string, unknown>)[NO_AI_KEY] === true

/** Said wherever something is refused because of it (the backend says the same: core/no_ai.py, REFUSED). */
export const NO_AI_REFUSED = 'No-AI mode is on, so this isn’t available. You can turn it off in Settings.'

/** One line, for a place where an AI feature would be. */
export const NO_AI_NOTE = 'No-AI mode is on: nothing you type is sent to an AI model.'

/** What No-AI mode changes, for Settings and Help. */
export const NO_AI_CHANGES: { title: string; text: string }[] = [
  { title: 'Your plan', text: 'Made from our templates for each life area, not written by AI. Adding a goal works the same way.' },
  { title: 'Your journal', text: 'Saved without an AI reading. The patterns it shows come from counting, not from a model.' },
  { title: 'The assistant and My agents', text: 'Off, and so are goal ideas, photo import and reading a pasted list.' },
  { title: 'Your own model', text: 'Off too: nothing goes to a model on your device either, and nothing of yours is used to tune one.' },
  { title: 'Search in ResourceHub', text: 'Matches the words you type. It isn’t read by AI.' },
  { title: 'The safety check', text: 'Uses word rules only. Crisis lines still show when your words call for them.' },
  { title: 'People like you', text: 'You are taken out of the matching that suggests what worked for similar people.' },
  { title: 'Voice control', text: 'Off, because the browser sends speech to its maker’s service. Listen to this page uses only voices on your device.' },
]

/**
 * A voice that runs on this device, for reading aloud in No-AI mode (lib/speech.ts): the browser's "online" and
 * "natural" voices send the text to their maker's service to be spoken. The chosen voice if it is one of this
 * device's and speaks the language, else one that does, else any; null when the device has none.
 */
export function localVoice<V extends { name: string; lang: string; localService: boolean }>(voices: V[], language: string, chosenName?: string | null): V | null {
  const local = voices.filter((v) => v.localService)
  const speaking = local.filter((v) => speaks(v, language))
  return speaking.find((v) => v.name === chosenName) || speaking[0] || local[0] || null
}

/** Is this a voice for the language? One chosen while reading in English can't read Spanish aloud. */
export function speaks(voice: { lang: string }, language: string): boolean {
  return voice.lang.toLowerCase().startsWith((language || 'en').split('-')[0].toLowerCase())
}
