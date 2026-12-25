"""Match a directory entry to what the step is about, before ranking it.

Keep in sync with frontend/lib/stepFit.js for older saved plans. Neither
profile labels nor model-written benefit text are listing evidence.
"""
import re
from typing import Any, Callable


TRANSIT = re.compile(r'\b(?:transport(?:ation)?|commut(?:e|ing|es)|transit|paratransit|buses|bus|fares?|subway|carpool|ttc|presto|train station|trip planner)\b', re.I)
_ACCESS = re.compile(r'\b(?:academic accommodations?|accommodation request|accessibility (?:office|services)|disability (?:office|services)|exam accommodations?)\b', re.I)
_FILLER = set((
    'the and for with your you that this from into about their them they have has are was were will can our its '
    'how what when who which not but all any find get help support supports services service program programs '
    'people goals goal milestone steps step plan plans first start starting work helps use using task tasks '
    'complete create check build make take learn set look choose join new options local free affordable cost '
    'money online available information personal needs need resources tools compare'
).split())
_AUDIENCE = set('student college campus university child children family adult adhd autism autistic black neurodivergent disability'.split())


def _terms(value: Any) -> set[str]:
    return {word[:-1] if len(word) > 4 and word.endswith('s') and not word.endswith('ss') else word
            for word in re.findall(r'[^\W_]{3,}', str(value or '').lower()) if word not in _FILLER}


def step_matcher(step: dict[str, Any]) -> Callable[[str], bool]:
    name = step.get('name') or step.get('title') or ''
    topic = str(name or step.get('description') or '')
    if TRANSIT.search(topic):
        return lambda text: bool(TRANSIT.search(text))
    if _ACCESS.search(topic):
        def academic(text: str) -> bool:
            return not re.search(r'\b(?:hotel|motel|lodging)\b', text, re.I) and bool(re.search(
                r'\b(?:accommodations?|accessibility|disability services|accessible learning)\b', text, re.I))
        return academic
    words = _terms(name)
    focus = (words - _AUDIENCE) or words or _terms(step.get('description') or step.get('goal'))
    return lambda text: not focus.isdisjoint(_terms(text))