# Languages

Both apps work in seven languages: English, Spanish, French, Chinese (simplified), German, Italian and Portuguese
(Brazil). A person picks one in Settings, or at the top of the page before signing in. It is kept on their device, and
it goes along when they follow a link from Hurtle to ResourceHub or back. A link can also open either app in a
language: `https://app.autinerary.ca/?lang=es`.

## Where the words are

| Words | Where | Who translated them |
|---|---|---|
| The first phrases (menus, setup, crisis help) | `frontend/lib/i18n.ts`, `servicehub-mvp/lib/language.ts` | Earlier work, by hand and with AI |
| Everything else the apps say, and what the backend says (error messages, plans made from our templates) | `lib/phrases/<language>.json` in each app | Google's Gemini, read again by a second AI pass |
| The steps AI wrote for somebody's plan | That person's browser, until they sign out | Google's Gemini, when they open Hurtle in another language |
| Crisis lines | `lib/worldHelp.js` | Fixed text. Never translated by AI on the page |
| Dates and times | The browser (`Intl`) | |

The JSON files load only when somebody picks that language. Without them (offline, for example) the first phrases still
work and the rest is in English.

## How a page changes language

`lib/pageWords.ts` changes the words on the page. It looks each phrase up on the device by its English text, so nothing
is sent anywhere. Only whole phrases match: what people write is never changed.

- **A phrase is everything between two tags.** React writes `{done} of {total} done` as five pieces of text. They are
  looked up together, as `{0} of {1} done`, so a language can put the words in its own order.
- **Values stay as they are, unless we know them.** `{0}` in the English is a value. If the value is one of our own
  phrases ("Milestones"), it is translated too. `{=0}` in a translation marks a name or somebody's own words: never
  looked up.
- **Labels count.** Button labels for screen readers, titles, hints inside boxes, and the browser's own yes-or-no
  questions are changed the same way.
- **Capitals.** Only English capitalizes every word of a title. In the other languages the `capitalize` class
  makes only the first letter a capital (`globals.css`).

## The steps of a plan

A plan is written in English, whatever language the goals are in (`IN_ENGLISH` in `backend/core/llm.py`), because the
backend's rules and the search for services read it. The page shows its steps in the person's language:

- **Our own steps and tips** (`backend/core/step_lines.py`, `milestone_guidance.py` and others) are in the JSON files, like
  the rest. A plan made without AI is in the person's language with nothing sent.
- **What AI wrote** goes to `POST /api/me/plan-words`, at most 80 texts at a time. The route sends only texts that are in
  the person's own plan, and nothing for somebody who turned AI off or is under 18. A translation that lost a number or a
  link isn't shown.
- `lib/planWords.ts` finds a step on the page by its whole text, also inside a part marked `data-no-i18n`.

A whole plan (about 350 texts) costs about 3 US cents for each language, once in each browser.

Somebody's own model on their own device writes the plan in its own way, and nothing there is translated.

## Searching

Listings are in English, so a search in another language used to find nothing. Now ResourceHub reads “terapeuta en
Toronto” as “therapist in Toronto”, searches for that, and says so above the results, with a button to search for the
exact words instead. This works in both chats, in “Search ResourceHub” and in the shop too.

- **It is a word list, not AI.** `lib/search/otherWords.js` reads the words from `otherWords.json`, on our server. Nothing
  is sent to a translator, so it works for everybody, also with AI turned off or under 18.
- **English stays as it was typed.** So does a listing's own name (“La Casa”), when a listing has it.
- **What a listing doesn't mention** is said back in the person's own words.
- **Places are read in each language**, also a part of one: “el centro de Toronto”, “le nord de l’Ontario”, “多伦多市中心”.

The list has about 590 English words and how people type each one, plus provinces and cities. `scripts/search-words/`
makes it:

| File | What is in it |
|---|---|
| `english.mjs` | The English words. Add one here |
| `little.mjs` | Little words (“near me”, “for”, “who speaks”) and parts of places (“downtown”, “north of”), written by hand |
| `fixed.mjs` | Corrections, which win over what AI wrote, and places with a name of their own in a language (“Nordontario”) |
| `build.mjs` | Asks Google's Gemini for the words that have no answer yet, and writes the file in both apps |

```sh
GOOGLE_VERTEX_API_KEY=… node scripts/search-words/build.mjs
node scripts/search-words/build.mjs --tidy    # after a change in little.mjs or fixed.mjs. Costs nothing
```

`lib/search/otherWords.test.mjs` checks searches in all six languages, and that the examples in the search boxes work as
they are shown.

## What AI answers

The chats, the journal's analysis, setup's helpers and Stream answer in the language of the words they are given, not the
language of the page (`IN_THEIRS` in `backend/core/llm.py`, and the chats' own instructions).

The rules that notice someone in danger know all seven languages (`backend/core/crisis_words.py`), and so do the ones
that hide a home address or a password from the AI (`backend/core/moderation.py`).

## Voice commands

People can speak to Hurtle in the language they read it in. The words are in `frontend/lib/voiceWords.js`; English
commands work in every language. When you change a sentence that tells people what to say ("Say “help”"), use words from
that file: `lib/voiceCommands.test.mjs` checks each one.

## What stays in English

- The Terms, the Privacy Policy and the other legal pages. A lawyer should have those translated.
- Listings, products, posts, comments and messages. They stay as they were written.
- Messages the app writes for somebody to send to a service, because the service has to read them.
- The six robots' names (Explorer, Architect, Scout, Timekeeper, Observer, Engineer), product names and program names.
- Staff pages, and the emails the apps send.
- A person's goals, which are their own words. With AI turned off, or for somebody under 18, also the steps AI wrote earlier.

## When you add or change words

1. Write the English in the page as usual. Write a whole sentence in one place: `` {`${n} places near ${town}`} ``, not
   pieces joined together. Word order is different in other languages. A link should say the whole thing by itself
   ("Back up your data in Settings first"), because the words around it are translated separately.
2. For one and many, use `plural(n, 'task')` or `count(n, 'entry', 'entries')`, or write both out:
   `` n === 1 ? '1 task' : `${n} tasks` ``. The script finds both forms.
3. Mark what people write, so it is never changed: `data-no-i18n="true"` on the element. Use `data-phrases` on an
   element with our own words inside a part that is marked `translate="no"`.
4. Run this from the top folder. It finds the new phrases, translates only those and saves them. Look at the difference
   before you commit it.

   ```sh
   GOOGLE_VERTEX_API_KEY=… node --experimental-strip-types scripts/phrases/translate.mjs
   ```

| Option | What it does |
|---|---|
| `--count` | Counts what is missing. Costs nothing |
| `--review` | A second reader checks every phrase again |
| `--joined` | A reader checks the sentences that are shown in pieces, around a link |
| `--like 'Life Stats'` | Only phrases with these words |
| `--only es,fr` | Only these languages |

A few new phrases cost less than a cent. All 11,100 phrases in six languages cost about US$12, with the second reader.

To correct one phrase, change it in the JSON file, then run the script once: it writes the `{=0}` marks again, and
never overwrites a phrase that is there unless you run `--review`.

**Words that aren't in the code of a page.** `scripts/phrases/collect.mjs` reads them from a few data files (`DATA`
says which fields are for people) and keeps the list of listing categories, which are only in the database
(`CATEGORIES`). When you add a category to the database, add it there too. `skipped.json` holds texts that
no person reads: styles, cookies, instructions to an AI model.

**Words in the backend.** `scripts/phrases/backend.mjs` reads them from its Python files. Run it alone to see the list:
`node scripts/phrases/backend.mjs`. A new file with words for people has to be added there.

**After a build,** `scripts/qa/check-built-phrases.mjs` looks for the translations in what will be published. The checks
on GitHub run it for both apps.

`frontend/lib/phrases.test.mjs` checks every phrase in both apps: values such as `{0}`, numbers, links and names have to
be the same as in English, and the words about danger, consent and deleting an account have to be there in all six.

## What still needs people

- **Native speakers.** AI wrote and checked these words. Before anyone promotes a language, a native speaker with lived
  experience should read at least setup, the crisis help, the consent boxes, the words for disability, and the crisis
  phrases in `backend/tests/crisis_phrases.json`: how people really say it, and what is only a figure of speech. The search
  words in `lib/search/otherWords.json` need the same: how people really ask for a service.
- **More languages.** Fifteen more are listed in Settings and can't be chosen yet. To add one: add it to `LANGUAGES` in
  `scripts/phrases/translate.mjs`, `lib/i18n.ts` and `lib/language.ts`, with its column in both phrase books and its
  crisis lines in `lib/worldHelp.js` and its crisis phrases in `backend/core/crisis_words.py`, then run the script.
  Arabic and Urdu also need the page to read from right to left.
