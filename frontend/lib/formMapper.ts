// Server only: the AI's reading of a local service's contact form, for fields
// its own words don't settle (lib/signupKit.ts runContactForm, needs_mapping).
// It sees the form's words only (each field's label, type and whether it is
// required), never the person's name, email or message, and answers with a
// role for each field, or "skip". Anything it can't place stays a question
// for the person: nothing is ever guessed into a form.

import { askCloudForJson, cloudAiReady } from '@/lib/cloudAi'
import type { FieldRole, FormField } from '@/lib/signupKit'

const ROLES: FieldRole[] = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'message', 'subject', 'consent', 'skip']

const SYSTEM = `You read the fields of a local service's contact or booking form and say what each one asks for.
Roles: firstName, lastName, fullName, email, phone, message (a free-text box for the person's request), subject, consent (a box to agree to being contacted or to a privacy policy; never a newsletter or marketing box), skip.
Use "skip" for anything else, for example a date of birth, an address, an insurance or health card number, a referral source, a preferred date, or a question about the person's situation: those are the person's to answer, never filled in for them.
Answer only with JSON: {"mapping": {"<key>": "<role>", ...}}, one entry per field you were given.`

/** The fields' roles, or null when the AI isn't set up or didn't answer usefully. */
export async function mapFields(fields: FormField[]): Promise<Record<string, FieldRole> | null> {
  if (!cloudAiReady() || !fields.length) return null
  // The form's words only, trimmed.
  const asked = fields.slice(0, 40).map((f) => ({ key: String(f.key).slice(0, 8), type: String(f.type).slice(0, 20), label: String(f.label).slice(0, 160), required: !!f.required }))
  try {
    const parsed = await askCloudForJson([{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(asked) }], 'object',
      { maxTokens: 400, temperature: 0, timeoutMs: 8_000, openaiModel: process.env.OPENAI_FORM_MODEL }) as { mapping?: Record<string, unknown> } | null
    if (!parsed) return null
    const out: Record<string, FieldRole> = {}
    for (const f of asked) {
      const role = parsed.mapping?.[f.key]
      out[f.key] = ROLES.includes(role as FieldRole) ? (role as FieldRole) : 'skip'
    }
    return out
  } catch {
    return null
  }
}
