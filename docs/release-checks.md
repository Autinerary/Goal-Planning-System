# Release checks

Riipen Labs, Group 30 (September 2026): "Errors during first use break
momentum and trust. This is a process issue: changes reach testers without a
consistent check." These are the checks every change gets, and the ones to
run by hand before a release that touches sign-up, setup or the Path.

## What runs automatically

The [Checks workflow](../.github/workflows/checks.yml) runs on pull requests
and pushes to `main`. Hosting may start from a push independently of CI.
Before inviting testers, verify the checks **and** each affected deployment
against the same revision. Hold the release on a failed or incomplete check.

| Job (Ubuntu) | Checks |
| --- | --- |
| Hurtle, Node 22 | In [frontend](../frontend/package.json): `npm ci`, `npx tsc --noEmit`, recursive library tests, the [sign-up kit](../scripts/build-signup-kit.mjs) with `--check`, then `npx next build`. |
| ResourceHub, Node 22 | Check [shop taxonomy](../scripts/qa/check-taxonomy.mjs) and [shared files](../scripts/qa/check-sponsored.mjs), including assistant responses. In [servicehub-mvp](../servicehub-mvp/package.json): `npm ci`, `npx tsc --noEmit`, recursive library tests, then `npx next build` with placeholder Supabase values. |
| Backend, Python 3.11 | In the backend, install [requirements](../backend/requirements.txt) and run `python -m unittest discover -s tests`. Check failures, errors **and** skips; do not rely on a fixed test count. |

For a local check, follow the workflow in a clean, isolated checkout. Use
synthetic data, model doubles and placeholder settings, not downloaded live
environment files. Both web jobs find **every** `*.test.mjs` under their own
`lib` directory, including nested folders. Run each separately with
`node --experimental-strip-types` and fail on any nonzero exit. A top-level
glob misses suites. Keep build caches and local QA outputs out of Git.

**Run `npm run lint` separately in each app.** Neither [Hurtle's build](../frontend/next.config.js)
nor [ResourceHub's build](../servicehub-mvp/next.config.js) runs ESLint. Record
warnings as well as errors. CI does not run the browser journeys, migrate the
database, verify real assistant answers or deliver a test alert.

## Worldwide release checks

Use isolated accounts and synthetic listings. Keep provider requests, real
publication, outreach and paid features off. Record the revision, language,
viewport and result, not birth dates, stories, private choices or prompts.

- Start with an existing adult account missing a birth date. Try **Add goal**
   and making a second plan. Recover without losing the draft, then explicitly
   retry. A managed account must not get the independent adult form. Switch
   accounts while saving; no draft or success message should follow.
- Give a goal six saved picks across two steps. Compare the island and Scout,
   then change steps. Distinguish step picks, goal picks and approved directory
   results. A generated website, price or participant count is not evidence.
- With a Canadian profile, ask for ADHD support, then enter “Lagos, Nigeria”.
   Verify the city and country of each result, not just the heading. Repeat with
   an empty directory and a failed read. Neither should show Canadian results.
   Try a library with a zero-kilometre limit, unknown coordinates and a missing
   starting point. An unconfirmed fee must not pass a zero-price filter.
- In Path Market, compare two then three independently approved, consenting
   authors with a separate reader. Change one relationship, then withdraw a
   matching report. Confirm that templates never become participant evidence.
- In both chats, simulate an outage at 320px width and 125% text in each of
   the seven interface languages. Read the emergency guidance and activate
   Help, Retry and Search where offered. Check actual taps, not just element
   sizes. Retrying must not replay a private exchange or discard an edited draft.

Follow the [runbook](../setup/RUNBOOK.md) separately for hosted verification
and the [validation plan](worldwide-validation-2026-12.md) for human review.
Passing these checks does not establish local coverage or participant outcomes.

## Student journey release checks

Use a disposable account and intercepted requests. Keep external providers,
mail, publication and payments off. Record the build, device, expected and
observed outcome, and anything not tested. Do not record private text.

- Verify the production build prerenders `/kits/tmu`. As a visitor, edit and
   copy the inquiry, with and without the optional support line. Test denied
   clipboard access. Neither copying nor cancelling should save, submit or
   tick anything. See the [guide and proposed pilot](student-path-pilot-2026-12.md).
- Try “Black neurodivergent student support”. Check page two, a genuine empty
   list, a failed read, retry, and a change to an ordinary search. No unrelated
   venues, promoted results or stale summaries. Verify actual cost, distance
   and review evidence. An unavailable group must not lose a Tidbits draft.
- Simulate unavailable chat, quota, No-AI and account changes. Check retry,
   labelled local suggestions and private Journal handling. Check that one
   record with five answers is one entry. Review afternoon timing, cancel,
   then apply. Fixed appointments must not move. No inferred mood scores.
- On an older plan and a regenerated one, check relevant step resources,
   failed saves, confirmed completion, retry, reload and undo. Only confirmed
   progress changes the island. Check Walk, robots, cameras, Calm and reduced
   motion. The two-minute timer, favourites and optional photos are not ticks.
- Separately obtain approval for [steps 108–109, deployed chat and alert
   delivery](../setup/RUNBOOK.md). A passing synthetic run is not a live check,
   paid student review or pilot evidence.

## Before a release that changes the first session (by hand)

1. **Sign up on a phone and on a laptop.** The "Create your free account"
   button should be on the first screen at 1280 by 720 and on a phone, and
   the browser should offer to fill in the fields. (Group 25: testers could
   not reach the end of sign-up.)
2. **Do setup three ways**: the two questions, "Skip setup for now" and
   "Skip to resources" (as a parent it should open the starter kits). Try the
   energy check-in's "Not much" and "Plenty". Then check the Path: your next
   step, Quick Links, Display, and "Complete your profile".
3. **Make a second plan** from the Path with an account that has norms and
   settings saved, and check nothing it had is gone (Settings, your norms in
   ResourceHub). This is where the October data-loss bugs were.
4. **Open "How it works"** on a few pages (it should explain the page and
   leave it usable), then **take the tour** from it, trying each task once.
5. **Open ResourceHub from the app** and save a resource: no second sign-in,
   and no token in the address bar.
6. **Turn on Soft colours and Words we use** (Display, then Settings), make
   a plan, and read it: the colours should be calmer at once, and the plan
   should use the words chosen. On a 375-pixel phone the top bar should be
   one row. (Groups 15, 16 and 19.)
7. **Ask for the first two weeks' emails** using a test mail sink, then open a
   Tidbits post with a content note: the note should show first, and the
   post only when chosen. (Group 15.)
8. **On a phone, go through setup**: the first question shows without
   scrolling, and "Continue" opens the goal step at its card with the goal
   ideas on screen. On the home page, go through "A look inside" with the
   keyboard (arrow keys move between the screens). (Groups 12 to 14.)
9. **Run the [accessibility checker](../scripts/qa/check-accessibility.mjs)**
   with `APP` and `HUB` explicitly pointing to approved test builds; the
   defaults are public sites. Check where each page landed. Serious or
   critical issues fail the run. Also test keyboard navigation, zoom and a
   screen reader; simulated phone widths do not replace physical devices.
10. **Review the [funnel report](../backend/scripts/onboarding_funnel.py)**
    only with permission and actual tester data. Compare onboarding versions
    and report denominators; don't count synthetic sessions as adoption.

The browser suites used for each Riipen Labs round live outside the
repository (they sign in with the QA accounts); the doc for each round says
which ran, for example [groups-25-30.md](groups-25-30.md).
