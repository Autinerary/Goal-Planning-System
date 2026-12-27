// ============================================================================
// Hierarchical "Conditions" filter for the resources Filter panel.
// This is intentionally a separate tree from the existing barriers data, so
// it does not depend on user_barriers being seeded — it's a static taxonomy
// the resource browser can filter against.
//
// Encoding scheme used on the wire:
//   "autism"              -> condition only
//   "autism:level_2"      -> condition + sub-option
//
// A user can select multiple conditions and (optionally) one sub-option per
// condition. Both forms are matched against resource tags / barrier_scores in
// the search API.
// ============================================================================

export interface ConditionSubOption {
  id: string
  label: string
}

export interface ConditionLeaf {
  id: string
  label: string
  // optional dropdown of sub-options (e.g. Autism -> Level 1 / 2 / 3)
  subOptions?: ConditionSubOption[]
}

export interface ConditionGroup {
  id: string
  label: string
  /**
   * Plain words under a clinical name (Riipen Labs, Group 17: "Cluster A,
   * Cluster B, and Cluster C ... clinical shorthand most users will not
   * recognize"; "keep the clinical terms visible but pair them with plain
   * language"). The same words as the app's (frontend/lib/diagnostic-profile.ts).
   */
  hint?: string
  // either a flat list of leaves, or nested groups (used for personality clusters)
  conditions?: ConditionLeaf[]
  groups?: ConditionGroup[]
}

export const CONDITION_GROUPS: ConditionGroup[] = [
  {
    id: 'neurodevelopmental',
    label: 'Neurodevelopmental Conditions',
    conditions: [
      {
        id: 'autism',
        label: 'Autism',
        subOptions: [
          { id: 'level_1', label: 'Level 1' },
          { id: 'level_2', label: 'Level 2' },
          { id: 'level_3', label: 'Level 3' },
        ],
      },
      {
        id: 'adhd',
        label: 'ADHD',
        subOptions: [
          { id: 'inattentive', label: 'Inattentive' },
          { id: 'hyperactive', label: 'Hyperactive-Impulsive' },
          { id: 'combined', label: 'Combined' },
        ],
      },
      {
        id: 'specific_learning_disabilities',
        label: 'Specific Learning Disabilities',
      },
      { id: 'dyslexia', label: 'Dyslexia' },
      {
        id: 'motor_vocal_differences',
        label: 'Motor & Vocal Differences',
      },
      { id: 'tourette', label: 'Tourette' },
    ],
  },
  {
    // Odosa: "we have to pick up famous combined categories (ex. AuDHD)", and
    // the team's notes, October 2026: "Search for other famous combined
    // categories like AuDHD". Names people use for two conditions together,
    // and search for by name: selecting the parts separately does not find
    // what is written about the combination. Each is checked against at
    // least two health, education or national organisations' pages
    // (.qa-local/services3/drafts/combined_norms.json, 20 October 2026).
    id: 'combined',
    label: 'Combined',
    hint: 'The first three choices require all the listed needs together. These are search filters, not diagnoses.',
    conditions: [
      { id: 'black_neuro_students', label: 'Black neurodivergent students' },
      { id: 'adhd_affordability', label: 'ADHD + cost support' },
      { id: 'student_language', label: 'Students + language access' },
      { id: 'audhd', label: 'AuDHD (Autism + ADHD)' },
      { id: 'twice_exceptional', label: 'Twice-exceptional, 2e (Gifted + a learning disability, ADHD or autism)' },
      { id: 'dual_diagnosis', label: 'Dual diagnosis (Developmental disability + mental health condition)' },
      { id: 'ds_asd', label: 'DS-ASD (Down syndrome + autism)' },
      { id: 'deafblindness', label: 'Deafblindness (Hearing loss + vision loss)' },
      { id: 'concurrent_disorders', label: 'Concurrent disorders (Mental health + substance use)' },
    ],
  },
  {
    id: 'mental_health',
    label: 'Mental Health Conditions',
    conditions: [
      { id: 'anxiety', label: 'Anxiety' },
      { id: 'ocd', label: 'OCD' },
    ],
  },
  {
    id: 'personality_disorders',
    label: 'Personality Disorders',
    groups: [
      {
        id: 'cluster_a',
        label: 'Cluster A',
        hint: 'Unusual or withdrawn patterns: distrust of others, keeping to yourself, unusual beliefs',
        conditions: [
          { id: 'paranoid_pd', label: 'Paranoid' },
          { id: 'schizoid_pd', label: 'Schizoid' },
          { id: 'schizotypal_pd', label: 'Schizotypal' },
        ],
      },
      {
        id: 'cluster_b',
        label: 'Cluster B',
        hint: 'Intense or changeable patterns: strong emotions, up-and-down relationships, acting quickly',
        conditions: [
          { id: 'antisocial_pd', label: 'Antisocial' },
          { id: 'borderline_pd', label: 'Borderline' },
          { id: 'histrionic_pd', label: 'Histrionic' },
          { id: 'narcissistic_pd', label: 'Narcissistic' },
        ],
      },
      {
        id: 'cluster_c',
        label: 'Cluster C',
        hint: 'Anxious or fearful patterns: avoiding things, relying on others, perfectionism',
        conditions: [
          { id: 'avoidant_pd', label: 'Avoidant' },
          { id: 'dependent_pd', label: 'Dependent' },
          { id: 'ocpd', label: 'OCPD' },
        ],
      },
    ],
  },
  {
    id: 'genetic_variations',
    label: 'Genetic Variations',
    conditions: [
      { id: 'down_syndrome', label: 'Down Syndrome' },
    ],
  },
]

/**
 * The words a place's own text uses for each condition, for the search's
 * text match (feedback, 31 August: "No resources after specific learning
 * disabilities"). A condition's id never appears in text
 * ("specific_learning_disabilities"), and an underscore is a wildcard in the
 * database's LIKE, so the ids alone found almost nothing. Lowercase; a
 * leading space keeps a short word from matching inside another ("ocd").
 */
const CONDITION_STEMS: Record<string, string[]> = {
  autism: ['autis', 'asperger'],
  adhd: ['adhd', 'attention deficit'],
  audhd: ['audhd', 'autism and adhd', 'adhd and autism'],
  // The combined names (above), as the organisations that use them write them.
  twice_exceptional: ['twice-exceptional', 'twice exceptional', '2e learner', '2e student', '2e child', '2e kid', 'dual exceptional', 'gifted students with learning disab', 'gifted with learning disab', 'gifted and learning disab'],
  // In the United States "dual diagnosis" also means mental illness with
  // substance use, so this finds some addiction services too.
  dual_diagnosis: ['dual diagnosis', 'dual diagnoses', 'dually diagnosed', 'dually-diagnosed', 'developmental disability and mental health', 'developmental disabilities and mental health', 'intellectual disability and mental health', 'intellectual disabilities and mental health'],
  ds_asd: ['ds-asd', 'ds+asd', 'ds/asd', 'down syndrome and autism', 'down syndrome with autism', 'down syndrome and asd', 'autism and down syndrome'],
  deafblindness: ['deafblind', 'deaf-blind', 'deaf blind', 'dual sensory', 'combined hearing and vision', 'combined vision and hearing', 'intervenor service'],
  concurrent_disorders: ['concurrent disorder', 'concurrent mental health and substance', 'concurrent mental health and addiction', 'co-occurring mental health and substance', 'co-occurring substance use and mental', 'dual disorder'],
  specific_learning_disabilities: ['learning disab', 'learning disorder', 'learning difference', 'dyscalculia', 'dysgraphia', 'dyslex'],
  dyslexia: ['dyslex', 'reading disab', 'reading disorder'],
  motor_vocal_differences: ['tourette', 'tic disorder', 'stutter', 'stammer', 'dyspraxia', 'developmental coordination', 'apraxia'],
  tourette: ['tourette', 'tic disorder'],
  anxiety: ['anxiet', 'anxious', 'panic disorder'],
  ocd: ['obsessive compulsive', 'obsessive-compulsive', ' ocd'],
  paranoid_pd: ['paranoid personality', 'personality disorder'],
  schizoid_pd: ['schizoid', 'personality disorder'],
  schizotypal_pd: ['schizotyp', 'personality disorder'],
  antisocial_pd: ['antisocial personality', 'personality disorder'],
  borderline_pd: ['borderline personality', 'dialectical behav', 'personality disorder'],
  histrionic_pd: ['histrionic', 'personality disorder'],
  narcissistic_pd: ['narcissis', 'personality disorder'],
  avoidant_pd: ['avoidant personality', 'personality disorder'],
  dependent_pd: ['dependent personality', 'personality disorder'],
  ocpd: ['obsessive compulsive personality', 'ocpd', 'personality disorder'],
  down_syndrome: ['down syndrome', 'down’s syndrome', "down's syndrome", 'trisomy 21'],
}

/** The words a condition is found by in a place's text; its label's words when it has none listed. */
export function conditionStems(id: string): string[] {
  return CONDITION_STEMS[id] || [String(findCondition(id)?.label || id.replace(/_/g, ' ')).toLowerCase()]
}

/**
 * Encode a condition + optional sub-option into the URL/state form.
 * Examples: encode('autism') === 'autism'
 *           encode('autism', 'level_2') === 'autism:level_2'
 */
export function encodeCondition(conditionId: string, subOptionId?: string | null): string {
  return subOptionId ? `${conditionId}:${subOptionId}` : conditionId
}

export function decodeCondition(token: string): { id: string; sub?: string } {
  const idx = token.indexOf(':')
  if (idx === -1) return { id: token }
  return { id: token.slice(0, idx), sub: token.slice(idx + 1) }
}

/**
 * Find a condition leaf by id across the whole taxonomy (so we can look up
 * its label / sub-options from a token).
 */
export function findCondition(id: string): ConditionLeaf | undefined {
  for (const group of CONDITION_GROUPS) {
    if (group.conditions) {
      const found = group.conditions.find((c) => c.id === id)
      if (found) return found
    }
    if (group.groups) {
      for (const subGroup of group.groups) {
        if (subGroup.conditions) {
          const found = subGroup.conditions.find((c) => c.id === id)
          if (found) return found
        }
      }
    }
  }
  return undefined
}

/**
 * Convert a single condition token into a list of strings the search backend
 * can match against (resource tags, barrier_scores keys, etc.). Includes the
 * condition id, the sub-option id, and a combined id so the matcher has the
 * widest possible surface area.
 */
export function conditionTokenToMatchKeys(token: string): string[] {
  const { id, sub } = decodeCondition(token)
  const keys = [id]
  if (sub) {
    keys.push(sub)
    keys.push(`${id}_${sub}`)
  }
  return keys
}
