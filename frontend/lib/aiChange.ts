/**
 * When the company behind our AI changed from OpenAI to Google (docs/gemini.md). Everyone whose account is older is
 * told once in each app (components' AiChangeNotice); their OK is kept in the browser. If it changes again, a new
 * date here tells people again: change the notice's words with it. The same file in both apps
 * (scripts/qa/check-sponsored.mjs). No imports.
 */
export const AI_CHANGED = '2026-12-26T00:00:00Z'
export const AI_CHANGED_KEY = 'autinerary_ai_company_ok'
