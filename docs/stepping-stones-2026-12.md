# Stepping stones, and the front page's first screen (December 2026)

Two things the team asked for together: Races that looks and feels like a game ("stepping stones, a path view", the
way self-care apps such as Finch show progress), and a front page that opens on one calm screen leading into the app
(the way Florence's does). Both are drawn in one hand: **Autinerary's own logo**.

## Where the look comes from

Nothing here is art made up for the occasion. The logo on autinerary.ca ("our uplifting cloud logo") is a cloud
filled blue to violet, with an ink outline printed a little off to the left, a few dashed strokes round it, and small
four-point sparkles. `frontend/app/components/brand/BrandCloud.tsx` holds those as shapes the app can draw with:

| Piece | What it is |
|---|---|
| `CLOUD_D` | the logo's silhouette, traced from the logo file |
| `INK_SHIFT` | how far the outline sits off the fill (the logo's own offset) |
| `DASHES` | the logo's three dashed strokes |
| `STAR_D` | the website's hand-drawn star |
| `public/brand/autinerary-cloud.png`, `-white.png` | the logo itself, for light and dark |

So a step done is a cloud in full colour, a step you can take is a white cloud with the ink outline, and a step that
isn't open yet is the logo's dashes: "not yet". Cloud 9, the Dream Self, is the logo.

Other products were references for the *pattern* only (a path of stones; a one-screen landing page). None of their
art, layout, colours or words is used.

**The final art is George's to draw** (the team's design plan: wireframes by Sylvia, illustration by George, no
AI-generated graphics). Each piece above is one he can draw over; the Figma file has them as editable shapes.

## Races: stepping stones

`/races` now opens on the stepping stones. Track View and List View are one tap away and unchanged; the view someone
chooses is remembered in that browser (`autinerary_races_view`), and `?view=stones|track|list` opens one for a link.

- Every step of the plan is a cloud on one path, from **Start** at the bottom up to **Cloud 9**.
- **You** (your character from setup) stand on the step you're on. On a finished plan you stand on Cloud 9 beside
  your Dream Self.
- The card at the bottom is the step in hand: its area and goal, **I did this**, **Open step**, **Add to my
  calendar**. A done step can be chosen too: **Not done after all** takes it back.
- Finishing a step: a few of the site's stars on its cloud, you move to the next one, and the map follows. "Step 5
  done" stays above the card for a while (after an area's last step: "Education: every step done").
- "Capture this moment" and "Help someone at this step" are **offered** there, as two buttons beside "Step 5 done".
  In List View and Track View they still open on their own after a step, as before; on a path where finishing a step
  is the game, two windows after every step would stop it each time.
- The top bar: where you are, a star for each step done (the same number: nothing is invented), and the areas as one
  strip. On a wide screen the races (goals) and how far each has come are at the side.

The rules are the Trail Map's, in `frontend/lib/steppingStones.ts` (tested by `steppingStones.test.mjs`): "You are
here" is the first step not done; your area's steps are open; the areas after it wait until yours is done; areas not
opened yet at all (one life area first) are under the clouds, with "Show all areas now".

Older plans keep their steps inside their races only; the stones read both places (`lib/activePath.ts`,
`planMilestones`), so the first view isn't empty for the accounts that have been here longest. (Track View and List
View still read the plan's main list only, as before.)

**No coins, lives, streaks or timers.** Finishing a step is the only thing that moves you, and nothing is lost by
waiting. (The 19 October gamification review: coins that buy nothing aren't real.)

| Part | Where |
|---|---|
| Where everything goes, and the rules | `frontend/lib/steppingStones.ts` |
| The scene | `frontend/app/races/SteppingStones.tsx` |
| The view switch, the delayed prompts, dark mode | `frontend/app/races/page.tsx` |
| The brand's shapes | `frontend/app/components/brand/BrandCloud.tsx` |
| The display face (Fraunces, self-hosted) | `frontend/app/fonts.ts` |

The November "Dream Land" map (built for Track View's As One, never shipped) is replaced by this: same idea, the
brand's own look, and first on the page instead of far down it.

## The front page's first screen

`frontend/app/components/LandingHero.tsx`. One night sky (the white logo's), one headline, the first step, and the
app's stepping stones rising to Cloud 9, so what a visitor sees first is what is inside.

What did **not** change is what Riipen Labs' reviews led to: the words, "Find starter resources" as the one primary
step with the account one click away, sign-in as a quiet link, Display in the top bar, and everything below the first
screen (Start here and the rest).

- White on this sky is about 15:1.
- The phrase in the headline changes twice and then rests ("your energy", "your pace", "how you work"): under five
  seconds in all, never looping, and not at all for anyone who asked for less motion (WCAG 2.2.2). A screen reader
  always gets the whole sentence.
- The picture is described in words (`role="img"`).
- The drifting-cloud photo behind a white panel is gone with the panel.

## Accessibility

- Every stone is a button that says its number, its state and its name; not colour alone (a tick, a number or a
  padlock). Enter on a stone goes to its card.
- The colours are the scene's own (`keep-colors`), with a night look; **dark mode shows the night look**.
- Decorations follow the look setting (`pref-gamify`), and motion stops for "Reduce motion" and the device's setting.
- axe finds nothing on the stage (day, night, a phone) or the first screen.

## For the team to decide

- **The default colour theme is green ("Earthy"); the logo is blue and violet.** The stage and the first screen use
  the logo's colours; the app's bars and the front page's lower sections still use the theme's. One of them should
  give way.
- The floating home and assistant buttons sit over the bottom corners of every page; on a phone they are beside the
  step card's last action.
- From the gamification plan, not built: Emoji Kitchen, XP bars, discounts for using services, music.

## Tests

- `frontend/lib/steppingStones.test.mjs`: the layout and the rules, with positions worked by hand.
- A browser run on a local build with a made-up person and plan (70 checks): the default view, "I did this" (saved,
  you move on, the area is done, the two prompts offered and nothing opening on its own), taking a step back, the
  keyboard, locked and clouded areas, the remembered view, a finished plan, an older plan, a phone, less motion, night,
  and the front page's first screen.
