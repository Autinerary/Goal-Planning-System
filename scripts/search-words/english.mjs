// What people look for, in the English words ResourceHub's search reads (lib/search/kinds.ts, support.ts, understand.ts).
// build.mjs asks how people type each of them in six other languages. A note in brackets is only for the translator.
const list = (text) => text.split(/[;\n]/).map((t) => t.trim()).filter(Boolean)

/** Languages people speak. After “in”, or beside a kind of help, they say which language it should be in. */
export const TONGUES = list(`English; French; Spanish; Portuguese; Italian; German; Mandarin; Cantonese; Chinese; Arabic; Hindi; Urdu; Punjabi; Tamil; Gujarati; Bengali; Farsi; Persian; Dari; Pashto; Turkish; Kurdish; Somali; Amharic; Tigrinya; Swahili; Yoruba; Igbo; Hausa; Twi; Creole; Russian; Ukrainian; Polish; Greek; Romanian; Hungarian; Hebrew; Korean; Japanese; Vietnamese; Thai; Nepali; Sinhala; Malayalam; Telugu; Albanian; Serbian; Croatian; Tagalog; Filipino`)

export const WORDS = [
  // Who helps
  ...list(`therapist; therapy (mental health treatment); psychotherapist; psychotherapy; counsellor (mental health); counselling; psychologist; psychiatrist; doctor; family doctor; pediatrician; nurse; nurse practitioner
    clinic; walk-in clinic; hospital; medical; speech therapy; speech therapist; occupational therapy; occupational therapist; physiotherapy; behaviour therapy; play therapy; art therapy; music therapy; animal therapy; service dog; dentist; dental care
    eye doctor; glasses (for the eyes); hearing test; hearing aids; social worker; case manager; coach (a personal one); coaching; ADHD coach; life coach; support worker; personal support worker; interpreter; sign language interpreter; sign language; dietitian; nutrition; pharmacy; medication
    midwife; massage; acupuncture; lawyer; legal aid; legal advice; advocate (a person who speaks up for you); advocacy; teacher; tutor; tutoring; mentor; mentoring; volunteer; volunteering; babysitter`),
  // What kind of help
  ...list(`help; support; service; services; resources; program; programs; support group; support groups; peer support; parent group; social group; group therapy; social skills; helpline; assessment (of a condition); diagnosis; diagnostic; autism assessment; autism diagnosis; ADHD assessment; ADHD diagnosis
    screening; early intervention; waiting list; no waiting list; respite care; home care; day program; training; workshop; workshops; course; courses; class; classes; lessons; camp; summer camp; after-school program; meetup; club; activities; events; making friends; friends; community; association; organization; charity (an organization)`),
  // Living
  ...list(`housing; affordable housing; apartment; rent; help with rent; shelter (for people without a home); women's shelter; homeless; group home; supported housing; food bank; food; meals; free meals; groceries; clothing; furniture
    transportation; public transit; accessible transportation; car; parking; tax help; taxes; financial help; financial aid; money; debt; funding; grant (money); grants; benefits (from the government); disability benefits; disability tax credit; insurance; bank; budget
    job; jobs; work; employment; employment services; job search; job training; career; career counselling; job coaching; internship; apprenticeship; resume (for a job); interview practice; workplace; workplace accommodations; employer
    child care; daycare; kindergarten; preschool; school; schools; special education; elementary school; high school; college; university; campus; homework help; exam; accommodations (changes at school or work for a disabled person); academic accommodations; exam accommodations; accessibility; disability services
    scholarship; bursary; language classes; English classes; French classes; newcomer services; settlement services; immigration; immigration lawyer; citizenship; work permit; study permit; visa; driving lessons; computer; internet`),
  // Places to go
  ...list(`library; libraries; park; parks; playground; trail (for walking); hiking; beach; swimming pool; swimming; swimming lessons; museum; museums; art gallery; science centre; zoo; aquarium; amusement park; water park; farm; animals; cinema; movies; theatre; concert; music; music lessons; art classes; painting; drawing; pottery; crafts; cooking classes; gardening; reading; books
    gym; sports; exercise; dance; yoga; meditation; martial arts; climbing; skating; hockey; soccer; basketball; tennis; horseback riding; horses; dogs; cats; community centre; recreation; recreation centre; games; board games; video games
    café; coffee; restaurant; restaurants; hotel; hotels; store; stores; supermarket; hairdresser; mall; church; mosque; temple; synagogue; quiet place; study spot; place to study; coworking; outdoors; nature; museum for children; indoor playground`),
  // What it is like
  ...list(`quiet; calm; sensory friendly; sensory room; low sensory; sensory; accessible; wheelchair accessible; inclusive; safe; friendly; small groups; short wait; urgent; emergency; today; open now; open late; evenings; weekends; after work; near transit; no referral needed; judgment-free`),
  // Conditions and differences
  ...list(`autism; autistic; Asperger's; ADHD; attention deficit; AuDHD; neurodivergent; neurodiversity; dyslexia; dyslexic; dyspraxia; dyscalculia; learning disability; learning disabilities; OCD; anxiety; social anxiety; panic attacks; depression; depressed; trauma; PTSD; bipolar; schizophrenia; personality disorder; eating disorder; eating disorders; addiction; alcohol addiction; substance use; gambling
    grief; stress; burnout; insomnia; sleep; anger; stuttering; Tourette syndrome; tics; epilepsy; Down syndrome; cerebral palsy; intellectual disability; developmental disability; disability; disabilities; disabled; physical disability; mobility; wheelchair; blind; low vision; deaf; hard of hearing; brain injury; stroke; chronic pain; chronic illness; cancer; diabetes; dementia; Alzheimer's; FASD
    sensory processing; special needs; mental health; mental illness; self-esteem; loneliness; bullying; domestic violence; abuse; discrimination; racism; pregnancy; postpartum`),
  // Who for
  ...list(`Black; African; Caribbean; Indigenous; First Nations; Inuit; Métis; South Asian; Asian; Latin American; Latino; Hispanic; Middle Eastern; Muslim; Islamic; Jewish; Sikh; Hindu; Christian; Catholic; LGBTQ; gay; lesbian; bisexual; transgender; trans; non-binary; queer; newcomer; newcomers; immigrant; immigrants; refugee; refugees; asylum seeker; international student; international students
    women; woman; men; man; girls; girl; boys; boy; child; children; kids; baby; toddler; teenager; teenagers; youth (young people); young adults; adult; adults; senior; seniors; parents; parent; mother; mothers; father; fathers; family; families; caregiver (family member who looks after someone); caregivers; sibling; siblings; brother; sister; son; daughter; couple; couples; husband; wife
    student; students; university student; professionals; teachers; single mothers; grandparents; people of colour; francophone; veterans`),
  // Price
  ...list(`free (costs nothing); no cost; low cost; cheap; affordable; sliding scale; low income; pay what you can; covered by insurance; prices; paid; discount; cannot afford (has too little money to pay for it); no money (somebody who has none)`),
  // How
  ...list(`online; virtual; in person; by phone; at home; home visits; individual; one-on-one; drop-in; registration; appointment`),
  // Languages people speak
  ...TONGUES,
  ...list(`language; languages; translation (of documents); translator`),
  // The shop
  ...list(`headphones; noise-cancelling headphones; earplugs; ear defenders; fidget toy; fidget toys; sensory toys; toys; weighted blanket; chew necklace; chewy; planner (a notebook to plan the day); timer; visual timer; visual schedule; sunglasses; lamp; clothes; tagless clothing; compression clothing; app; apps; book; swing; bean bag; stress ball; whiteboard; reminders`),
]

/** Places people name in their own language. Countries are in the browser and Node already (Intl). */
export const PLACES = {
  provinces: list('Ontario; Quebec; British Columbia; Alberta; Manitoba; Saskatchewan; Nova Scotia; New Brunswick; Prince Edward Island; Newfoundland and Labrador; Yukon; Nunavut; Northwest Territories'),
  cities: list(`Toronto; Montreal; Vancouver; Calgary; Edmonton; Ottawa; Winnipeg; Quebec City; Hamilton; Kitchener; Waterloo; London; Halifax; Victoria; Windsor; Oshawa; Saskatoon; Regina; St. John's; Barrie; Kelowna; Kingston; Guelph; Moncton; Thunder Bay; Sudbury; Mississauga; Brampton; Markham; Vaughan; Richmond Hill; Oakville; Burlington; Scarborough; North York; Etobicoke; Ajax; Pickering; Whitby; Milton; Cambridge; Brantford; Peterborough; Niagara Falls; St. Catharines; Burnaby; Richmond; Surrey; Coquitlam; Laval; Gatineau; Longueuil; Fredericton; Charlottetown; Whitehorse; Yellowknife
    New York; Lagos; Abuja; Mumbai; Delhi; New Delhi; Sao Paulo; Rio de Janeiro; Sydney; Melbourne; Perth; Paris; Tokyo; Nairobi; Berlin; Cape Town; Johannesburg; Accra; Mexico City; Los Angeles; Chicago; Beijing; Shanghai; Hong Kong; Rome; Milan; Madrid; Barcelona; Lisbon; Munich; Vienna; Geneva; Zurich; Brussels`),
}
