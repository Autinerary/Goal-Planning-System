# Parents, where setup starts, and the Today view (December 2026)

What the team asked for, in its planning note of 11 December 2026 and the answers that followed on 13 December:

- "Make Hurtle UI simplified for parents; refer to Neurture for guidance."
- "Swap the order of ResourceHub & Hurtle": "the onboarding must go to ResourceHub and then Hurtle."
- A simplified view for parents in ResourceHub too (the UX/UI plan, item 1).

Hurtle is the planning app (app.autinerary.ca). This page says what was built, who sees it, how to switch it off, and
what is left for the team to decide.

## 1. The parent view in the app (11 December)

For anyone whose answer to "Who are you here for?" is "My child", in Simplified View:

- four tabs: Home, Calendar, Family and Resources;
- the Path as the family's Home: the next step together, their children (from the Family page), the parent Quick
  Links, and "Safe and private";
- "Show all features" opens the rest of the app. Settings has a "Parent view" switch for anyone.

The rules are `frontend/lib/parentView.ts`. The page for parents who have no account yet is `/parents`.

## 2. Setup starts in ResourceHub, then the plan (13 December)

A new account used to go straight to the plan's setup, and never saw ResourceHub's own. Now:

1. **Sign up** in the app, as before.
2. **ResourceHub's three steps**: who you are, one topic and what you hope to find, then "Here's a place to start".
   The page says "First ResourceHub, then your plan".
3. **"Next: make your plan"** opens the app's setup. Who they are here for and the first thing they hope to find are
   already filled in, and the app says where the answer came from, so it can be changed.

Nobody is trapped: step 1 has "Skip to making my plan", and step 3 has "Stay in ResourceHub for now".

### Who is sent, and who stays

| Account | Where setup starts |
| --- | --- |
| New, nothing done yet | ResourceHub |
| Already did ResourceHub's setup (on any device) | The app |
| Already sent once from this browser | The app (so a failed hand-off never loops) |
| Part-way through the app's setup (a saved draft with an answer) | The app |
| Came to plan one thing: a goal link, a path from the Path Market, the "finish setting up" email | The app |
| Has a plan, or chose "Skip setup for now" | The app |
| A child's account, managed by a parent | The app |

The rules are `frontend/lib/hubFirst.ts` (applied by `frontend/app/onboarding/HubFirstGate.tsx`) and
`servicehub-mvp/lib/onboarding/thenPlan.ts`.

### What goes along, and what never does

- From "Start here" to ResourceHub: the role and the need, as ids (`?role=parent&need=services`).
- From ResourceHub to the app: who this is for and the first need, as ids (`?from=hub&for=child&need=services`).
- **Never in a link:** the topic (a norm such as ADHD), or anything typed. The app reads saved norms from the account,
  as it did before.

A "Parent or family" role is passed on as "My child", since that is who it most often is; a caregiver is asked in the
app, because they may be here for family, a friend or their work.

### Switching it off

Set `NEXT_PUBLIC_HUB_FIRST=off` on the app's Vercel project and redeploy: setup goes back to the plan first. Nothing
else changes, and ResourceHub's setup keeps working by itself.

### Measuring it

The setup version is now `hubfirst-2026-12` (`frontend/lib/funnel.ts`, `backend/scripts/onboarding_funnel.py`), so the
funnel report compares before and after. The step from "account created" to "About you" now includes ResourceHub's
three steps; ResourceHub records its own (`rh_setup_step`, `rh_setup_complete`).

## 3. ResourceHub's parent view (13 December)

- **The top bar** keeps Services, Ask other parents (Tidbits), Saved, My plan and Help. The shop, Visuals, rating and
  Recommend are under "Show all".
- **The home page** is one search, six things parents most often look for first (assessment, school, therapists and
  doctors, help paying, support for parents, respite), places matched to their setup answers, the starter kits, and
  "Safe and private".
- **"Show all of ResourceHub"** shows everything, with "Parent view" to come back.

### Who gets it

One answer for both apps (`servicehub-mvp/lib/parentView.ts`):

1. the app's Settings switch, when it has been set;
2. otherwise "My child" in the app's "Who are you here for?";
3. otherwise, before the app has asked, the "Parent or family" role chosen in ResourceHub's setup.

Which view is showing is kept in a cookie (`rh_view`: `parent` or `all`), set when someone signs in from the app, so
the page is right before it is drawn. The cookie is a layout choice only; it gives access to nothing.

On a tablet (768 to 1023 px) the parent view uses the menu button, because the bar's links do not fit beside each
other there.

## 4. The Today view (13 December)

The team's design draft, "MEETING DRAFT — Hurtle ADHD Simplified View" (the main design file in Figma), built as a
view of the Path for one thing at a time:

- "Small steps count, too. Choose one thing to do today. The rest can wait."
- **How much energy do you have?** Low, Balanced or High. It is the Calendar's own choice: choosing it in either
  place sets it in both.
- **One next step**: a task from today's plan, with how long it takes and the step it belongs to. With low energy
  it is the shortest one. "Start task" opens the task. "Make this easier" shows the tricks written for it (or the
  general ones) and offers a shorter task when there is one. "Not today" sets it aside: it comes back later in the
  week, and nothing is lost.
- **This week: 3 of 5 steps**, from the ticks saved with the account. "Returning counts. No streak penalty."
- **Something that might help**: one of the step's resources, opened in ResourceHub.
- Four tabs: Today, My Path, Calendar and Resources. "Full view" opens the rest of the app.

Nothing in it asks an AI model for anything: it shows what the plan already holds.

**Who gets it** (`frontend/lib/todayView.ts`): anyone who turns on "Today view" in Settings; and, until they choose,
someone planning for themselves whose norms include ADHD. A parent gets the parent view first. The first time, a
note says what the view is and how to leave it.

**Where it differs from the draft**, on purpose: the tabs are at the top, where the app's tabs already are; the
eyebrow says "Today", not "Hurtle / Today", since the app's name on screen is Autinerary; the energy choices carry a
plain battery icon until George's drawings replace it; and colours follow the person's chosen theme (green by
default, as drawn).

## 5. "Safe and private"

The same five lines in both apps (`lib/familyPrivacy.ts` in each; a check in CI keeps the two files the same). They
say we follow Canada's privacy law (PIPEDA), and otherwise repeat only what the Privacy Policy and the Terms already
say. There is no HIPAA claim: it is a US health law.

## Checks

- Rules: `frontend/lib/hubFirst.test.mjs`, `frontend/lib/parentView.test.mjs`, `frontend/lib/todayView.test.mjs`,
  `servicehub-mvp/lib/onboarding/thenPlan.test.mjs`, `servicehub-mvp/lib/parentView.test.mjs` (all in CI).
- The two apps' shared files: `scripts/qa/check-sponsored.mjs` (in CI).
- End to end, on local builds with made-up people and no real database: 73 checks for setup and ResourceHub's
  parent view, 61 for the Today view and 65 for the app's parent view, including accessibility checks and screen
  widths from 320 to 1280 px.

## For the team to decide

1. **The Privacy Policy does not name PIPEDA**, though the parent pages now do. It already does what PIPEDA expects
   (the Privacy Commissioner, breach notices, information kept outside Canada). For the meeting with Nye and UofT Law.
2. **"Parent or family" becomes "My child"** in the app's setup, with a note saying so. If that is wrong too often,
   the app can ask instead.
3. **People who arrive to plan one particular goal** skip ResourceHub's setup. They can still do it from ResourceHub.
4. **The six things on the parent home page** are a first choice, from the tags ResourceHub already has.
5. **The Today view turns itself on** for people who told us ADHD is one of their norms. If it should only ever be
   chosen, one line in `todayViewOn` changes that.
6. **An autism-specific view** is in the UX/UI plan too, and has no design yet.
