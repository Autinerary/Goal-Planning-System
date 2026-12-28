"""Tool Recommendation reads the step (28 October 2026): a word-relevance shortlist, then a model picks from it,
a few steps per call. No real model or database here: the pool is handed in and the model is a stand-in.

Run from backend/:  python -m unittest tests.test_tool_step_matching -v
"""
import asyncio
import json
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from core.event_dates import event_ended
from core.agents.tool_recommendation_agent import (STEP_PICKS, STEPS_PER_ASK, ToolRecommendationAgent, bm25_order,
                                                    cost_order, read_step_picks)


def _svc(rid, name, description, category="Support Group", cost=None):
    return {"id": f"sh_{rid}", "resourceId": rid, "name": name, "description": description, "category": category,
            "type": "service", "rating": None, "reviews": 0, "costType": cost, "province": "ON",
            "sourceType": "operator", "costSource": "listed"}


class EventDates(unittest.TestCase):
    def test_shared_dates_and_recommendation_pool(self):
        examples = Path(__file__).parent / 'data' / 'event_dates.json'
        for today, ended, name, description in json.loads(examples.read_text(encoding='utf-8')):
            with self.subTest(today=today, description=description):
                row = _svc('event', name, description)
                self.assertEqual(event_ended(row, date.fromisoformat(today)), ended)
        old = _svc('old', 'ADHD conference', 'October 24–25, 2020')
        future = _svc('future', 'ADHD conference', 'October 24–25, 2099')
        self.assertEqual(_agent()._for_place([old, future]), [future])


POOL = [
    _svc("college", "Northern College Accessibility Services", "Academic accommodations for college students with autism and ADHD", "Education Support"),
    _svc("swim", "Adapted Swim Lessons", "Adapted swimming lessons with instructors trained to teach autistic children", "Swimming"),
    _svc("ride", "Therapeutic Riding Centre", "Therapeutic horseback riding for children with autism", "Horseback Riding"),
    _svc("odsp", "Community Legal Clinic", "Help with ODSP applications and appeals for people with low incomes", "Legal & Future Planning"),
    _svc("respite", "Respite Services", "Respite for families of autistic children so parents get a break", "Social Services"),
]
SWIM = {"id": "m_swim", "name": "Find adapted swimming lessons", "description": "Swimming lessons with instructors trained to teach autistic children."}


def _agent():
    agent = ToolRecommendationAgent()
    agent._resource_pool = [dict(t) for t in POOL]
    agent._province = None
    return agent


class ShortlistTests(unittest.TestCase):
    def test_word_relevance_puts_the_steps_own_kind_of_service_first(self):
        order = bm25_order(POOL, "Find adapted swimming lessons for autistic children")
        self.assertEqual(order[0]["resourceId"], "swim")
        order = bm25_order(POOL, "Get help with an ODSP application or appeal")
        self.assertEqual(order[0]["resourceId"], "odsp")

    def test_an_empty_pool_gives_nothing(self):
        self.assertEqual(bm25_order([], "anything"), [])


class ListingCostTests(unittest.TestCase):
    def test_trusted_free_then_cheapest_then_paid_then_unknown_with_stable_ties(self) -> None:
        listed = {"sourceType": "operator", "costSource": "listed"}
        tools = [
            {"name": "unknown", "price": None, "costType": None},
            dict(listed, name="paid no price", costType="paid"),
            dict(listed, name="120", price=120, costType="paid"),
            dict(listed, name="free", costType="free"),
            {"name": "40", "price": "40.00", "source_type": "operator", "cost_source": "listed", "cost_type": "paid"},
            dict(listed, name="zero", price=0),
            {"name": "vendor", "type": "product", "sourceType": "vendor", "price": 40},
        ]
        self.assertEqual([t["name"] for t in cost_order(tools)],
                         ["free", "zero", "40", "vendor", "120", "paid no price", "unknown"])

    def test_fees_by_income_come_after_usually_free_and_before_a_price(self) -> None:
        # A US health center (scripts/import-health-centers.mjs), as listed and as a plan keeps it.
        center = {"category": "Doctor", "source_type": "open_data", "source_ref": "hrsa:example", "tags": ["income_based_fees"]}
        kept = {"price": None, "costType": None, "usualCost": "income"}
        park = {"category": "Park", "costType": "free"}
        priced = {"sourceType": "operator", "costSource": "listed", "costType": "paid", "price": 5}
        unknown = {"category": "Doctor", "tags": []}
        self.assertEqual(cost_order([unknown, priced, center, kept, park]), [park, center, kept, priced, unknown])

    def test_untrusted_amounts_and_contradictions_never_beat_a_listed_paid_service(self) -> None:
        direct = {"sourceType": "operator", "costSource": "listed"}
        paid = dict(direct, costType="paid")
        # Evidence that a service is free, without proof, is “usually free, check first”: after a listed free
        # one, before a price (free first is what the team asked for). It never becomes a price of zero.
        guesses = [{"costType": "free", "price": 0}, dict(direct, source_ref="", costType="free")]
        listed_free = dict(direct, costType="free")
        self.assertEqual(cost_order([paid, *guesses, listed_free]), [listed_free, *guesses, paid])
        invalid = [
            {"price": "2"}, {"tags": ["free_first_visit"]},
            dict(direct, costSource="usual", price=0), dict(direct, costSource="estimated", price=1),
            dict(direct, sourceType="openstreetmap", price=0), dict(direct, sourceRef="operator:sample", price=0),
            dict(direct, importBatch="bulk", price=0),
            dict(direct, import_batch="new", price=3), dict(direct, cost_source="usual", price=0),
            dict(direct, source_type="community", price=0), dict(direct, costType="free", cost_type="paid"),
            dict(direct, costType="free", price=12), dict(direct, costType="paid", price="0.00"),
            dict(direct, costType="free", tags=["paid"]), dict(direct, price=10, tags=["free"]),
            {"kind": "product", "sourceType": "vendor", "costType": "free"},
            {"type": "product", "sourceType": "vendor", "price": 0, "source_ref": "operator:sample"},
        ]
        for price in (False, True, "", " ", "1e3", -1, "0.001", "0x0", "123456789", float('nan'), float('inf'), [], {}):
            invalid.append(dict(direct, price=price))
        self.assertEqual(cost_order([*invalid, paid]), [paid, *invalid])


class ReadingTheAnswerTests(unittest.TestCase):
    def test_numbers_become_services_and_anything_else_is_ignored(self):
        steps = [({"id": "a"}, POOL[:3]), ({"id": "b"}, POOL[3:])]
        got = read_step_picks({"S1": [2, "1", 2, 9, "x", None], "S2": []}, steps)
        self.assertEqual(got, {"a": ["sh_swim", "sh_college"], "b": []})
        self.assertEqual(read_step_picks("not a dict", steps), {})
        many = read_step_picks({"S1": [1, 2, 3, 1, 2, 3]}, [({"id": "a"}, POOL[:3])])
        self.assertLessEqual(len(many["a"]), STEP_PICKS)


class StepMatchingTests(unittest.TestCase):
    def test_the_models_picks_come_first(self):
        agent = _agent()
        assert agent._resource_pool is not None
        agent._resource_pool.extend([_svc('pool2', 'Swimming lessons', 'Second pool'),
                                     _svc('pool3', 'Adapted swimming', 'Third pool')])

        async def answer(system, user, **kw):
            return {"S1": [3, 1]}                    # whatever the shortlist order, the model's own order wins

        with mock.patch("core.llm.is_enabled", return_value=True), mock.patch("core.llm.complete_json", side_effect=answer):
            tools = asyncio.run(agent._find_relevant_tools(SWIM, ["Autism"], {}))
        shortlist = agent._shortlist(agent._for_place(agent._resource_pool), SWIM, ["Autism"])
        self.assertEqual([t["id"] for t in tools[:2]], [shortlist[2]["id"], shortlist[0]["id"]])
        self.assertTrue(all("relevanceScore" in t for t in tools))   # the confidence formula still has its scores
        self.assertEqual(len(tools), 2, 'a shorter decision must not be padded')

    def test_no_step_match_is_not_a_popularity_contest(self):
        agent = _agent()
        assert agent._resource_pool is not None
        step = {'id': 'bus', 'name': 'Compare bus fares for the commute', 'description': 'Student with ADHD'}
        agent._resource_pool.append(dict(_svc('app', 'Reminder app', 'For students with ADHD'), rating=5, reviews=100))
        with mock.patch('core.llm.is_enabled', return_value=False):
            self.assertEqual(asyncio.run(agent._find_relevant_tools(step, ['ADHD'], {})), [])
            agent._resource_pool.append(_svc('fare', 'Transit planner', 'Look up your route'))
            tools = asyncio.run(agent._find_relevant_tools(step, ['ADHD'], {}))
            self.assertEqual([t['resourceId'] for t in tools], ['fare'])

    def test_explicit_no_match_is_not_a_model_failure(self):
        with mock.patch('core.llm.is_enabled', return_value=True), mock.patch('core.llm.complete_json', return_value={'S1': []}):
            self.assertEqual(asyncio.run(_agent()._find_relevant_tools(SWIM, ['Autism'], {})), [])

    def test_a_plan_makes_one_call_per_group_of_steps(self):
        agent = _agent()
        calls = []

        async def answer(system, user, **kw):
            if system.startswith("You match the steps"):      # not the existing "how it helps" call
                calls.append(user)
            return {}

        async def pool():                               # recommend_tools reloads the pool each run
            return [dict(t) for t in POOL]

        agent._fetch_resource_pool = pool
        steps = [dict(SWIM, id=f"m{i}") for i in range(9)]
        with mock.patch("core.llm.is_enabled", return_value=True), mock.patch("core.llm.complete_json", side_effect=answer), \
             mock.patch("core.llm.complete_text", return_value="{}"), \
             mock.patch("core.learning.get_tool_outcome_scores", new=mock.AsyncMock(return_value={})):
            asyncio.run(agent.recommend_tools(user_profile={"province": "ON"}, milestones=steps, barriers=["Autism"]))
        self.assertEqual(len(calls), -(-9 // STEPS_PER_ASK))          # 9 steps, 4 a call: 3 calls, not 9
        self.assertIn("<user_text>Autism</user_text>", calls[0])      # the person's words are fenced

    def test_without_a_usable_answer_the_shortlist_order_stands(self):
        for failure in (None, {"S1": "nonsense"}, RuntimeError("Too many requests")):
            agent = _agent()

            async def answer(system, user, **kw):
                if isinstance(failure, Exception):
                    raise failure
                return failure

            with mock.patch("core.llm.is_enabled", return_value=True), mock.patch("core.llm.complete_json", side_effect=answer):
                tools = asyncio.run(agent._find_relevant_tools(SWIM, ["Autism"], {}))
            self.assertEqual(tools[0]["resourceId"], "swim", failure)

    def test_with_the_model_off_nothing_is_asked(self):
        agent = _agent()
        with mock.patch("core.llm.is_enabled", return_value=False), \
             mock.patch("core.llm.complete_json", side_effect=AssertionError("the model was asked")):
            tools = asyncio.run(agent._find_relevant_tools(SWIM, ["Autism"], {}))
        self.assertEqual(tools[0]["resourceId"], "swim")


if __name__ == "__main__":
    unittest.main()
