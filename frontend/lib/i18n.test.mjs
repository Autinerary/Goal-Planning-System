import assert from 'node:assert/strict'
import { LANGUAGES, TRANSLATED_LANGUAGES, isTranslated, translate, translatePhrase } from './i18n.ts'
import { team } from './island/team.js'
import { PROFILE_ITEMS } from './profileItems.ts'
import { kitScopeLabel, starterKit } from './starterKits.ts'

const locales = ['en', 'es', 'fr', 'zh', 'de', 'it', 'pt']
const disabled = ['ar', 'bn', 'gu', 'hi', 'ja', 'ko', 'pa', 'pl', 'ru', 'so', 'ta', 'tl', 'uk', 'ur', 'vi']
const names = LANGUAGES.map(l => l.english)
assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')))
assert.deepEqual(TRANSLATED_LANGUAGES, LANGUAGES.filter(l => l.translated))
assert.deepEqual(TRANSLATED_LANGUAGES.map(l => l.code).sort(), [...locales].sort())
assert.deepEqual(LANGUAGES.filter(l => !l.translated).map(l => l.code).sort(), disabled)

// Check both APIs: React builds some keys dynamically, while the observer
// sees their English display strings (including several shared labels).
const messages = {
  nav: {
    settings: 'Settings', howItWorks: 'How it works', findResources: 'Find Resources', logout: 'Sign out',
    path: 'Path', races: 'Races', milestones: 'Milestones', tasks: 'Tasks', reflection: 'Reflection',
    profile: 'Profile', search: 'Search', help: 'Help', feedback: 'Feedback',
  },
  common: {
    back: 'Back', next: 'Next', previous: 'Previous', skip: 'Skip', cancel: 'Cancel', close: 'Close',
    done: 'Done', continue: 'Continue', getStarted: 'Get started', save: 'Save', edit: 'Edit',
    delete: 'Delete', import: 'Import', export: 'Export', loading: 'Loading...', resetToDefaults: 'Reset to defaults',
    language: 'Language', customize: 'Customize', journeySnapshot: 'Your journey snapshot', aiGenerated: 'AI-Generated',
  },
  path: { title: 'Your Path' }, races: { title: 'Races' }, milestones: { title: 'Milestones' }, tasks: { title: 'Tasks' },
  journal: { title: 'Journal', allEntries: 'All Entries' },
  settings: { accessibility: 'Accessibility', language: 'Language' },
}

// The original unkeyed phrase book, including the display preferences.
const originalLabels = [
  'Loading your path...', 'Text size', 'High contrast', 'Reduce motion', 'Dyslexia-friendly font',
  'Underline links', 'Logout', 'Path Market', 'Today', 'Calendar', 'Compare', 'Pit Stop', 'Stats', 'Tools',
  'Home', 'Welcome', 'Complete', 'Completed', 'In progress', 'Not started', 'Locked', 'Unlocked', 'Add task',
  'Edit task', 'Delete task', 'Mark complete', 'Add to calendar', 'View details', 'Your progress', 'Your journey',
  'Keep going', 'Well done', 'All done', 'Almost there', 'Nice progress', 'No tasks yet', 'Loading', 'Error',
  'Try again', 'Save changes', 'Confirm', 'Yes', 'No', 'Widget size', 'Accent color', 'Small', 'Medium', 'Large',
]

const guide = starterKit('anywhere')
assert.equal(guide.scope, 'worldwide')
assert.equal(guide.steps.length, 6)
const worldwide = [kitScopeLabel(guide), guide.title, guide.forWhom, guide.summary, ...guide.steps.flatMap(s => [s.title, s.body])]
const controls = [
  'Or message someone you trust', 'A message to someone you trust', 'Use these words or change them.',
  'Text it', 'Email it', 'Copy it', 'Copied.', 'Can we talk?', 'Racial background', 'Get help right now',
  'No automatic days off', 'Days off for nonessential suggestions', 'Dec 25 and Jan 1', 'Selected Ontario holidays',
  'For immediate danger, contact local emergency services.', 'These words were translated by AI. Tell us if something reads wrong.',
  'Your goals and next steps', 'Visit your island', 'Edit setup answers', 'Your next step', 'Make my plan',
  'How’s your energy?', 'Not today', 'Start task', 'This week’s tasks', 'Today’s tasks', 'Reopen task', 'I’ve done it',
  'Move your companion. Drag, or use the arrow keys', 'Tasks completed', 'Island garden', 'You did it!',
  'Task saved. Your island garden grew.', 'Schedule a task', 'Undo calendar change', 'Redo calendar change',
  '📷 Add from photo', 'Monthly calendar', 'Review flexible task times', 'Apply timing', 'Weather settings',
  'Timing saved. Choose Automatic to go back to suggestions.', '3D isn’t available. All six crew members are here.',
  'Use the crew buttons to chat and manage your plan.', '(opens in a new tab)',
  ...['day', 'week', 'month'].map(period => `Change the ${period}`),
  'Crew', 'Planning actions', 'Choose a robot', 'Talk with the crew', 'Close conversation', 'Private journal note',
  'Save private note', 'Reflect on my latest entry', 'Use a local suggestion instead', 'Check off tasks', 'Send',
  'Race view', 'Route shape', 'By area', 'Stepping Stones', 'Explore the island', 'Zoom in (+)', 'Change goals, dreams or obstacles',
  'I did this', 'Not done after all', 'Add another goal', 'Quick note to self', 'New journal entry',
  ...['your path', 'this goal', 'this milestone', 'this task', 'today', 'this entry', 'things with your people', 'this'].map(s => `How did ${s} go?`),
  'Write your thoughts here...', 'How much did you complete?', 'Import past journal entries', 'Save note',
  'Create your free account', 'Sign up with Google', 'Date of birth', 'What should we call you?', 'Show password',
  'Required fields', 'Confirm your age', 'Continue to setup', 'By continuing you agree to the',
  'You need to be at least 18 to create your own account. We use your date of birth to check your age.',
  'What’s the most you’d consider paying for Hurtle each month (USD)?',
  'Optional research only. No charge, subscription or change to your access.', 'Prefer not to answer', 'I wouldn’t pay',
  'I agree to save this answer with my account for pricing research. I can delete it in Settings.',
  'Your pricing research answer', 'No answer on file.', 'Delete my answer', 'Answer deleted.',
  'Hide passwords', 'At least 8 characters', 'The two passwords don’t match yet.', 'Your profile', 'Display name',
  'Change email address', 'Change password', 'Upload a photo', 'Photo saved.', 'Discoverable', 'Complete your profile',
  'Profile questions answered', 'Pause my account', 'Keep my account', 'Delete my account for good',
  ...PROFILE_ITEMS.map(item => item.title), 'All starter kits', 'Step by step', 'Back to your Path',
  'General information, not medical or legal advice.', 'Confirm details directly with the organisation.',
]

// Some words genuinely have the same spelling as English in these samples.
const sameSpelling = new Set(['fr:Journal', 'es:Error', 'es:No', 'it:No'])
function checkLabel(lang, english) {
  const actual = translatePhrase(lang, english)
  const label = `${lang}:${english}`
  assert.equal(typeof actual, 'string', label)
  assert.ok(actual.trim(), label)
  if (lang === 'en' || sameSpelling.has(label)) assert.equal(actual, english, label)
  else assert.notEqual(actual, english, label)
  assert.doesNotMatch(actual, /\{name\}|\$[12]/, label)
  return actual
}

// Pin representative results to the correct locale, not just to any non-English column.
assert.deepEqual(locales.map(l => translate(l, 'nav.feedback')),
  ['Feedback', 'Comentarios', 'Commentaires', '反馈', 'Rückmeldung', 'Commenti', 'Comentários'])
assert.deepEqual(locales.map(l => translate(l, 'nav.tasks')),
  ['Tasks', 'Tareas', 'Tâches', '任务', 'Aufgaben', 'Attività', 'Tarefas'])
assert.deepEqual(locales.map(l => translatePhrase(l, 'Calendar')),
  ['Calendar', 'Calendario', 'Calendrier', '日历', 'Kalender', 'Calendario', 'Calendário'])
assert.deepEqual(locales.map(l => translatePhrase(l, 'Step 2 of 13')),
  ['Step 2 of 13', 'Paso 2 de 13', 'Étape 2 sur 13', '第 2 步，共 13 步', 'Schritt 2 von 13', 'Passo 2 di 13', 'Passo 2 de 13'])
assert.deepEqual(locales.map(l => translatePhrase(l, 'You did it!')),
  ['You did it!', '¡Lo lograste!', 'Vous avez réussi\u00a0!', '你做到了！', 'Du hast es geschafft!', 'Ce l’hai fatta!', 'Você conseguiu!'])

const odd = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', '', '   ', null, undefined, 0, false, {}]
const numbered = [
  'Goal 2', 'Area for goal 3', 'Take out goal 10', 'Dreams, 1', 'Obstacles, 5', 'Remove dreams 2', 'Remove obstacles 3',
  'Goals (10)', 'Step 3 of 12', 'Go to my step (4)', 'Open step 7', 'Step 21 done.', 'Step 3 is next', '2 of 8 steps',
  'This week: 0 of 9 steps', 'Your plan: 4 of 13 steps', '2 of 7 tasks done', '6 of 6 done',
  `See all ${PROFILE_ITEMS.length}`, `See all ${PROFILE_ITEMS.length} questions`,
  'Flexible tasks · from 09:00', 'Automatic (14:00)',
]

for (const lang of locales) {
  assert.equal(isTranslated(lang), true)
  for (const [section, entries] of Object.entries(messages)) {
    for (const [id, english] of Object.entries(entries)) {
      const key = `${section}.${id}`
      assert.equal(translate(lang, key), checkLabel(lang, english), `${lang}:${key}`)
    }
  }
  for (const label of [...originalLabels, ...controls, ...worldwide]) checkLabel(lang, label)
  assert.equal(translatePhrase(lang, guide.steps[0].body).match(/___/g)?.length, 2)
  for (const label of ['Type DELETE to confirm', 'Type DELETE, in capital letters, to confirm.']) {
    assert.match(checkLabel(lang, label), /\bDELETE\b/)
  }

  const lead = translatePhrase(lang, 'You did it! ')
  const detail = translatePhrase(lang, 'Task saved. Your island garden grew.')
  assert.equal(lead, `${translatePhrase(lang, 'You did it!')} `)
  assert.equal(lead + detail, checkLabel(lang, 'You did it! Task saved. Your island garden grew.'))
  for (const { name, job } of team) {
    assert.equal(translatePhrase(lang, name), name)
    assert.equal(translatePhrase(lang, `${name} · ${job}`), `${name} · ${checkLabel(lang, job)}`)
    for (const text of [
      `Ask ${name}`, `Ask ${name}…`, `Message ${name}`, `${name} conversation`, `${name} is thinking…`,
      `Chat with ${name} and the crew`, `Talk to ${name}`, `Chat with ${name}`, `${name} planning settings`, `${name}’s power level`,
    ]) assert.ok(checkLabel(lang, text).includes(name), `${lang}:${text}`)
  }
  for (const label of numbered) {
    assert.deepEqual(checkLabel(lang, label).match(/\d+/g), label.match(/\d+/g), `${lang}:${label}`)
  }

  const padded = '\t THIS   week\'s\ntasks  '
  assert.equal(translatePhrase(lang, padded), lang === 'en' ? padded : `\t ${translatePhrase(lang, 'This week’s tasks')}  `)
  assert.equal(translatePhrase(lang, 'Loading…'), lang === 'en' ? 'Loading…' : translate(lang, 'common.loading'))
  assert.equal(translatePhrase(lang, 'Ask Scout...'), lang === 'en' ? 'Ask Scout...' : translatePhrase(lang, 'Ask Scout…'))
  assert.equal(translate(lang, 'nav.unknown'), 'nav.unknown')
  for (const value of odd) assert.equal(translate(lang, value), value)
  for (const text of [
    ...odd, ' \n  Something   else…  ', 'Your profile: Alex', 'Ask Alex…', 'Message me', 'Chat with Alex and the crew',
    'Discuss Step 1 of 2', 'Step 1 of 2: personal notes', 'Goal 2 is mine', 'Goal 2.5', 'Your plan: 2 of 5 personal steps',
    'Flexible tasks · from 25:08', 'Automatic (10:64)', 'Open step one', 'Done: read my notes', 'you@example.com',
  ]) assert.equal(translatePhrase(lang, text), text)
}

for (const lang of [...disabled, 'xx', 'es-MX', ...odd]) {
  assert.equal(isTranslated(lang), false)
  assert.equal(translate(lang, 'nav.settings'), 'Settings')
  assert.equal(translate(lang, 'nav.unknown'), 'nav.unknown')
  for (const label of [' Settings ', 'Ask Architect…', 'Step 2 of 3', guide.title]) assert.equal(translatePhrase(lang, label), label)
}