"""
Agent 3: Tool Recommendation Agent
Connects users with the right resources at the right time.

Source of truth: ServiceHub's `resources` table in the shared Supabase
project — the same rows the ResourceHub app shows. Read directly (not over
HTTP) so ratings come from the real `ratings` table and a resource added in
ResourceHub is recommendable here immediately.

There is deliberately NO local catalogue. This agent used to carry ~30
hardcoded tools with invented ratings (4.7/4.8/4.9) that were merged into
every result and, because relevance was scored off that rating, systematically
outranked the real resources. If Supabase is unreachable the agent now returns
nothing rather than inventing tools.

Learning: every reflection feeds a reward back into `tool_outcomes` keyed by
(tool_id, barrier). On the next recommendation we add the learned mean
reward to the static relevance score so tools that have actually helped
people with the same barriers get ranked higher. The same `tool_outcomes`
table is read by the ServiceHub scorer, so the loop is shared across
products. See backend/core/learning.py and 2026_universal_agent_learning.sql.
"""

import re
import json
import math
import os
import asyncio
from collections import Counter
from typing import List, Dict, Any, Optional, Tuple

from core.agents.base_agent import BaseAgent
from database.supabase_client import get_supabase
from core.config import Config
from core import llm, learning
from core.chat_rules import NOT_AN_END
from core.listing_place import Place, country_name, place_of, province_code as province_code, PROVINCES as PROVINCES
from core.event_dates import event_ended
from core.step_fit import audience_matcher, own_students_only, stem, step_matcher

SERVICE_HUB_URL = os.getenv("SERVICE_HUB_URL", "http://localhost:3001")

# Autinerary's own listing in ResourceHub ("Autinerary", described as "Us") is
# not a tool for a step. Riipen Labs, Group 24: "AI engine suggests Autinerary
# to itself"; Group 24 asked to "filter out self-referential listings".
# ResourceHub's recommenders use the same rule (servicehub-mvp/lib/resources/selfListing.ts).
_SELF_NAME = re.compile(r"^\s*(autinerary|resource\s*hub|service\s*hub)\b", re.IGNORECASE)


def _listed_cost(row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Mirror frontend/lib/listingCost.js before projecting a row or ranking a saved tool.

    Approval, a rating and even 'listed' on an import are not price evidence.
    Never copy import identifiers into the plan.
    """
    if any(row.get(k) is not None for k in ('source_ref', 'sourceRef', 'import_batch', 'importBatch')):
        return None
    evidence: Dict[str, Any] = {}
    for db, saved in (('source_type', 'sourceType'), ('cost_source', 'costSource'), ('cost_type', 'costType')):
        a, b = row.get(db), row.get(saved)
        if a is not None and b is not None and a != b:
            return None
        evidence[saved] = a if a is not None else b

    source, origin, kind = evidence['sourceType'], evidence['costSource'], evidence['costType']
    raw = row.get('price')
    if row.get('kind') == 'product' or (row.get('type') == 'product' and source == 'vendor'):
        if source != 'vendor' or raw is None or origin not in (None, 'listed'):
            return None
    elif source != 'operator' or origin != 'listed':
        return None
    if kind not in (None, 'free', 'paid'):
        return None

    price = None
    if raw is not None:
        if type(raw) not in (str, int, float) or not re.fullmatch(r'[0-9]{1,8}(?:\.[0-9]{1,2})?', str(raw).strip()):
            return None
        price = float(raw)
        if (kind == 'free' and price != 0) or (kind == 'paid' and price == 0):
            return None
        kind = 'free' if price == 0 else 'paid'
    elif kind is None:
        return None
    tags = row.get('tags')
    if isinstance(tags, list) and ('paid' if kind == 'free' else 'free') in tags:
        return None
    currency = row.get('currency')
    return {
        'price': price, 'costType': kind, 'sourceType': source, 'costSource': origin,
        'currency': currency if isinstance(currency, str) and re.fullmatch('[A-Z]{3}', currency) else None,
    }


# What a kind of place usually costs: the same rule as usualCost() in frontend/lib/listingCost.js, and never shown
# as a price ("Usually free, check first"). A doctor or a private school is not "usually free".
_USUALLY_PAID = frozenset(('restaurant', 'café', 'cafe', 'hotel', 'museum', 'recreation', 'swimming', 'horseback riding',
                           'amusement park', 'zoo & aquarium', 'cinema', 'store', 'animal therapy'))
_UNGUESSABLE = frozenset(('doctor', 'dentist', 'bank'))
_PUBLIC_SCHOOL = re.compile(r'\b(?:public school|catholic|elementary|secondary|high school|middle school|junior school|'
                            r'collegiate|composite|[ée]cole)\b', re.I)
_FEE_SCHOOL = re.compile(r'\b(?:private|priv[ée]e?|academy|montessori|prep|preparatory|international|islamic|christian|language)\b', re.I)


def _usual_cost(row: Dict[str, Any]) -> Optional[str]:
    if _listed_cost(row) or row.get('kind') == 'product' or row.get('type') == 'product':
        return None
    if row.get('usualCost') in ('free', 'paid', 'income'):
        return row['usualCost']
    if isinstance(row.get('tags'), list) and 'income_based_fees' in row['tags']:
        return 'income'
    kind = row.get('cost_type') if row.get('cost_type') is not None else row.get('costType')
    try:
        priced = float(row.get('price') or 0) > 0
    except (TypeError, ValueError):
        priced = False
    category = str(row.get('category') or '').strip().lower()
    if kind not in ('free', 'paid') or (kind == 'free' and priced) or category in _UNGUESSABLE:
        return None
    # Evidence that contradicts itself is no evidence.
    if row.get('cost_type') is not None and row.get('costType') is not None and row['cost_type'] != row['costType']:
        return None
    if kind == 'paid' and row.get('price') is not None and not priced:
        return None
    if isinstance(row.get('tags'), list) and ('paid' if kind == 'free' else 'free') in row['tags']:
        return None
    if (row.get('cost_source') if row.get('cost_source') is not None else row.get('costSource')) == 'listed':
        return kind
    if kind == 'paid':
        return kind if category in _USUALLY_PAID else None
    if category != 'school':
        return kind
    name = str(row.get('name') or '')
    return kind if _PUBLIC_SCHOOL.search(name) and not _FEE_SCHOOL.search(name) else None


def cost_order(tools: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """A step's suggestions: free first, then usually free, then by income, then the cheapest, then paid, then cost unknown
    (feedback, October 2026: "Recommend free (or if none, then cheapest)
    resources first"). Only reorders the best matches; never adds one. Ties
    keep their relevance order (the sort is stable). As costRank() in frontend/lib/listingCost.js."""
    def key(t: Dict[str, Any]) -> Tuple[int, float]:
        cost = _listed_cost(t)
        if cost and cost['costType'] == 'free':
            return (0, 0.0)
        if cost and cost['price'] is not None:
            return (2, cost['price'])
        usual = 'paid' if cost else _usual_cost(t)
        return {'free': (1, 0.0), 'income': (1, 1.0), 'paid': (3, 0.0)}.get(usual or '', (4, 0.0))
    return sorted(tools, key=key)


def _help_sentences(description: str) -> List[str]:
    """Whole listing sentences only. Contacts and fees don't belong in benefit claims."""
    lines = re.split(rf'(?<=[.!?;]){NOT_AN_END}\s+|[\r\n]+', description.strip())
    return [s for s in lines if 0 < len(s) <= 200 and not re.search(
        r'\d|[$€£¥₹@]|://|\w\.\w|\b(?:fees?|costs?|prices?|paid|free|pricing|www)\b', s, re.I)][:3]


# A step's services are chosen by reading the step (28 October 2026): a shortlist by word relevance, then a model
# picks from it. In a blind test of 30 steps, asking a model per step put a good match in the top three 70% of the
# time, against 39% for word overlap alone.
STEP_SHORTLIST = 25        # the services a model chooses from for one step
STEPS_PER_ASK = 4          # steps in one model call, so a plan makes a few calls (the limiter allows 30 a minute)
STEP_PICKS = 5             # at most this many chosen per step

_STOP = frozenset((
    "the and for with your you that this from into about their them they have has are was were will can our its "
    "how what when who which not but all any find get help support services service program programs people"
).split())


def _words(text: Any) -> List[str]:
    return [stem(w) for w in re.findall(r"[a-z0-9]+", str(text or "").lower()) if len(w) > 2 and w not in _STOP]


def _tool_text(t: Dict[str, Any]) -> str:
    return f"{t.get('name') or ''} {t.get('category') or ''} {t.get('description') or ''}"


def bm25_order(pool: List[Dict[str, Any]], query: str, k1: float = 1.5, b: float = 0.75) -> List[Dict[str, Any]]:
    """The pool, most relevant to the query first (BM25 over each service's name, category and description).
    Ties keep the pool's order."""
    docs = [_words(_tool_text(t)) for t in pool]
    n = len(docs)
    if not n:
        return []
    avgdl = (sum(len(d) for d in docs) / n) or 1.0
    df = Counter(w for d in docs for w in set(d))
    terms = set(_words(query))

    def score(d: List[str]) -> float:
        tf = Counter(d)
        total = 0.0
        for w in terms:
            if w in tf:
                idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
                total += idf * tf[w] * (k1 + 1) / (tf[w] + k1 * (1 - b + b * len(d) / avgdl))
        return total

    scores = [score(d) for d in docs]
    return [pool[i] for i in sorted(range(n), key=lambda i: -scores[i])]


STEP_ASK_SYSTEM = (
    "You match the steps of one person's plan to services from a directory. For each step, choose only services "
    "that would really help with that step, for this person and their situation. Do not assume a location or "
    "service area. Return a JSON object mapping each step's key (S1, S2, ...) to a list of up to "
    f"{STEP_PICKS} numbers from that step's own list, best first, or an empty list when none fits. "
    + llm.USER_TEXT_RULE
)


_REACH = {'in': 'in their town', 'near': 'near them', 'online': 'online', 'wide': 'anywhere in its area'}
# Used to choose, never kept: a plan can be shared, and these would say roughly where the person lives.
_CHOOSING_ONLY = frozenset(('reach', 'far_school', 'geo_lat', 'geo_lng', 'delivery'))


def _for_plan(tool: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in tool.items() if k not in _CHOOSING_ONLY}


def step_ask_prompt(person: str, steps: List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]) -> str:
    """The user message for one ask: who the plan is for, then each step with its own numbered shortlist."""
    lines = [person, ""]
    for k, (milestone, shortlist) in enumerate(steps, 1):
        lines.append(f"Step S{k}: {milestone.get('name') or ''}. {milestone.get('description') or ''}".strip())
        for n, t in enumerate(shortlist, 1):
            place = ', '.join(p for p in (t.get('place'), _REACH.get(t.get('reach') or '')) if p) or 'place not stated'
            lines.append(f"  {n}. {t.get('name') or ''} | {t.get('category') or ''} | {place} | {(t.get('description') or '')[:200]}")
        lines.append("")
    return "\n".join(lines).strip()


def read_step_picks(answer: Any, steps: List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]) -> Dict[str, List[str]]:
    """The model's choices as {milestone id: [tool ids, best first]}; anything out of range is ignored."""
    out: Dict[str, List[str]] = {}
    if not isinstance(answer, dict):
        return out
    for k, (milestone, shortlist) in enumerate(steps, 1):
        picks: List[str] = []
        raw = answer.get(f"S{k}")
        if not isinstance(raw, list):
            continue
        for n in raw:
            if isinstance(n, bool) or not isinstance(n, (int, str)):
                continue
            try:
                i = int(n)
            except (TypeError, ValueError):
                continue
            if 1 <= i <= len(shortlist):
                tid = shortlist[i - 1].get('id')
                if isinstance(tid, str) and tid and tid not in picks:
                    picks.append(tid)
        # An explicit [] is a valid decision. A missing or malformed reply is not.
        if picks or not raw:
            out[str(milestone.get('id'))] = picks[:STEP_PICKS]
    return out


def is_self_listing(row: Dict[str, Any]) -> bool:
    """True for Autinerary's or ResourceHub's own listing."""
    return bool(row.get('is_first_party')) or bool(_SELF_NAME.match(str(row.get('name') or '')))


class ToolRecommendationAgent(BaseAgent):
    """Recommends services, products, articles, and other tools"""
    
    def __init__(self):
        super().__init__('tool_recommendation', 'Tool Recommendation Agent')
        self.supabase = None
        self._resource_pool = None
        self._barrier_fit = None
        self._place: Optional[Place] = None
        self._province: Optional[str] = None   # Canadian province-only callers
        # None means no usable answer for the step; [] means an explicit no-match.
        self._step_picks: Dict[str, Optional[List[str]]] = {}
    
    async def initialize(self):
        """Connect to the shared Supabase project.

        There is no local tool catalogue any more. Every tool this agent can
        recommend is a row in ServiceHub's `resources` table — the same table
        the ResourceHub app reads and writes — so a resource added there is
        immediately recommendable here, and nothing is invented.
        """
        self.supabase = get_supabase()
        # Per-run caches, reset at the top of each recommend_tools() call.
        self._resource_pool = None
        self._barrier_fit = None

        self.initialized = True
        source = "ServiceHub resources" if self.supabase else "NO SOURCE (Supabase unavailable)"
        rank = "LLM-ranked" if llm.is_enabled() else "rating-ranked"
        print(f"   ✓ {self.agent_name} initialized — {source}, {rank}")

    
    async def cleanup(self):
        """Cleanup resources"""
        self.initialized = False
    
    async def recommend_tools(
        self,
        user_profile: Dict[str, Any],
        milestones: List[Dict[str, Any]],
        barriers: List[str],
        similar_patterns: Optional[List[Dict[str, Any]]] = None,
        **kwargs: Any
    ) -> Dict[str, Any]:
        """Recommend tools for each milestone"""

        # Fresh pool + fresh barrier-fit scores per run. The agent instance is
        # reused across requests, and both caches are user-specific — the fit
        # scores are keyed to THIS user's barriers, and the pool must pick up
        # resources added to ResourceHub since the last run.
        self._resource_pool = None
        self._barrier_fit = None
        self._province = await self._person_province(user_profile)
        place = self._place
        # Resolve eligibility once, before any ranking or model prompt. Keep the
        # unfiltered directory cache separate from this plan's candidates.
        pool = self._for_place(await self._fetch_resource_pool(), place)

        recommendations: Dict[Any, List[Dict[str, Any]]] = {}
        all_tools: List[Dict[str, Any]] = []

        # Pull learned per-(tool, barrier) reward scores ONCE for the whole
        # batch — avoids N Supabase round-trips inside the milestone loop.
        learned_scores = await learning.get_tool_outcome_scores(
            barriers=barriers, min_samples=10,
        )

        # Read the steps: a few model calls for the whole plan (STEPS_PER_ASK steps each), made together.
        picks = await self._choose_for_steps(milestones, barriers, user_profile, pool=pool)
        self._step_picks = {str(m.get('id')): picks.get(str(m.get('id'))) for m in milestones}

        for milestone in milestones:
            milestone_id = milestone.get('id')
            tools = await self._find_relevant_tools(
                milestone=milestone,
                barriers=barriers,
                user_profile=user_profile,
                learned_scores=learned_scores,
                pool=pool,
            )
            recommendations[milestone_id] = tools
            all_tools.extend(tools)
        
        # Get pit stop tools (general quick-access tools)
        pit_stop_tools = await self._get_pit_stop_tools(barriers, pool=pool, audience=(user_profile or {}).get('audience'))

        # Never join on a display name: branches with the same name can have
        # entirely different services. The UI renders these points directly.
        explanation = f'Found {len(all_tools)} relevant tools across {len(milestones)} milestones'
        if llm.is_enabled() and barriers:
            returned = all_tools + [t for group in pit_stop_tools.values() for t in group]
            unique = {t['id']: t for t in returned}
            if unique:
                try:
                    help_map = await self._generate_helps_with(list(unique.values())[:24], barriers)
                    for t in returned:
                        if t['id'] in help_map:
                            t['helpsWith'] = help_map[t['id']]

                    # The model can highlight one of the same grounded examples,
                    # never write new copy, even for the one-line plan summary.
                    examples = [f"{t['name']}: {help_map[t['id']][0]['points'][0]}"
                                for t in all_tools if t['id'] in help_map][:5]
                    if examples:
                        answer = await llm.complete_json(
                            system=("Choose one listing excerpt that best illustrates how the recommendations "
                                    "relate to the person's barriers. Return JSON with `example` set to its "
                                    "one-based number, or zero if none fits. No prose. " + llm.USER_TEXT_RULE),
                            user=f"Barriers: {llm.user_list(barriers)}\nExamples: {llm.user_list(examples, limit=400)}",
                            temperature=0.0, max_tokens=40, agent='tool_recommendation',
                        )
                        index = answer.get('example') if isinstance(answer, dict) else None
                        if type(index) is int and 1 <= index <= len(examples):
                            explanation += f'. {examples[index - 1]}'
                except Exception as e:
                    print(f"[tool_recommendation] explanation skipped: {type(e).__name__}")

        # Confidence is derived, not declared. It used to be a flat 0.78
        # regardless of whether we found anything. It now reflects how much
        # real evidence is behind these picks: the mean relevance of what we
        # actually returned, damped by how much of it carries community
        # ratings. No catalogue → no recommendations → zero confidence.
        if all_tools:
            mean_relevance = sum(t.get('relevanceScore', 0) for t in all_tools) / len(all_tools)
            rated = sum(1 for t in all_tools if (t.get('reviews') or 0) > 0)
            evidence = 0.6 + 0.4 * (rated / len(all_tools))
            confidence = round(min(mean_relevance * evidence, 1.0), 2)
        else:
            confidence = 0.0

        return {
            'recommendations': recommendations,
            'pit_stop_tools': pit_stop_tools,
            'total_tools': len(all_tools),
            'confidence': confidence,
            'explanation': explanation
        }

    async def _generate_helps_with(
        self,
        tools: List[Dict[str, Any]],
        barriers: List[str],
    ) -> Dict[str, List[Dict[str, Any]]]:
        """Map tool IDs to supplied barrier labels and verbatim listing sentences, never model text."""
        labels = [b.strip() for b in barriers[:20] if b.strip()]
        choices = {f'T{i}': (t, lines) for i, t in enumerate(tools, 1)
                   if (lines := _help_sentences(t.get('description') or ''))}
        if not choices or not labels:
            return {}

        options = {key: {'name': llm.user_text(t['name']), 'sentences': [llm.user_text(s) for s in lines]}
                   for key, (t, lines) in choices.items()}
        data = await llm.complete_json(
            system=("Match each tool to the person's barrier categories only when its listing explains the help. "
                    "Return a JSON object mapping each tool key to up to two pairs of [barrier number, sentence "
                    "number from that tool], both starting at one, or an empty list. No prose. " + llm.USER_TEXT_RULE),
            user=json.dumps({'barriers': [llm.user_text(b, 200) for b in labels], 'tools': options}, ensure_ascii=False),
            temperature=0.0,
            max_tokens=900,
            agent="tool_recommendation",
        )

        out: Dict[str, List[Dict[str, Any]]] = {}
        if not isinstance(data, dict):
            return out
        for key, (t, lines) in choices.items():
            groups = data.get(key)
            if not isinstance(groups, list):
                continue
            cleaned: List[Dict[str, Any]] = []
            for pair in groups[:2]:
                if not isinstance(pair, list) or len(pair) != 2:
                    continue
                b, s = pair
                if type(b) is int and type(s) is int and 1 <= b <= len(labels) and 1 <= s <= len(lines):
                    cleaned.append({'category': labels[b - 1], 'points': [lines[s - 1]]})
            if cleaned:
                out[t['id']] = cleaned
        return out

    async def _find_relevant_tools(
        self,
        milestone: Dict[str, Any],
        barriers: List[str],
        user_profile: Dict[str, Any],
        learned_scores: Optional[Dict[str, Dict[str, Any]]] = None,
        *, pool: Optional[List[Dict[str, Any]]] = None,
    ) -> List[Dict[str, Any]]:
        """Rank the real ServiceHub resource pool for one milestone.

        Only step-matched rows are eligible. Respect a model's shorter list
        (including no matches); use the shortlist alone if it couldn't answer.
        """
        scores = learned_scores or {}
        if pool is None:
            pool = self._for_place(await self._fetch_resource_pool(), place_of(user_profile or {}))
        if not pool:
            return []

        # The model's fit score is about the person's barriers, not this step, and it only
        # ever scored the first 60 services in the pool (the rest got 0.5), so at 55% of the
        # score it decided every step's suggestions the same way: college accessibility
        # offices for "register with the Ontario Autism Program", for respite, for riding.
        # In a blind test of 30 steps on 27 October 2026 (judged by an AI assistant), 6% of
        # the top three were good matches with it, 39% without, and 63% with the step read
        # as below; the fit still orders the Pit Stop shelf, which is about the person's barriers.
        # Each service keeps its score (what the plan's confidence is made from).
        shortlist = self._shortlist(pool, milestone, barriers, audience=(user_profile or {}).get('audience'))
        if not shortlist:
            return []
        scored: Dict[str, Dict[str, Any]] = {}
        for tool in shortlist:
            t = tool.copy()
            base = self._calculate_relevance(t, milestone, barriers, None)
            t['relevanceScore'] = self._blend_learned_score(base, t.get('id'), scores)
            scored[t['id']] = t
        mid = str(milestone.get('id'))
        if mid in self._step_picks:
            picks = self._step_picks[mid]
        else:                                    # called on its own (one step): ask for this one
            picks = (await self._choose_for_steps([milestone], barriers, user_profile, pool=pool)).get(mid)
        order = picks if picks is not None else list(scored)
        return cost_order([_for_plan(scored[tid]) for tid in order if tid in scored][:STEP_PICKS])

    def _shortlist(self, pool: List[Dict[str, Any]], milestone: Dict[str, Any], barriers: List[str],
                   *, audience: Optional[str] = None) -> List[Dict[str, Any]]:
        """Profile information can guide choices among matches, never create one."""
        matches = step_matcher(milestone)
        accepts = audience_matcher(milestone, audience)
        eligible = [t for t in pool if matches(_tool_text(t)) and accepts(t)
                    and not (t.get('far_school') and own_students_only(t.get('name'), milestone))]
        query = f"{milestone.get('name') or ''} {milestone.get('description') or ''}"
        return bm25_order(eligible, query)[:STEP_SHORTLIST]

    async def _choose_for_steps(self, milestones: List[Dict[str, Any]], barriers: List[str],
                                user_profile: Optional[Dict[str, Any]], *,
                                pool: Optional[List[Dict[str, Any]]] = None) -> Dict[str, List[str]]:
        """Ask a model which services fit each step, STEPS_PER_ASK steps a call, the calls made together. Without
        a model, or when an answer can't be read, a step simply has no picks and keeps its shortlist order."""
        if not milestones or not llm.is_enabled():
            return {}
        if pool is None:
            pool = self._for_place(await self._fetch_resource_pool(), place_of(user_profile or {}))
        if not pool:
            return {}
        audience = str((user_profile or {}).get('audience') or 'self').lower()
        who = 'the person themselves' if audience in ('self', 'me', '') else 'someone a parent or supporter is planning for'
        person = f"The plan is for {who}. Barriers: {llm.user_list(barriers)}."
        if not any(t.get('reach') in ('in', 'near') for t in pool):
            person += ' Where they live is not known, or nothing is near it: every service listed works online or across its area.'
        steps = [(m, options) for m in milestones if (options := self._shortlist(pool, m, barriers, audience=audience))]
        groups = [steps[i:i + STEPS_PER_ASK] for i in range(0, len(steps), STEPS_PER_ASK)]

        async def ask(group):
            try:
                answer = await llm.complete_json(STEP_ASK_SYSTEM, step_ask_prompt(person, group), temperature=0.0,
                                                 max_tokens=120 * len(group), agent='tool_recommendation')
            except Exception as e:                       # a limit, a timeout: keep the shortlist order
                print(f"[tool_recommendation] step matching skipped, using word relevance: {type(e).__name__}")
                return {}
            return read_step_picks(answer, group)

        picks: Dict[str, List[str]] = {}
        for result in await asyncio.gather(*(ask(g) for g in groups)):
            picks.update(result)
        return picks

    async def _person_province(self, user_profile: Optional[Dict[str, Any]]) -> Optional[str]:
        """Resolve the whole place once, retaining the Canadian province return contract."""
        p = user_profile or {}
        place = place_of(p)
        uid = p.get('id') or p.get('userId')
        if place is None and uid:
            try:
                if self.supabase is None:
                    self.supabase = get_supabase()
                if self.supabase is not None:
                    # Onboarding supplies the ID; /api/me/location saves profiles.location.
                    rows = (await asyncio.to_thread(
                        self.supabase.table('profiles').select('location').eq('id', uid).limit(1).execute)).data or []
                    if rows:
                        place = place_of(rows[0])
            except Exception as e:
                print(f"[tool_recommendation] profile location unavailable: {type(e).__name__}")
        self._place = place or Place()
        return self._place.province

    def _for_place(self, pool: List[Dict[str, Any]], place: Optional[Place] = None) -> List[Dict[str, Any]]:
        """A personal plan always has a resolved scope. With no place saved it is what works from anywhere (online,
        or across the country); with one that can't be read, nothing."""
        pool = [row for row in pool if not event_ended(row)]
        person = place or self._place or place_of({'province': self._province})
        if person is None:  # Standalone, unscoped ranking (no profile lookup requested).
            return pool
        # A college's own service is for its students, even online: one nearby (or anywhere in their province, when
        # that's all they gave) may be theirs. Any other is kept only for a step that names the school.
        somewhere = bool(person.region and not person.city)
        placed = ((t, person.reach(place_of(t))) for t in pool)
        return [{**t, 'reach': how, 'far_school': how == 'online' and not somewhere and own_students_only(t.get('name'), {})}
                for t, how in placed if how]

    async def _fetch_resource_pool(self) -> List[Dict[str, Any]]:
        """Load approved ServiceHub resources with their REAL rating figures.

        `rating` is the mean of actual community ratings and `reviews` is how
        many there are. An unrated resource gets rating=None / reviews=0 —
        never a placeholder number, so the UI can say "not yet rated" instead
        of implying social proof that does not exist.

        Cached for the run; one query for resources, one for ratings.
        """
        if self._resource_pool is not None:
            return self._resource_pool
        # Read in a worker thread: supabase-py is synchronous, and on the event
        # loop the ratings and up to thousands of resources held every other
        # request on the server while they loaded, in every plan made (bug
        # audit, 17 November 2026, item 34).
        return await asyncio.to_thread(self._load_resource_pool)

    def _load_resource_pool(self) -> List[Dict[str, Any]]:
        """_fetch_resource_pool's reads (synchronous)."""
        if self._resource_pool is not None:
            return self._resource_pool

        if self.supabase is None:
            self.supabase = get_supabase()
        if self.supabase is None:
            print("[tool_recommendation] Supabase unavailable — recommending nothing this run")
            self._resource_pool = []
            return []

        # Real ratings, aggregated per resource (read first: the pool includes
        # every rated resource).
        agg: Dict[str, Dict[str, float]] = {}
        try:
            rat = self.supabase.table('ratings').select('resource_id, overall_score').execute()
            for r in (rat.data or []):
                rid = r.get('resource_id')
                score = r.get('overall_score')
                if not rid or score is None:
                    continue
                a = agg.setdefault(rid, {'sum': 0.0, 'count': 0.0})
                a['sum'] += float(score)
                a['count'] += 1
        except Exception as e:
            # Ratings are a ranking signal, not a requirement. Missing them
            # means unrated resources, not fabricated ones.
            print(f"[tool_recommendation] ratings query failed, continuing unrated: {e}")

        # The pool: the services checked by hand on their own websites
        # (source_type 'operator') and everything people have rated. It used to
        # be the first 500 approved rows in no order, out of about 36,000
        # (mostly Ontario's open data), so suggestions came from an arbitrary
        # slice that rarely held the checked services (feedback, October 2026:
        # "This straight up doesn't work").
        base_cols = 'id, name, description, category, tags, age_ranges, image_url, is_first_party, location, geo_province, geo_lat, geo_lng, delivery'
        cols = base_cols + ', price, cost_type, currency, cost_source, source_type, source_ref, import_batch'
        try:
            try:
                checked = (self.supabase.table('resources').select(cols)
                           .eq('status', 'approved').eq('source_type', 'operator').limit(3000).execute()).data or []
            except Exception:
                # A legacy schema can still supply listings, but never partially verified costs.
                cols = base_cols
                checked = (self.supabase.table('resources').select(cols)
                           .eq('status', 'approved').eq('source_type', 'operator').limit(3000).execute()).data or []
            have = {r.get('id') for r in checked}
            rated_ids = [rid for rid in agg if rid not in have]
            rated: List[Dict[str, Any]] = []
            for i in range(0, len(rated_ids), 100):
                part = (self.supabase.table('resources').select(cols)
                        .eq('status', 'approved').in_('id', rated_ids[i:i + 100]).execute()).data or []
                rated.extend(part)
            rows: List[Dict[str, Any]] = checked + rated
            if not rows:
                rows = (self.supabase.table('resources').select(cols)
                        .eq('status', 'approved').limit(500).execute()).data or []
            rows = [r for r in rows if not is_self_listing(r)]
        except Exception as e:
            print(f"[tool_recommendation] resources query failed — recommending nothing: {e}")
            self._resource_pool = []
            return []

        pool: List[Dict[str, Any]] = []
        for r in rows:
            rid = r.get('id')
            if not isinstance(rid, str) or not re.fullmatch(r'[\w-]+', rid) or not (r.get('name') or '').strip():
                continue
            a = agg.get(rid)
            place = place_of(r) or Place()
            where = r['location'] if isinstance(r.get('location'), dict) else {}
            cost = _listed_cost(r) if cols != base_cols else None
            pool.append({
                'id': f"sh_{rid}",
                'resourceId': rid,
                'name': r['name'],
                'description': r.get('description') or '',
                'url': f"{SERVICE_HUB_URL.rstrip('/')}/resources/{rid}",
                'imageUrl': r.get('image_url'),
                **(cost or {'price': None, 'costType': None, 'usualCost': _usual_cost(r) if cols != base_cols else None}),
                # REAL figures, or honest absence.
                'rating': round(a['sum'] / a['count'], 2) if a and a['count'] else None,
                'reviews': int(a['count']) if a else 0,
                'category': r.get('category') or 'other',
                'tags': r.get('tags'),
                'ageRanges': r.get('age_ranges'),
                'type': self._tool_type_for(r.get('category')),
                'source': 'servicehub',
                # The listing's own town, to show and to choose by. Never the person's place.
                'place': ', '.join(str(v).strip() for v in (where.get('city') or where.get('town') or where.get('municipality'), where.get('province')) if v)
                         or country_name(place.country),
                'online': place.online, 'delivery': r.get('delivery'),
                'country': place.country, 'province': place.region, 'city': place.city, 'geo_lat': place.lat, 'geo_lng': place.lng,
            })

        self._resource_pool = pool
        print(f"[tool_recommendation] pool: {len(pool)} approved ServiceHub resources")
        return pool

    @staticmethod
    def _tool_type_for(category: Optional[str]) -> str:
        """Map a ServiceHub resource category onto the four buckets the UI groups by."""
        c = (category or '').lower()
        if c in ('app', 'store'):
            return 'product'
        if c in ('book', 'workshop'):
            return 'commentary'
        if c in ('therapist', 'school', 'doctor', 'support_group', 'organization', 'park', 'recreation'):
            return 'service'
        return 'other'

    async def _barrier_fit_scores(
        self,
        pool: List[Dict[str, Any]],
        barriers: List[str],
    ) -> Dict[str, float]:
        """Ask the LLM how well each real resource fits the user's barriers.

        One batched call per run, scoring resources that already exist. The
        LLM ranks; it never invents a resource. Without a key (or on failure)
        every resource scores neutral and ranking falls back to real ratings
        plus learned rewards.
        """
        if self._barrier_fit is not None:
            return self._barrier_fit

        neutral = {t['id']: 0.5 for t in pool}
        if not llm.is_enabled() or not barriers or not pool:
            self._barrier_fit = neutral
            return neutral

        # Cap the batch so the prompt stays affordable on a large catalogue.
        subset = pool[:60]
        listing = "\n".join(
            f"{i}. {t['name']} — {(t['description'] or '')[:110]}"
            for i, t in enumerate(subset)
        )
        try:
            raw = await llm.complete_text(
                system=(
                    "You rate how useful each listed resource is for a person facing "
                    "specific barriers. Return ONLY a JSON object mapping the item NUMBER "
                    "to a score from 0.0 (irrelevant) to 1.0 (highly relevant). No prose. "
                    + llm.USER_TEXT_RULE
                ),
                user=f"Barriers: {llm.user_list(barriers)}\n\nResources:\n{listing}",
                temperature=0.2,
                max_tokens=900,
                agent="tool_recommendation",
            )
            parsed = json.loads((raw or '').strip().removeprefix('```json').removeprefix('```').removesuffix('```'))
            out = dict(neutral)
            for k, v in parsed.items():
                try:
                    idx = int(k)
                    if 0 <= idx < len(subset):
                        out[subset[idx]['id']] = max(0.0, min(1.0, float(v)))
                except (ValueError, TypeError):
                    continue
            self._barrier_fit = out
            return out
        except Exception as e:
            print(f"[tool_recommendation] barrier-fit scoring skipped, ranking on ratings: {e}")
            self._barrier_fit = neutral
            return neutral

    def _blend_learned_score(
        self,
        base_score: float,
        tool_id: Optional[str],
        learned_scores: Dict[str, Dict[str, Any]],
    ) -> float:
        """Add the learned reward bias to a static relevance score.

        Formula: blended = 0.7 * base + 0.3 * normalized_learned_reward
        normalized_learned_reward = (reward_avg + 1) / 2 ∈ [0, 1]

        For tools we have no history for, learned_reward defaults to neutral
        (0.5) so the agent doesn't get punished for surfacing a brand-new
        tool that simply hasn't been judged yet.
        """
        if not tool_id:
            return base_score
        row = learned_scores.get(str(tool_id))
        if not row:
            return base_score
        try:
            raw = float(row.get('reward_avg', 0.0) or 0.0)
        except (TypeError, ValueError):
            return base_score
        # Map reward in [-1, 1] to [0, 1].
        learned_norm = max(0.0, min(1.0, (raw + 1.0) / 2.0))
        return 0.7 * base_score + 0.3 * learned_norm

    def _calculate_relevance(
        self,
        tool: Dict[str, Any],
        milestone: Dict[str, Any],
        barriers: List[str],
        fit: Optional[Dict[str, float]] = None,
    ) -> float:
        """Score one real resource against one milestone.

        Weighted from signals that all exist: the LLM's barrier-fit score, the
        resource's actual community rating, and word overlap with the
        milestone. An unrated resource contributes nothing from the rating
        term rather than defaulting to a middling score — previously
        `tool.get('rating', 3.0)` gave unrated resources a free 0.6, which is
        how hardcoded tools carrying invented 4.7s beat real ones.
        """
        # Barrier fit (LLM), neutral 0.5 when unscored.
        score = 0.55 * (fit or {}).get(tool.get('id'), 0.5)

        # Real community rating, only when the resource actually has one.
        rating = tool.get('rating')
        reviews = tool.get('reviews') or 0
        if rating is not None and reviews > 0:
            # Confidence-weighted: a 5.0 from one person counts for less than
            # a 4.5 from twenty.
            confidence = min(reviews / 10.0, 1.0)
            score += 0.30 * (float(rating) / 5.0) * confidence

        # Word overlap with what this milestone is actually about.
        milestone_text = f"{milestone.get('name', '')} {milestone.get('description', '')}".lower()
        tool_text = f"{tool.get('name', '')} {tool.get('description', '')}".lower()
        m_words = {w for w in milestone_text.split() if len(w) > 4}
        t_words = {w for w in tool_text.split() if len(w) > 4}
        if m_words and t_words:
            overlap = len(m_words & t_words) / len(m_words)
            score += 0.15 * min(overlap * 2, 1.0)

        return min(score, 1.0)
    
    async def _get_pit_stop_tools(self, barriers: List[str], *, pool: Optional[List[Dict[str, Any]]] = None,
                                  audience: Optional[str] = None) -> Dict[str, List[Dict[str, Any]]]:
        """Quick-access shelf, grouped from the same real resource pool.

        This is what fills the Pit Stop Shop on the race track. Empty groups
        stay empty — the shop shows what ResourceHub actually holds.
        """
        pit_stop: Dict[str, List[Dict[str, Any]]] = {
            'services': [], 'commentaries': [], 'products': [], 'other': [],
        }
        if pool is None:
            pool = self._for_place(await self._fetch_resource_pool())
        accepts = audience_matcher({}, audience)
        pool = [t for t in pool if accepts(t) and not t.get('far_school')]
        if not pool:
            return pit_stop

        fit = await self._barrier_fit_scores(pool, barriers)
        # Best-fitting first, so the shelf reflects this user's barriers.
        ordered = sorted(pool, key=lambda t: fit.get(t['id'], 0.5), reverse=True)

        bucket = {'service': 'services', 'commentary': 'commentaries',
                  'product': 'products', 'other': 'other'}
        for t in ordered:
            group = bucket.get(t.get('type') or 'other', 'other')
            if len(pit_stop[group]) < 4:
                pit_stop[group].append(_for_plan(t))
        return pit_stop

    async def search_tools(
        self,
        query: str,
        barriers: List[str],
        tool_type: str = 'all'
    ) -> List[Dict[str, Any]]:
        """Search the real resource pool (Magic Searchbar).

        Matches against actual ServiceHub rows. Ranking uses the real rating
        where one exists; an unrated resource is ranked on text match alone
        rather than being handed a default score.
        """
        pool = await self._fetch_resource_pool()
        if not pool:
            return []

        q = (query or '').lower().strip()
        if not q:
            return []

        wanted = None
        if tool_type != 'all':
            wanted = {'services': 'service', 'products': 'product',
                      'commentaries': 'commentary', 'other': 'other'}.get(tool_type, tool_type)

        results = []
        for tool in pool:
            if wanted and tool.get('type') != wanted:
                continue
            text = f"{tool.get('name', '')} {tool.get('description', '')}".lower()
            hits = text.count(q)
            if not hits:
                continue
            t = tool.copy()
            score = hits * 0.3
            rating, reviews = tool.get('rating'), tool.get('reviews') or 0
            if rating is not None and reviews > 0:
                score += (float(rating) / 5.0) * min(reviews / 10.0, 1.0)
            t['searchScore'] = score
            results.append(t)

        results.sort(key=lambda x: x.get('searchScore', 0), reverse=True)
        return results[:10]
