# Gemini on Google Cloud

For the team's developers. Since 25 December 2026, Google's Gemini answers in place of OpenAI's models wherever the app
uses a cloud AI model. It runs on our own Google Cloud project (`autinerary-ai`), so it can be paid for with our Google
Cloud startup credits.

## One key turns it on

`GOOGLE_VERTEX_API_KEY`, in three places:

| Where | What uses it |
|---|---|
| Render, the backend | Plans, the journal, the assistant, My agents, Stream, the safety check, matching |
| Vercel, `goal-planning-app` | The help chat, reading a pasted list or a photo of a schedule, reading a sign-up form's words, a plan's steps in another language ([languages.md](languages.md)) |
| Vercel, `servicehub` | Search by sentence, why a place fits, the check on a listing's words |

While the key is set, OpenAI's chat models aren't offered or used, even for someone who chose one earlier.

**The first time, update both web apps before setting the key on Render.** A web app from before this change doesn't know
the safety check's new label (`google`), and would leave out the crisis card.

**To go back to OpenAI,** remove the key from all three and redeploy. Then change the words people read: the Privacy
Policy, the Help page, the Family page and the one-time notice (`lib/aiChange.ts`, in both apps).

**Keep `OPENAI_API_KEY` where it is.** OpenAI still does these:

- the free check on agents people share and on Tidbits posts, which works without credits;
- finding a listing's missing website or email, and the AI portrait. Both need credits, and without them they find or
  make nothing.

## Calling it

- **Where:** `https://aiplatform.us.rep.googleapis.com/v1/projects/autinerary-ai/locations/us/endpoints/openapi`, in
  OpenAI's format. This selects the US Vertex endpoint, not a guarantee about all processing locations.
- **The key goes in the header `x-goog-api-key` only.** A request that also has an `Authorization` header is refused
  (401). OpenAI's Python library adds that header by itself, so each call takes it out (`backend/core/llm.py`, `_tuned`).
- **Never in a browser.** It is a server key, so never in a `NEXT_PUBLIC_` setting. The key can only ask models for
  answers. If it leaks, make a new one, put it in the three places, then delete the old one.
- **New code** uses `backend/core/llm.py`, or `lib/cloudAi.ts` in the web apps. Tests fail when a new caller skips the
  No-AI and under-18 rules.

Things Gemini does differently, already handled there:

- Most chat answers have Markdown in them. The pages show words as they are, so the marks are taken out.
- An answer cut off before its first word has no `message` at all.
- About 1 JSON answer in 120 couldn't be read, so it's asked for once more.
- About 1 call in 370 stalled. Without thinking, an answer takes 2 to 10 seconds, so a call is given up after 25 seconds
  (less in the web apps) and asked once more.
- A pasted list of 140 lines came back with items missing, so long lists are read 25 lines at a time.

## People under 18

Autinerary keeps Gemini off for managed and under-18 accounts. A child's account works as it does
in No-AI mode: a plan from our templates, a journal without a reading, and no assistant. The crisis lines still show,
because those are our own word rules. An adult planning for a child uses their own account, so nothing changes for them.

The rules are in `backend/core/child_accounts.py` and `lib/childAccount.ts`.

## What to verify before rollout

Requests use the **US Vertex endpoint**. That alone does not establish where logs, abuse reviews or backups are
processed. Verify the applicable Cloud agreement and project settings for training, caching, retention, safety
reviews, processing locations and age restrictions. Keep a dated record of the terms and settings for the actual
model and billing arrangement. Do not infer them from Gemini Developer API or AI Studio documentation, or promise
zero retention or country-specific storage. Keep the child-account safeguard in place.

## Models and prices

US dollars per million tokens at our `us` address, which costs 10% more than `global`
([Google's prices](https://cloud.google.com/vertex-ai/generative-ai/pricing), read on 25 December 2026). A full plan of
32 steps costs about 3 cents.

| Model | Used for | In | Out | Google keeps it until at least |
|---|---|---|---|---|
| `gemini-3.5-flash-lite` | Everything, unless someone chooses the other | 0.33 | 2.75 | 21 July 2027 |
| `gemini-3.8-flash` | "Gemini 3.8 Flash" in Settings | 0.83; 1.65 from 1 January 2027 | 4.13; 8.25 from 1 January 2027 | 2 September 2027 |
| `gemini-embedding-001` | Matching | About 0.15 | Free | 20 May 2028 |

The list is `MODELS` in `backend/core/model_registry.py`. The web apps' model is at the top of `lib/cloudAi.ts`.

### Pricing the app meter

On **Render, backend only**, set `MODEL_PRICING` to a JSON object and restart the service. Merge in prices for any
other models in use. These are the `us` chat rates through **31 December 2026**, in **USD per 1,000,000 tokens**:

```json
{"gemini-flash-lite":{"in":0.33,"out":2.75},"gemini-flash":{"in":0.83,"out":4.13}}
```

- **From 1 January 2027**, change just `gemini-flash` to `{"in":1.65,"out":8.25}` and restart. Price changes are
  manual. Check the model, location and effective date against Google's prices before deploying.
- Use the stable IDs above. The exact wire names `google/gemini-3.5-flash-lite` and `google/gemini-3.8-flash`,
  with or without `google/`, also work. The stable ID takes precedence. OpenAI's prices don't apply.
- Supply both `in` and `out` as finite JSON numbers, no other fields. Vertex chat rates below $0.01 per million are
  rejected to catch per-token or per-thousand entries. Never divide the table prices by a million yourself.

For example, 40,000 input and 8,395 output tokens (including thinking) on Flash-Lite cost
`(40000 × 0.33 + 8395 × 2.75) / 1000000 = $0.03628625`. Even all 48,395 as input would cost $0.01597035.
**$0.002 could be a subtotal**, not the cost of those Gemini tokens. The token total alone doesn't tell us the split.

Settings → Models counts recorded backend calls over the last 24 hours. It warns at 20% or less left of the app's
`LLM_TOKENS_PER_DAY` or, when known, `LLM_SPEND_PER_DAY_USD` allowance. Without prices, or with even one unpriced
call, there's no dollar total. Old rows aren't repriced: missing costs age out after 24 hours. Token limits still
apply and the spend guard still counts known costs. Calls made separately by the web apps and embeddings aren't here.

### Checking provider credits

In [Google Cloud Billing](https://console.cloud.google.com/billing), check **Credits** for the remaining balance and
expiry. In **Reports**, filter to `autinerary-ai` and Vertex AI to compare charges before and after credits. For a
warning, [create a budget](https://cloud.google.com/billing/docs/how-to/budgets) under **Budgets & alerts** for that
project and service. Choose whether to include credits, set actual-spend alerts (e.g. 50%, 80%, 100%) and check the
email recipients. Alerts can lag and don't stop spending. The app meter isn't a credit balance or a Vertex invoice.

## Matching moves one person at a time

Pattern Recognition compares people by a list of numbers a model makes from their profile. Numbers from two models can't be
compared, so people whose numbers came from OpenAI aren't matched with people whose numbers came from Google. Each person
moves over when they next make a plan or save a journal entry.

To move everyone at once, run this in Supabase's SQL editor. The backend then works through
them, 25 every 10 minutes.

```sql
UPDATE public.pattern_user_embeddings SET reindex_requested_at = now()
WHERE embedding_text_version IS DISTINCT FROM 'anon-v1/gemini-embedding-001';
```

## Checking it

- **Offline:** `python -m unittest tests.test_gemini` from `backend/`, and `cloudAi`, `childAccount` and `noAi` among the
  tests in `frontend/lib`.
- **With the real model:** `python -m scripts.eval_moderation` from `backend/`, with the key in the environment. It costs a
  few cents ([results](ai-moderation.md#testing-it)).
- **In production:** the backend's `/api/models` gives `gemini-flash-lite` as the default.
- **What it costs, and whether the credits pay for it:** Google Cloud, Billing, Reports, for the project `autinerary-ai`.
- **STEP 110 is optional.** It lets the safety check's counts say that Gemini did the checking. Until it's applied, those
  checks are counted as "our rules".

## Google's pages

- [Calling Gemini in OpenAI's format](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/openai)
- [Service terms](https://cloud.google.com/terms/service-terms)
- [Where the processing happens](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency)
- [Checks for abuse](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/abuse-monitoring) and
  [what is kept](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/vertex-ai-zero-data-retention)
- [How long each model lasts](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions)
