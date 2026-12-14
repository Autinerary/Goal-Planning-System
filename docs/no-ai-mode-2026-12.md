# No-AI mode (December 2026)

The team's planning note of 11 December 2026 asked for a "No AI mode / AI-less mode": "a toggle that no information
is going through the AI". This page says what the switch does, how it is enforced, how it was checked, and what is
left for the team to decide.

## What it is

One switch, **No-AI mode**, in Settings (and offered in setup, before the first plan is written). With it on,
nothing the person types or has saved is sent to an AI model: ours, another company's, or one on their own device.
It is kept with the account (`profiles.preferences.noAi`), so it holds on every device, and in ResourceHub too.

Everything still works, without AI:

| Part | In No-AI mode |
| --- | --- |
| The plan, and adding a goal | Made from our templates for each life area |
| The journal | Saved without an AI reading; its patterns come from counting |
| The assistant, My agents, goal ideas, photo import, reading a pasted list | Off, with a note saying why |
| Their own model (on their device), and tuning one | Off |
| Search in ResourceHub | Matches the words typed |
| Recommendations in ResourceHub | Explained by rules |
| The safety check | Word rules only; crisis lines still show |
| "People like you" matching | They are taken out of it |
| Voice control | Off (the browser sends speech to its maker's service); reading aloud uses only voices on the device |

A plan that AI wrote before the switch was turned on stays as it is, and the Path says which kind it is.

## How it is enforced

The servers enforce it. A page only decides what to show.

- **The backend** (`backend/core/no_ai.py`). Every model call already passed one place, `core/llm.py`'s `resolve()`;
  it now answers "no model" for an account with the switch on, for a cloud model and for the person's own device.
  The agents then take the path they already had for "no model". The profile summary is not embedded, the sweep
  that rebuilds vectors takes theirs out, sharing an agent (which needs an AI check) is refused, device jobs and the
  training tools refuse, and the two fine-tuning exports leave their rows out.
- **The app's own server routes** (`frontend/lib/noAiServer.ts`): the help chat, reading a pasted list, reading a
  photo, the contact look-up and the form reader each ask before sending anything.
- **ResourceHub** (`servicehub-mvp/lib/noAiServer.ts`): its model wrapper, its embedding model and the outside
  moderation service each ask first. Text that belongs to someone other than the viewer, such as a listing checked
  during another person's request, is asked about by its author.

If the switch can't be read, it counts as on: a plan from the templates is better than a promise broken.

Turning it on is immediate in the app and the backend, and within two seconds in ResourceHub.

## How it was checked

- **A rule in each code base that fails when a new place reaches a model without the guard**:
  `backend/tests/test_no_ai.py`, `frontend/lib/noAi.test.mjs`, `servicehub-mvp/lib/noAi.test.mjs`. All run in CI.
- 27 backend tests: no model answers (not a chosen one, not their device), nothing is embedded, the sweep, sharing,
  the exports, and the case where the switch can't be read.
- 34 browser checks on local builds with made-up accounts: the switch, the server routes refusing before anything
  is sent, the notes in place of AI pages, the setup choice, a save that fails, and ResourceHub sending nothing to
  a stand-in model for a No-AI person while it does for someone else.

## What this work found, apart from the switch

1. **A journal entry saved "without AI" still sent a summary of the person's profile to be embedded.** Fixed: the
   embedding now respects the same "no model" rule as everything else.
2. **Two weekly fine-tuning jobs read every row of AI text written about people's journal entries**
   (`backend/scripts/modal_app.py`, `scripts/export_reflections_for_lora.py`), with no check of what each person
   agreed to. They now leave out No-AI accounts. **Whether these jobs are deployed could not be checked from
   the code.** The Privacy Policy says "we don't use your information to train AI models", so this needs the
   team's answer before the meeting with counsel: either the jobs are not running, or the sentence is not true.

## For the team to decide

1. ~~The Privacy Policy does not mention No-AI mode.~~ Done 13 December: it describes it in the short version, under
   "Your own model, your agents, and what you share", and among your choices. (Changing the Privacy page doesn't ask
   anyone to accept again; only the Terms have a version that does.)
2. **The safety check in No-AI mode uses word rules only**, as "no information through the AI" requires. Posts by
   No-AI people in Tidbits are therefore not sent to the outside moderation service; reports and moderators remain.
3. **Listings submitted by a No-AI person are not embedded**, so they are found by their words but not by meaning.
4. **A child's account**: a parent cannot yet lock the switch on for a child they manage. The switch is the
   account's own.
5. **The home page and pitch material** say AI writes the plan. No-AI mode is not mentioned there yet.
