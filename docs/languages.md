# Languages

Both apps work in seven languages: English, Spanish, French, Chinese (simplified), German, Italian and Portuguese
(Brazil). A person picks one in Settings, or at the top of the page before signing in. It is kept on their device, and
it goes along when they follow a link from Hurtle to ResourceHub or back. A link can also open either app in a
language: `https://app.autinerary.ca/?lang=es`.

## Where the words are

| Words | Where | Who translated them |
|---|---|---|
| The first phrases (menus, setup, crisis help) | `frontend/lib/i18n.ts`, `servicehub-mvp/lib/language.ts` | Earlier work, by hand and with AI |
| Everything else the apps say | `lib/phrases/<language>.json` in each app | Google's Gemini, read again by a second AI pass |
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

## What stays in English

- The Terms, the Privacy Policy and the other legal pages. A lawyer should have those translated.
- Listings, products, posts, comments and messages. They stay as they were written.
- Messages the app writes for somebody to send to a service, because the service has to read them.
- The six robots' names (Explorer, Architect, Scout, Timekeeper, Observer, Engineer), product names and program names.
- Staff pages, and the emails the apps send.
- Voice commands. The app reads aloud in the chosen language, but listens for commands in English.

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

A few new phrases cost less than a cent. All 10,500 phrases in six languages cost about US$9, with the second reader.

To correct one phrase, change it in the JSON file, then run the script once: it writes the `{=0}` marks again, and
never overwrites a phrase that is there unless you run `--review`.

**Words that aren't in the code of a page.** `scripts/phrases/collect.mjs` reads them from a few data files (`DATA`
says which fields are for people) and keeps the list of listing categories, which are only in the database
(`CATEGORIES`). When you add a category to the database, add it there too. `skipped.json` holds texts that
no person reads: styles, cookies, instructions to an AI model.

`frontend/lib/phrases.test.mjs` checks every phrase in both apps: values such as `{0}`, numbers, links and names have to
be the same as in English, and the words about danger, consent and deleting an account have to be there in all six.

## What still needs people

- **Native speakers.** AI wrote and checked these words. Before anyone promotes a language, a native speaker with lived
  experience should read at least setup, the crisis help, the consent boxes and the words for disability.
- **More languages.** Fifteen more are listed in Settings and can't be chosen yet. To add one: add it to `LANGUAGES` in
  `scripts/phrases/translate.mjs`, `lib/i18n.ts` and `lib/language.ts`, with its column in both phrase books and its
  crisis words in `lib/worldHelp.js`, then run the script. Arabic and Urdu also need the page to read from right to
  left.
