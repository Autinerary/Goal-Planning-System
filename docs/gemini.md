# Gemini on Google Cloud

For the team's developers. Since 25 December 2026, Google's Gemini answers in place of OpenAI's models wherever the app
uses a cloud AI model. It runs on our own Google Cloud project (`autinerary-ai`), so it can be paid for with our Google
Cloud startup credits.

## One key turns it on

`GOOGLE_VERTEX_API_KEY`, in three places:

| Where | What uses it |
|---|---|
| Render, the backend | Plans, the journal, the assistant, My agents, Stream, the safety check, matching |
| Vercel, `goal-planning-app` | The help chat, reading a pasted list or a photo of a schedule, reading a sign-up form's words |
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
  OpenAI's format. The `us` address keeps the processing in the United States. `global` may use any country.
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

Google's terms don't allow its AI in what people under 18 use. So while Gemini answers, a child's account works as it does
in No-AI mode: a plan from our templates, a journal without a reading, and no assistant. The crisis lines still show,
because those are our own word rules. An adult planning for a child uses their own account, so nothing changes for them.

The rules are in `backend/core/child_accounts.py` and `lib/childAccount.ts`.

## What Google keeps

- **It doesn't train on what we send.**
- **Nothing is saved to speed up later answers.** Google normally does that for up to 24 hours; it is turned off for our
  project.
- **Checks for abuse.** What Google's automatic checks flag can be kept for up to 90 days, and authorised Google staff may
  look at it. Customers with a Google Cloud Master Agreement are exempt; we aren't one.
- **The processing is in the United States,** as it was with OpenAI. Don't tell anyone it stays in Canada.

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
- [Service terms](https://cloud.google.com/terms/service-terms), which include the rule about people under 18
- [Where the processing happens](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency)
- [Checks for abuse](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/abuse-monitoring) and
  [what is kept](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/vertex-ai-zero-data-retention)
- [How long each model lasts](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions)
