/**
 * What each national network's list is, for scripts/import-us-resources.mjs. The entries are in
 * scripts/data/us-networks/<id>.json, read from the network's own pages. `statewide` marks agencies that serve a
 * whole state, so a search for any town in it finds them.
 *
 * Not here, because their terms forbid copying (ask them first): The Arc, the Depression and Bipolar Support
 * Alliance, Mental Health America, CenterLink, the National Association of the Deaf, the Hearing Loss Association
 * of America and UnidosUS. The Brain Injury Association of America and Special Olympics allow non-commercial use only.
 */
import { plain } from './sources.mjs'

// “Autism Society of Iowa” and “The Arc of Texas” serve their state; “The Arc of Dallas” doesn't.
const ofItsState = (name, state, names) => new RegExp(`^(?:the )?(?:${names}) (?:of )?${plain(state)}(?: inc| chapter| affiliate)?$`).test(plain(name))
const stateName = { AK: 'Alaska', AL: 'Alabama', AR: 'Arkansas', AZ: 'Arizona', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DC: 'District of Columbia', DE: 'Delaware',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', IA: 'Iowa', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', MA: 'Massachusetts',
  MD: 'Maryland', ME: 'Maine', MI: 'Michigan', MN: 'Minnesota', MO: 'Missouri', MS: 'Mississippi', MT: 'Montana', NC: 'North Carolina', ND: 'North Dakota', NE: 'Nebraska',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NV: 'Nevada', NY: 'New York', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VA: 'Virginia', VT: 'Vermont', WA: 'Washington', WI: 'Wisconsin',
  WV: 'West Virginia', WY: 'Wyoming' }
const chapterOfState = (names) => (name, state) => Boolean(stateName[state]) && ofItsState(name, stateName[state], names)

export const NETWORKS = {
  ndrn: { from: 'the National Disability Rights Network', url: 'https://www.ndrn.org/', category: 'Legal & Future Planning', statewide: true, tags: ['advocacy'],
    hide: /^(Protection and Advocacy|Client Assistance Program)/,
    about: (s, e) => ((e.facts || []).some((f) => /^Client Assistance Program/.test(f))
      ? `The Client Assistance Program in ${s}: help for people with disabilities who have a problem getting vocational rehabilitation services.`
      : `The protection and advocacy agency for people with disabilities in ${s}: advocacy and legal help with disability rights.`) },
  ucedd: { from: 'the Association of University Centers on Disabilities', url: 'https://www.aucd.org/', category: 'Organization', statewide: true,
    about: (s) => `A University Center for Excellence in Developmental Disabilities in ${s}, working with people with intellectual and developmental disabilities and their families.` },
  ddc: { from: 'the National Association of Councils on Developmental Disabilities', url: 'https://www.nacdd.org/', category: 'Organization', statewide: true, tags: ['advocacy'],
    about: (s) => `The Council on Developmental Disabilities for ${s}: advocacy and systems change for people with developmental disabilities and their families.` },
  vr: { from: 'the US Rehabilitation Services Administration', url: 'https://rsa.ed.gov/', category: 'Employment', statewide: true, tags: ['job_opportunities'],
    about: (s) => `A vocational rehabilitation agency in ${s}: help for people with disabilities to get, keep or return to a job.` },
  f2f: { from: 'Family Voices', url: 'https://familyvoices.org/', category: 'Support Group', statewide: true, tags: ['parent_support'],
    about: (s) => `A Family-to-Family Health Information Center in ${s}: help from other parents for families of children with disabilities or special health care needs.` },
  parentcenters: { from: 'the Center for Parent Information and Resources', url: 'https://www.parentcenterhub.org/', category: 'Education Support', tags: ['parent_support', 'prog_special_education'],
    onlyWithContact: true,
    hide: /^Listed for the outlying/,
    statewide: (name, state, e) => !/community parent/i.test(name) && !(e.facts || []).some((f) => /^(A Community Parent|Area:|Serves New York City|Serves the )/.test(f)),
    about: (s) => `A Parent Center in ${s}: information and training for parents of children with disabilities about education and services.` },
  nls: { from: 'the National Library Service for the Blind and Print Disabled', url: 'https://www.loc.gov/nls/', category: 'Community Center', cost: 'free',
    // A state's regional library, unless the area it names is only a few counties.
    hide: /^Regional Library/,
    statewide: (name, state, e) => {
      const facts = e.facts || []
      if (!facts.some((f) => /^Regional Library/.test(f))) return false
      const serves = facts.find((f) => /^Serves:/.test(f))
      // In New York the city's own library says "New York" too.
      const whole = state === 'NY' ? 'new york state' : stateName[state] && plain(stateName[state])
      return !serves || /^Serves: all/i.test(serves) || Boolean(whole && plain(serves).includes(whole)) || serves.split(',').length > 20
    },
    about: (s) => `A library for people who are blind, have low vision or a print disability in ${s}: free braille and talking books.` },
  cils: { from: 'the National Council on Independent Living’s directory', url: 'https://ncil.org/about/find-your-cil/', category: 'Social Services', tags: ['advocacy'],
    about: (s) => `A Center for Independent Living in ${s}, run by and for people with disabilities: peer support and help living independently.` },
  autismsociety: { from: 'the Autism Society of America', url: 'https://autismsociety.org/', category: 'Organization', statewide: chapterOfState('autism society'),
    about: (s) => `An Autism Society affiliate in ${s}: information and referral, support, education and advocacy for autistic people and their families.` },
  tourette: { from: 'the Tourette Association of America', url: 'https://tourette.org/', category: 'Support Group',
    statewide: (name, state) => Boolean(stateName[state]) && plain(name).includes(plain(stateName[state])),
    about: (s) => `A Tourette Association of America chapter or support group in ${s}, for people with Tourette syndrome or other tic disorders and their families.` },
  iocdf: { from: 'the International OCD Foundation', url: 'https://iocdf.org/', category: 'Organization',
    statewide: (name, state, e) => (e.facts || []).some((f) => /^Area served: the state of/.test(f)),
    hide: /^Area served: the state of/,
    about: (s) => `A volunteer-run affiliate of the International OCD Foundation in ${s}: information and support about obsessive compulsive disorder (OCD).` },
  gigis: { from: 'GiGi’s Playhouse', url: 'https://gigisplayhouse.org/', category: 'Community Center',
    cost: (e) => ((e.facts || []).some((f) => /\bfree\b/i.test(f)) ? 'free' : null),
    about: (s) => `A GiGi’s Playhouse center in ${s}: programs for people with Down syndrome and their families.` },
  spinabifida: { from: 'the Spina Bifida Association', url: 'https://www.spinabifidaassociation.org/', category: 'Organization', statewide: chapterOfState('spina bifida association'),
    about: (s) => `A Spina Bifida Association chapter in ${s}, for people with spina bifida and their families.` },
  pflag: { from: 'PFLAG National', url: 'https://pflag.org/', category: 'Support Group', tags: ['community_group', 'parent_support'],
    about: (s) => `A PFLAG chapter in ${s}: support for LGBTQ+ people, their parents, families and allies.` },
  capacd: { from: 'National CAPACD', url: 'https://www.nationalcapacd.org/', category: 'Social Services',
    about: (s) => `A member of National CAPACD in ${s}, a network whose members work to improve the lives of low-income Asian American, Native Hawaiian and Pacific Islander communities.` },
  caa: { from: 'the Community Action Partnership', url: 'https://communityactionpartnership.com/', category: 'Social Services',
    about: (s) => `A Community Action Agency in ${s}: services and support for low-income people and families.` },
}
