"""Match a directory entry to what the step is about, before ranking it.

Keep in sync with frontend/lib/stepFit.js for older saved plans. Neither
profile labels nor model-written benefit text are listing evidence.
"""
import re
from typing import Any, Callable, Optional


TRANSIT = re.compile(r'\b(?:transport(?:ation)?|commut(?:e|ing|es)|transit|paratransit|buses|bus|fares?|subway|carpool|ttc|presto|train station|trip planner)\b', re.I)
_ACCESS = re.compile(r'\b(?:academic accommodations?|accommodation request|accessibility (?:office|services)|disability (?:office|services)|exam accommodations?)\b', re.I)
# “Find a support group” asks for a group. A school that offers support isn't one. When the step names another
# kind of help as well (“a coach or a support group”), either will do.
_GROUP = re.compile(r'\b(?:(?:support|peer|social|community|discussion|self help) (?:groups?|circles?)|peer support|meet ?ups?)\b', re.I)
_OTHER_HELP = re.compile(r'\b(?:therap|counsel|psych|doctor|clinic|coach|mentor|tutor|class|course|lesson|workshop|camp|apps?\b|book|'
                         r'lawyer|legal|fund|grant|benefit|job|employ|hous|food)', re.I)
_FILLER = set((
    'the and for with your you that this from into about their them they have has are was were will can our its '
    'how what when who which not but all any find get help support supports services service program programs '
    'people goals goal milestone steps step plan plans first start starting work helps use using task tasks '
    'complete create check build make take learn set look choose join new options local free affordable cost '
    'money online available information personal needs need resources tools compare'
).split())


def stem(word: str) -> str:
    """One form for a word and its plural: tax and taxes, coach and coaches, library and libraries, job and jobs."""
    if len(word) < 4:
        return word
    one = re.sub(r'(x|ss|sh)es$|(ch)es?$', lambda m: m[1] or m[2], word)
    if one == word and re.search(r'[^s]s$', word):
        one = word[:-1]
    return re.sub(r'(?:ie|y)$', 'i', one) if len(one) > 3 else one


_AUDIENCE = {stem(w) for w in ('student college campus university child children family adult adhd autism autistic black '
                               'neurodivergent disability').split()}


def _terms(value: Any) -> set[str]:
    return {stem(word) for word in re.findall(r'[^\W_]{3,}', str(value or '').lower()) if word not in _FILLER}


def step_matcher(step: dict[str, Any]) -> Callable[[str], bool]:
    """Activity only; the planner also uses this for hints, not listings."""
    name = step.get('name') or step.get('title') or ''
    topic = str(name or step.get('description') or '')
    if TRANSIT.search(topic):
        return lambda text: bool(TRANSIT.search(text))
    if _ACCESS.search(topic):
        def academic(text: str) -> bool:
            return not re.search(r'\b(?:hotel|motel|lodging)\b', text, re.I) and bool(re.search(
                r'\b(?:accommodations?|accessibility|disability services|accessible learning)\b', text, re.I))
        return academic
    if _GROUP.search(topic.replace('-', ' ')) and not _OTHER_HELP.search(topic):
        return lambda text: bool(re.search(r'\b(?:groups?|peers?|circles?|clubs?|meet ?ups?|networks?)\b', text, re.I))
    words = _terms(name)
    focus = (words - _AUDIENCE) or words or _terms(step.get('description') or step.get('goal'))
    return lambda text: not focus.isdisjoint(_terms(text))


_SCHOOL = re.compile(r'\S*(?:universit|coll[eè]ge|c[ée]gep|polytech)\S*|\b(?:nait|sait|bcit)\b')


def own_students_only(name: Any, step: dict[str, Any]) -> bool:
    """“Humber Polytechnic — Learning Centre” is for Humber's own students. True for a school's service unless the step
    names the school."""
    place, _, service = str(name or '').lower().partition(' — ')
    words = _SCHOOL.sub(' ', place)
    if not service or words == place:
        return False
    asked = ' '.join(str(step.get(key) or '') for key in ('name', 'title', 'description', 'goal')).lower()
    # “Humber” is enough for Humber Polytechnic, but “Toronto” isn't for the University of Toronto.
    own = [] if place.startswith('universit') else re.findall(r'[^\W\d_]{3,}', words)
    return place not in asked and not (own and all(word in asked for word in own))


# Identify the participants, not every person mentioned: “for parents of
# children” is a parent group, “led by parents” isn't. See frontend/lib/stepFit.js.
_ROLES = {
    'sibling': r'siblings?|brothers?|sisters?',
    'caregiver': r'parents?|guardians?|care ?givers?|care ?takers?|carers?|mothers?|fathers?|moms?|mums?|dads?',
    'professional': r'professionals?|educators?|teachers?|clinicians?|therapists?|practitioners?|service providers?|support workers?',
    'ally': r'ally|allies',
    'child': (r'child(?:ren)?|kids?|sons?|daughters?|youths?|pre ?teens?|teens?|teenagers?|adolescents?|minors?|'
              r'infants?|babies|toddlers?|preschoolers?|boys|girls|(?:\d|1[0-7]) year olds?'),
    'adult': r'adults?|seniors?|grown ups?',
}
_ENDINGS = {role: re.compile(rf'\b(?:{words})$') for role, words in _ROLES.items()}
_MODIFIER = (r'a|an|the|my|your|our|their|all|new|family|foster|younger|older|young|adult|autistic|neurodivergent|'
             r'neurotypical|disabled|school aged?|health ?care|health|mental health|\d{1,2} year old')
_PERSON = rf'(?:(?:{_MODIFIER}) ){{0,4}}(?:{"|".join(_ROLES.values())})'
_CONJUNCTION = re.compile(r', ?(?:(?:and|or) )?| (?:and|or) ')
_PARTICIPANTS = re.compile(rf'\b{_PERSON}(?:(?:{_CONJUNCTION.pattern}){_PERSON})*\b')
_ADDRESSED = re.compile(
    r'(?:^|[.,:;!?] |\b(?:support|groups?|programs?|services?|workshops?|circles?|clubs?|classes|lessons?|sessions?|'
    r'meetings?|meet ?ups?|networks?|training|space|place|is|are|designed|intended|meant|tailored|specifically|especially|'
    r'exclusively|just|only) )for $|\b(?:only|open (?:only )?to|aimed at|geared towards?|restricted to|limited to|'
    r'exclusive(?:ly)? to|serves?|serving|supports|participants (?:are|must be)|audience:) $')
_NAMED_GROUP = re.compile(
    r'^ (?:only|(?:peer |social |support |mentoring |autism ){0,2}(?:groups?|programs?|networks?|circles?|clubs?|'
    r'camps?|workshops?|sessions?|meet ?ups?|classes|training|services?))\b')
_CHILD_BANDS = {'babies_0_4', 'children_5_8', 'preteens_9_12', 'teens_13_17'}
_ADULT_BANDS = {'young_adults_18_30', 'adults_30_45', 'adults_45_65', 'seniors_65_plus'}
_CHILD_AGES = re.compile(
    r'\b(?:(?:ages?|aged|age range|ages of)[: ]+\d{1,2} (?:to|through|and) (?:\d|1[0-8])|'
    r'\d{1,2} to (?:\d|1[0-8]) (?:years?|yrs?)|under (?:the age of )?1[0-8]s?|(?:\d|1[0-8]) (?:and|or) (?:under|younger))\b')
_ALL_AGES = re.compile(r'\b(?:all ages|all age groups|any age|everyone welcome|open to everyone|adults and (?:their )?families)\b')


def _wording(value: Any) -> str:
    text = re.sub(r'(\d)\s*[-‐‑–—−]\s*(?=\d)', r'\1 to ', str(value or '').lower())
    text = re.sub(r'[-‐‑–—−_]', ' ', text)
    text = re.sub(r"\bi[’']m\b", 'i am', text)
    text = re.sub(r"[’']s\b|[’']", '', text)
    text = ' '.join(re.sub(r'[&/]', ' and ', text).split())
    return re.sub(r'\badults? (?:caring|who care) for\b', 'caregivers of', text)


def _recipients(text: str, *, request: bool = False, heading: bool = False) -> set[str]:
    found: set[str] = set()
    for match in _PARTICIPANTS.finditer(text):
        before, after = text[:match.start()], text[match.end():]
        if re.search(r'\b(?:(?:not|no|never) (?:just |only |exclusively )?(?:a |for )?|(?:care|caring) for )$', before):
            continue
        if re.search(r'\bprofessional$', match[0]) and re.match(r' (?:support|services?|help|advice)\b', after):
            continue
        direct = _ADDRESSED.search(before) or _NAMED_GROUP.match(after) or after == ' support'
        title = heading and (re.search(r'\bfor $', before) or (not before and after.startswith(' of ')))
        asking = request and ((not before and not after) or re.search(r'\b(?:for|as|i am|help|support) $', before))
        if direct or title or asking:
            for member in _CONJUNCTION.split(match[0]):
                found.update(role for role, ending in _ENDINGS.items() if ending.search(member))
    return found


def _listing_audience(row: dict[str, Any]) -> tuple[set[str], str]:
    fields = [_wording(row.get(key)) for key in ('name', 'category', 'description')]
    text = '. '.join(fields)
    targets = {role for i, field in enumerate(fields) for role in _recipients(field, heading=i < 2)}
    bands = row.get('age_ranges') or row.get('ageRanges')
    child = isinstance(bands, list) and any(band in bands for band in _CHILD_BANDS)
    adult = isinstance(bands, list) and any(band in bands for band in _ADULT_BANDS)
    inclusive = _ALL_AGES.search(text)
    if not child and not adult:
        child = 'child' in targets or (not inclusive and bool(_CHILD_AGES.search(text)))
        adult = 'adult' in targets or (not inclusive and bool(re.search(r'\b18(?:\+| (?:and|or) (?:older|over)\b)', text)))
    # “Siblings of all ages” is still for siblings. Tags alone, however, do
    # not narrow an offering explicitly open to the general public.
    tags = row.get('tags')
    if not targets and not inclusive and isinstance(tags, list):
        if 'siblings' in tags:
            targets.add('sibling')
        if 'parent_support' in tags:
            targets.add('caregiver')
    restricted: set[str] = set() if 'adult' in targets else targets - {'child'}
    return restricted, '' if child == adult else 'child' if child else 'adult'


def audience_matcher(step: dict[str, Any], audience: Optional[str] = None) -> Callable[[dict[str, Any]], bool]:
    """Build once per step. Audience can veto a match, never establish one."""
    wanted: set[str] = set()
    adult_only = False
    for value in (step.get('name') or step.get('title'), step.get('description'), step.get('goal'),
                  step.get('forPerson'), step.get('audience'), audience):
        if not value:
            continue
        text = _wording(value)
        wanted = _recipients(text, request=True, heading=True)
        adult_only = bool(re.search(r'\badults?\b', text)) and 'child' not in wanted
        if not wanted and _CHILD_AGES.search(text):
            wanted.add('child')
        if wanted or re.search(r'\bfor (?:me|myself|yourself)\b', text):
            break

    def accepts(row: dict[str, Any]) -> bool:
        restricted, age = _listing_audience(row)
        if age == 'child' and adult_only:
            return False
        if restricted:
            return not restricted.isdisjoint(wanted)
        if age == 'child':
            return 'child' in wanted
        return age != 'adult' or 'child' not in wanted or 'adult' in wanted

    return accepts