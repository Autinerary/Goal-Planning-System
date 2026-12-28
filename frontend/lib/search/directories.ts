import type { Need } from './support'

/** Another organisation's own directory, phone line or online group, for when
 * ResourceHub has nothing that fits. Links only: we don't copy their listings,
 * and they aren't partners. Each address was opened and read on `checked`.
 * Left out on purpose: sites with spam or paid placement at the top, ones that
 * sell cures, and lists nobody checks. */
export interface Directory {
  name: string
  url: string
  /** What someone finds there, in plain words. */
  note: string
  kind: 'directory' | 'line' | 'group'
  /** The kinds of help it lists. None: many kinds. */
  finds?: Need[]
  /** A kind of place it lists as well, that isn't a need (lib/search/kinds.ts). */
  also?: string
  /** Who it is for, or what people can filter by. With `finds`, none means anyone. */
  for?: Need[]
  /** Made for some people only: shown when they asked for one from each list. */
  only?: Need[][]
  /** For anybody who can't pay: among the ones shown whenever it fits, whoever the others are made for. */
  always?: true
  /** A large list for everyone: first for a plain request, after the ones made for who someone is. */
  wide?: true
  /** It can be searched by language, or answers in several. */
  speaks?: true
  /** Country codes, or none when people anywhere can use it. */
  countries?: string[]
  /** The province it is limited to. */
  region?: string
}

export const checked = '2026-12-27'

const roots: Need[] = ['black', 'indigenous', 'south_asian', 'asian', 'latin', 'arab']
const brains: Need[] = ['neuro', 'adhd', 'autism']
const queer: Need[] = ['lgbtq', 'trans']
const price: Need[] = ['cost', 'free']
const adhd: Need[] = ['adhd', 'neuro']
const autism: Need[] = ['autism', 'neuro']
const family: Need[] = ['caregiver', 'child']

// The same site in each country. Not every country's version has every filter.
const psychologyToday = (address: string, filters: Need[], can: string, countries: string[]): Directory[] => countries.map((c) => ({
  name: 'Psychology Today', url: address.replace('*', c), note: `A large list of therapists. You can filter by ${can}.`,
  kind: 'directory', finds: ['therapy'], for: filters, speaks: true, wide: true, countries: [c.split('/')[0].replace(/^en-/, '').toUpperCase()],
}))
const beliefs: Need[] = ['muslim', 'jewish']

export const DIRECTORIES: Directory[] = [
  // Canada
  { name: 'Healing in Colour', url: 'https://healingincolour.com/therapist-directory/', kind: 'directory', finds: ['therapy'], for: [...roots, ...queer, ...brains, ...price], only: [roots], speaks: true, countries: ['CA'],
    note: 'Therapists in Canada who are Black, Indigenous or people of colour. You can filter by language, province and lower price.' },
  { name: 'Black Therapist List', url: 'https://www.blacktherapistlist.com/find-a-therapist', kind: 'directory', finds: ['therapy'], for: ['black', 'adhd', 'autism'], only: [['black']], countries: ['CA', 'US'],
    note: 'Black therapists in Canada and the US. You can filter by ADHD or autism.' },
  { name: 'Therapy for Black Girls', url: 'https://providers.therapyforblackgirls.com/', kind: 'directory', finds: ['therapy'], for: ['black', 'women'], only: [['black']], countries: ['US', 'CA'],
    note: 'Therapists for Black women and girls, in person or online.' },
  { name: 'Affordable Therapy Network', url: 'https://affordabletherapynetwork.com/online-therapists/', kind: 'directory', finds: ['therapy'], for: [...price, 'newcomer', 'black', 'indigenous', ...queer, 'neuro', 'adhd'], speaks: true, countries: ['CA'],
    note: 'Therapists in Canada with low or sliding-scale prices.' },
  { name: 'Find a Health Center', url: 'https://findahealthcenter.hrsa.gov/', kind: 'directory', finds: ['doctor', 'therapy'], also: 'dentist', for: price, only: [price], always: true, countries: ['US', 'PR', 'GU', 'VI', 'AS', 'MP'],
    note: 'Clinics across the US with fees based on income, from the US government. Search by city, state or ZIP code.' },
  { name: 'Open Path Collective', url: 'https://openpathcollective.org/find-a-therapist/', kind: 'directory', finds: ['therapy'], for: price, only: [price], speaks: true, countries: ['CA', 'US'],
    note: 'Lower-price therapy. You pay once to join: CA$89, or US$65 in the US.' },
  { name: 'IMANA Muslim mental health directory', url: 'https://imana.org/mental-health/directory/', kind: 'directory', finds: ['therapy'], for: ['muslim', 'cost'], only: [['muslim']], speaks: true, countries: ['CA', 'US'],
    note: 'Muslim mental health professionals, listed by place, with the languages they speak.' },
  { name: 'Naseeha Mental Health', url: 'https://www.naseeha.org/helpline-textline', kind: 'line', for: ['muslim', ...price], only: [['muslim']], speaks: true, countries: ['CA'],
    note: 'Free support from other Muslims by phone, text or chat, in several languages. Call 1-866-627-3342.' },
  { name: 'Asian Mental Health Collective', url: 'https://www.asianmhc.org/therapists/', kind: 'directory', finds: ['therapy'], for: ['asian', 'south_asian', 'cost'], only: [['asian', 'south_asian']], speaks: true, countries: ['CA', 'US'],
    note: 'Asian therapists in Canada and the US. You can filter by language and lower price.' },
  { name: 'LGBTQ+ Healthcare Directory', url: 'https://lgbtqhealthcaredirectory.org/directory', kind: 'directory', finds: ['doctor', 'therapy'], for: queer, only: [queer], countries: ['CA', 'US'],
    note: 'LGBTQ+ friendly doctors and therapists in Canada and the US.' },
  { name: 'Hope for Wellness', url: 'https://www.hopeforwellness.ca/', kind: 'line', for: ['indigenous'], only: [['indigenous']], countries: ['CA'],
    note: 'Phone and chat support for Indigenous people across Canada, day and night. Call 1-855-242-3310.' },
  { name: 'Newcomer services from the Government of Canada', url: 'https://ircc.canada.ca/english/newcomers/services/index.asp', kind: 'directory', for: ['newcomer', 'language'], only: [['newcomer']], countries: ['CA'],
    note: 'Free settlement services near you. It depends on your immigration status.' },
  { name: 'AIDE Canada', url: 'https://aidecanada.ca/resources/locate/asset-maps', kind: 'directory', for: ['autism', 'neuro', 'intellectual', ...family], only: [[...autism, 'intellectual']], countries: ['CA'],
    note: 'Autism and intellectual disability programs and services. Choose your province to see them.' },
  { name: 'Able Canada', url: 'https://ablecanada.ca/organizations', kind: 'directory', for: [...brains, 'learning', 'dyslexia', 'newcomer', 'mobility'], countries: ['CA'],
    note: 'Disability organizations across Canada, by province and condition.' },
  { name: '211 Ontario', url: 'https://on.211.ca/', kind: 'directory', speaks: true, countries: ['CA'], region: 'on',
    note: 'Community, health and government services in Ontario. You can call 2-1-1 too, in many languages.' },
  { name: '211 Canada', url: 'https://211.ca/', kind: 'directory', speaks: true, countries: ['CA'],
    note: 'Takes you to your province’s 211 line for community, health and government services.' },
  { name: 'Rainbow Health Ontario', url: 'https://www.rainbowhealthontario.ca/2slgbtq-health/service-provider-directory/', kind: 'directory', finds: ['doctor', 'therapy', 'group'], for: queer, only: [queer], speaks: true, countries: ['CA'], region: 'on',
    note: 'Doctors, therapists and other services in Ontario that welcome 2SLGBTQ+ people.' },
  { name: 'Ontario’s list of doctors (CPSO)', url: 'https://register.cpso.on.ca/Advanced-Search01/', kind: 'directory', finds: ['doctor'], speaks: true, countries: ['CA'], region: 'on',
    note: 'Every doctor in Ontario, by language and city. It doesn’t say who is taking new patients.' },
  { name: 'Health Care Connect', url: 'https://www.ontario.ca/page/health-care-connect-find-family-doctor-or-nurse-practitioner', kind: 'directory', finds: ['doctor'], countries: ['CA'], region: 'on',
    note: 'Ontario looks for a family doctor or nurse practitioner for you. You need an Ontario health card.' },
  { name: 'British Columbia’s list of doctors (CPSBC)', url: 'https://www.cpsbc.ca/directory', kind: 'directory', finds: ['doctor'], speaks: true, countries: ['CA'], region: 'bc',
    note: 'Every doctor in British Columbia, by language and city.' },
  { name: 'Alberta Find a Provider', url: 'https://albertafindaprovider.ca/', kind: 'directory', finds: ['doctor'], speaks: true, countries: ['CA'], region: 'ab',
    note: 'Alberta clinics and doctors who are taking patients, by place and language.' },
  { name: 'Quebec Family Doctor Finder', url: 'https://www.quebec.ca/en/health/finding-a-resource/quebec-family-doctor-finder', kind: 'directory', finds: ['doctor'], countries: ['CA'], region: 'qc',
    note: 'Quebec’s waiting list for a family doctor. You need a Quebec health card.' },

  // Several countries
  { name: 'Inclusive Therapists', url: 'https://www.inclusivetherapists.com/', kind: 'directory', finds: ['therapy'], for: ['black', 'indigenous', ...queer, 'neuro', 'cost'], speaks: true,
    countries: ['CA', 'US', 'AR', 'AU', 'FR', 'IE', 'IT', 'MX', 'PH', 'PT', 'PR', 'ES', 'TW', 'TH', 'GB'],
    note: 'Therapists who understand your culture and identity. You can filter by language, lower price and online.' },
  { name: 'South Asian Therapists', url: 'https://southasiantherapists.org/find-a-therapist/', kind: 'directory', finds: ['therapy'], for: ['south_asian'], only: [['south_asian']], speaks: true,
    countries: ['CA', 'US', 'GB', 'IN', 'AU', 'IE', 'DE', 'NL', 'AE', 'PK', 'LK', 'SG', 'MY', 'VN'],
    note: 'South Asian therapists in 14 countries. You can filter by language.' },
  { name: 'Ruh Care', url: 'https://www.ruhcare.com/therapists', kind: 'directory', finds: ['therapy'], for: ['muslim', 'adhd', 'autism'], only: [['muslim']], speaks: true, countries: ['CA', 'US', 'GB', 'IE', 'AU', 'SA'],
    note: 'One company’s own Muslim therapists, online. You can filter by language, ADHD or autism.' },
  ...psychologyToday('https://www.psychologytoday.com/*/therapists', [...roots, ...beliefs, ...queer, ...brains, ...price], 'language, ethnicity, faith, price, ADHD or autism', ['ca', 'us']),
  ...psychologyToday('https://www.psychologytoday.com/*/counselling', [...roots, ...beliefs, ...queer, ...brains, ...price], 'language, ethnicity, faith, price, ADHD or autism', ['gb', 'ie', 'au', 'nz']),
  ...psychologyToday('https://www.psychologytoday.com/*/counselling', [...beliefs, ...queer, ...brains, ...price], 'language, faith, price, ADHD or autism', ['za']),
  ...psychologyToday('https://www.psychologytoday.com/*/counselling', [...brains, ...price], 'language, price, ADHD or autism', ['hk', 'sg']),
  ...psychologyToday('https://www.psychologytoday.com/*/therapists', [...beliefs, ...queer, ...brains, ...price], 'language, faith, price, ADHD or autism', ['en-at', 'en-be', 'en-dk', 'en-se', 'en-ch']),
  ...psychologyToday('https://www.psychologytoday.com/*/psychologues', [...queer, ...price], 'language, price or online. It is in French', ['fr']),
  ...psychologyToday('https://www.psicologiahoy.com/*/psicologos', [...beliefs, ...queer, ...brains, ...price], 'language, price, ADHD or autism. It is in Spanish', ['ar', 'cl', 'co', 'cr', 'gt', 'mx', 'pa', 'pe', 'pr', 'uy']),
  ...psychologyToday('https://www.psicologiahoy.com/*/psicologos-psicoterapeutas', [...beliefs, ...queer, ...brains, ...price], 'language, price, ADHD or autism. It is in Spanish', ['es']),

  // One country
  { name: 'findhelp', url: 'https://www.findhelp.org/find-social-services', kind: 'directory', countries: ['US'],
    note: 'Free and lower-cost help in the US, such as food, housing and health. Search by ZIP code.' },
  { name: 'Latinx Therapy', url: 'https://latinxtherapy.com/therapists/', kind: 'directory', finds: ['therapy'], for: ['latin'], only: [['latin']], speaks: true, countries: ['US'],
    note: 'Latinx therapists in the US. Many speak Spanish.' },
  { name: 'The Neurodiversity Directory', url: 'https://neurodiversity.directory/listings/', kind: 'directory', for: brains, only: [brains], countries: ['GB'],
    note: 'Coaches, assessors, counsellors and groups for neurodivergent people, mostly in the UK.' },
  { name: 'Autism Central', url: 'https://www.autismcentral.nhs.uk/directory', kind: 'directory', for: ['autism', ...family], only: [autism], countries: ['GB'],
    note: 'Autism services and organizations across the UK and near you, from the NHS.' },
  { name: 'ADHD Ireland’s clinician lists', url: 'https://adhdireland.ie/adhd-irelands-list-of-clinicians/', kind: 'directory', finds: ['doctor', 'therapy', 'occupational'], for: ['adhd', 'child'], only: [adhd], countries: ['IE'],
    note: 'Clinicians, coaches and occupational therapists for ADHD in Ireland. ADHD Ireland doesn’t vet them.' },
  { name: 'Autism support in Ireland (HSE)', url: 'https://www2.hse.ie/conditions/autism/assessment-and-support/where-to-get-support/', kind: 'directory', for: ['autism', ...family], only: [autism], countries: ['IE'],
    note: 'National autism organizations in Ireland, from the health service.' },
  { name: 'Healthpoint', url: 'https://www.healthpoint.co.nz/community-health-and-social-services/disability-support-services/', kind: 'directory', for: ['neuro', 'autism', 'indigenous', 'intellectual', 'mobility'], speaks: true, countries: ['NZ'],
    note: 'Disability support services across New Zealand, by region and language.' },
  { name: 'Clickability', url: 'https://clickability.com.au/search', kind: 'directory', for: ['neuro', 'autism', 'indigenous', 'lgbtq', 'mobility', 'intellectual'], speaks: true, countries: ['AU'],
    note: 'Disability services in Australia, with reviews from people who use them.' },
  { name: 'Enabling Guide', url: 'https://www.enablingguide.sg/services-listing', kind: 'directory', for: ['autism', 'intellectual', 'mobility', ...family], countries: ['SG'],
    note: 'Singapore’s government guide to disability services.' },
  { name: 'The Neuroverse', url: 'https://theneuroverse.co.za/search-listings/', kind: 'directory', for: brains, only: [brains], countries: ['ZA'],
    note: 'Professionals and services in South Africa who respect neurodivergent people.' },
  { name: 'PataMaps', url: 'https://patamaps.com/directory', kind: 'directory', for: [...brains, 'dyslexia', ...family, 'mobility'], countries: ['KE'],
    note: 'Disability, therapy and support services in Kenya, by county.' },
  { name: 'Lagos MiND providers', url: 'https://lagosmind.org/providers', kind: 'directory', finds: ['therapy'], for: price, countries: ['NG'],
    note: 'Mental health providers in Nigeria, mostly in Lagos. You can filter by cost, including free.' },
  { name: 'Lagos Lifeline', url: 'https://lagosmind.org/lagos-lifeline', kind: 'line', finds: ['therapy'], countries: ['NG'],
    note: 'Free mental health support for all of Nigeria, day and night. Call 070 0000 6463 or WhatsApp 090 9000 6463.' },
  { name: 'Pakistan Mental Health Coalition', url: 'https://pakmh.com/service-providers/', kind: 'directory', finds: ['therapy'], for: price, countries: ['PK'],
    note: 'Psychologists, psychiatrists and counsellors in Pakistan. You can filter by budget and city.' },
  { name: 'Taskeen', url: 'https://taskeen.org/seek-help/', kind: 'line', finds: ['therapy'], countries: ['PK'],
    note: 'Free mental health support by phone in Pakistan, Monday to Saturday. Call 0316 8275336.' },
  { name: 'Nayi Disha', url: 'https://nayi-disha.org/services/', kind: 'directory', for: [...brains, 'intellectual', ...family], countries: ['IN'],
    note: 'Therapists, special educators and schools for disabled children in India, by city.' },
  { name: 'Sakhi helpline', url: 'https://nayi-disha.org/programmes/sakhi-helpline/', kind: 'line', for: [...family, ...brains], only: [family], speaks: true, countries: ['IN'],
    note: 'Free help for parents and caregivers in India, in five languages. Call 844-844-8996, Monday to Saturday.' },
  { name: 'Centres for people of determination', url: 'https://u.ae/en/information-and-services/education/education-for-people-with-special-needs', kind: 'directory', for: ['autism', 'intellectual', ...family, 'student'], countries: ['AE'],
    note: 'Government and licensed disability centres in the UAE, by emirate.' },
  { name: 'Saudi ADHD Society', url: 'https://adhd.org.sa/program/%D8%A8%D8%B1%D9%86%D8%A7%D9%85%D8%AC-%D8%A7%D9%84%D8%AF%D8%B9%D9%85-%D9%88%D8%A7%D9%84%D8%B9%D9%84%D8%A7%D8%AC/', kind: 'directory', finds: ['doctor', 'therapy'], for: ['adhd'], only: [adhd], countries: ['SA'],
    note: 'The society’s own ADHD diagnosis, medicine and therapy program. In Arabic.' },
  { name: 'AuSome PH', url: 'https://ausome.ph/', kind: 'directory', for: ['autism', ...family], only: [autism], countries: ['PH'],
    note: 'Autism and therapy services for families in the Philippines.' },
  { name: 'Familienratgeber', url: 'https://www.familienratgeber.de/adressen-vor-ort', kind: 'directory', for: ['autism', 'intellectual', 'mobility', ...family], countries: ['DE'],
    note: 'Disability advice and services near you in Germany. In German.' },
  { name: 'Annuaire Autisme', url: 'https://annuaire.autismeinfoservice.fr/', kind: 'directory', for: ['autism', 'neuro', ...family], only: [autism], countries: ['FR'],
    note: 'Autism professionals, associations and diagnosis centres in France. In French.' },
  { name: 'Mon Parcours Handicap', url: 'https://www.monparcourshandicap.gouv.fr/annuaire', kind: 'directory', for: ['mobility', 'intellectual', 'student', 'caregiver', 'autism'], countries: ['FR'],
    note: 'The French government’s list of disability contacts near you. In French.' },
  { name: 'Mapa da Saúde Mental', url: 'https://mapasaudemental.com.br/sobre-o-mapa/', kind: 'directory', finds: ['therapy', 'group'], for: [...price, 'women', 'lgbtq'], countries: ['BR'],
    note: 'Free and lower-price mental health services in Brazil. In Portuguese.' },
  { name: 'Caminhos do Autismo', url: 'https://caminhosautismo.com/profissionais/todos/', kind: 'directory', finds: ['doctor', 'therapy', 'speech', 'occupational'], for: [...brains, 'dyslexia'], only: [[...brains, 'dyslexia']], countries: ['BR'],
    note: 'Autism, ADHD and dyslexia professionals in Brazil. In Portuguese.' },

  // Anywhere
  { name: 'Neurodivergent Practitioners', url: 'https://neurodivergentpractitioners.org/listings/', kind: 'directory', finds: ['therapy', 'group'], for: brains, only: [brains],
    note: 'Therapists, coaches and assessors in many countries who work with neurodivergent people.' },
  { name: 'TherapyRoute', url: 'https://www.therapyroute.com/', kind: 'directory', finds: ['therapy'], speaks: true, wide: true,
    note: 'Independent therapists in many countries. You can filter by language and online.' },

  // Online groups, for adults
  { name: 'ADHD Ireland’s online groups', url: 'https://adhdireland.ie/adhd-events/', kind: 'group', for: ['adhd', 'women'], only: [adhd],
    note: 'Free online groups for adults with ADHD, diagnosed or not. Some are for women, men or parents.' },
  { name: 'Adult ADHD Support (CHADD)', url: 'https://healthunlocked.com/adult-adhd', kind: 'group', for: ['adhd'], only: [adhd],
    note: 'A free, moderated forum for adults with ADHD.' },
  { name: 'ADHD Parents Together (CHADD)', url: 'https://healthunlocked.com/adhd-parents', kind: 'group', for: ['adhd', ...family], only: [family, adhd],
    note: 'A free, moderated forum for parents of children with ADHD.' },
  { name: 'National Autistic Society community', url: 'https://www.autism.org.uk/what-we-do/community', kind: 'group', for: ['autism', 'caregiver', 'women'], only: [autism],
    note: 'A free, moderated forum for autistic adults, parents and carers. Run from the UK.' },
  { name: 'Autism On the Go', url: 'https://autismonthego.org/virtual-groups/', kind: 'group', for: ['autism', 'neuro', ...roots, ...queer, 'women'], only: [autism],
    note: 'Free Zoom groups led by autistic people, for adults. Some are for BIPOC, queer or Spanish-speaking people.' },
  { name: 'ADHD Babes', url: 'https://www.adhdbabes.com/become-a-member', kind: 'group', for: ['black', 'adhd', 'neuro', 'women'], only: [['black'], adhd],
    note: 'A free online group for Black women and non-binary people with ADHD. Paid membership is optional.' },
  { name: 'Black Autistic Meetup', url: 'https://ndconnection.co.uk/black-autistic-meetup', kind: 'group', for: ['black', 'autism', 'neuro'], only: [['black'], autism],
    note: 'A free monthly Zoom meetup for Black autistic adults, diagnosed or not. Evenings, UK time.' },
  { name: 'LGBTQIA+ Neurodivergent Meetup', url: 'https://ndconnection.co.uk/lgbtqia-meetup', kind: 'group', for: [...queer, ...brains], only: [queer, brains],
    note: 'A free monthly Zoom meetup for LGBTQIA+ neurodivergent adults. Evenings, UK time.' },
]
