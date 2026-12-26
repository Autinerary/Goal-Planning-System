"""Offline checks for the rolling usage meter, including Vertex's OpenAI-format replies."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from core import budget, llm


ACTOR = "meter-test"
LITE = "gemini-flash-lite"
RATES = {"in": 0.33, "out": 2.75}


class MeterTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock(return_value=None)
        # Keep the real record/insert path, but never start a worker or look up a database.
        state = patch.multiple(
            budget, get_supabase=self.client, _writer=SimpleNamespace(submit=lambda job: job()),
            _usage={}, _ledger_ok=None, PRICING={}, PRICING_ERROR=None,
            TOKENS_PER_DAY=50_000, SPEND_PER_DAY_USD=None, REQUESTS_PER_MINUTE=30,
        )
        state.start()
        self.addCleanup(state.stop)

    def prices(self, entries):
        with patch.object(budget, "os") as settings:
            settings.getenv.return_value = "" if entries is None else json.dumps(entries)
            budget.PRICING = budget._load_pricing()

    def ledger(self):
        self.client.return_value = Mock()
        table = self.client.return_value.table.return_value
        return table.select.return_value.gte.return_value.eq.return_value.execute

    def test_vertex_counts_thinking_once_and_prices_the_split_not_the_total(self):
        self.prices({"google/gemini-3.5-flash-lite": RATES})
        usage = SimpleNamespace(prompt_tokens=40_000, completion_tokens=8_000,
                                completion_tokens_details=SimpleNamespace(reasoning_tokens=395))
        with llm.use_selection(None, actor=ACTOR, verified=True):
            llm._record(llm.registry.MODELS[LITE], SimpleNamespace(usage=usage))
        meter = budget.snapshot(ACTOR)
        self.assertEqual(meter["tokens_today"], 48_395)
        self.assertEqual(meter["tokens_remaining"], 1_605)
        self.assertEqual(meter["usd_today"], 0.036286)
        self.assertEqual(meter["unpriced_calls"], 0)

    def test_exact_registry_aliases_and_operator_price_change(self):
        for model, wire, rates, expected in (
            (LITE, "google/gemini-3.5-flash-lite", RATES, 0.03628625),
            ("gemini-flash", "google/gemini-3.8-flash", {"in": 0.83, "out": 4.13}, 0.06787135),
            ("gemini-flash", "google/gemini-3.8-flash", {"in": 1.65, "out": 8.25}, 0.13525875),
        ):
            self.assertEqual(llm.registry.wire_name(llm.registry.MODELS[model]), wire)
            for key in (model, wire, wire.removeprefix("google/")):
                with self.subTest(key=key, rates=rates):
                    self.prices({key: rates})
                    self.assertAlmostEqual(budget.cost_usd(model, 40_000, 8_395), expected, places=10)
                    self.assertIsNone(budget.cost_usd("gpt-4o-mini", 1, 1))

    def test_bad_rate_or_wrong_units_do_not_turn_into_a_price(self):
        for bad in (
            {"in": 0.33}, {"out": 2.75}, {"in": 0.00000033, "out": 0.00000275},
            {"in": 0.00033, "out": 0.00275}, {**RATES, "unit": "per_token"},
            {**RATES, "out": None}, {**RATES, "in": "0.33"},
            {**RATES, "in": True}, {**RATES, "out": -1}, {**RATES, "in": 0},
            {**RATES, "out": float("inf")}, {**RATES, "in": float("nan")},
        ):
            with self.subTest(bad=bad):
                self.prices({LITE: bad, "other": {"in": 1, "out": 2}})
                self.assertIsNotNone(budget.PRICING_ERROR)
                self.assertIsNone(budget.cost_usd(LITE, 40_000, 8_395))
                self.assertEqual(budget.cost_usd("other", 1, 1), 0.000003)

    def test_no_prices_means_tokens_only_until_the_unpriced_call_expires(self):
        self.prices(None)
        with patch.object(budget, "time") as clock:
            clock.time.return_value = 1_000
            budget.record(ACTOR, LITE, 100, 50)
            self.assertIsNone(budget.snapshot(ACTOR)["usd_today"])
            self.prices({LITE: RATES})
            clock.time.return_value += 60
            budget.record(ACTOR, LITE, 40_000, 8_395)
            self.assertIsNone(budget.snapshot(ACTOR)["usd_today"])
            clock.time.return_value = 1_001 + budget.DAY_SECONDS
            self.assertEqual(budget.snapshot(ACTOR)["usd_today"], 0.036286)

    def test_openai_subtotal_is_not_a_total_but_both_guards_still_apply(self):
        self.prices({"gpt-4o-mini": {"in": 1, "out": 2}})
        budget.record(ACTOR, "gpt-4o-mini", 2_000, 0)
        budget.record(ACTOR, LITE, 38_000, 8_395)
        meter = budget.snapshot(ACTOR)
        self.assertEqual(meter["tokens_today"], 48_395)
        self.assertIsNone(meter["usd_today"])
        self.assertEqual(meter["unpriced_calls"], 1)
        budget.SPEND_PER_DAY_USD = 0.002
        for planned, limit in ((1, "spend_per_day"), (1_606, "tokens_per_day")):
            with self.assertRaises(budget.LimitExceeded) as caught:
                budget.check(ACTOR, LITE, planned)
            self.assertEqual(caught.exception.limit, limit)

    def test_null_cost_survives_a_ledger_reload_even_after_prices_are_set(self):
        read = self.ledger()
        budget.record(ACTOR, LITE, 38_000, 8_395, verified=True)
        row = self.client.return_value.table.return_value.insert.call_args.args[0]
        self.assertIsNone(row["cost_usd"])
        read.return_value.data = [{"total_tokens": 46_395, **row}, {"total_tokens": 2_000, "cost_usd": "0.002"}]
        self.prices({LITE: RATES})
        meter = budget.snapshot(ACTOR, verified=True)
        self.assertTrue(meter["durable"])
        self.assertEqual(meter["tokens_today"], 48_395)
        self.assertIsNone(meter["usd_today"])
        self.assertIsNone(budget.snapshot(ACTOR, verified=True)["usd_today"])
        self.assertEqual(read.call_count, 1)
        budget.SPEND_PER_DAY_USD = 0.002
        with self.assertRaises(budget.LimitExceeded):
            budget.check(ACTOR, LITE, 1, verified=True)

    def test_missing_ledger_data_is_not_cached_as_an_empty_day(self):
        self.prices({LITE: RATES})
        read = self.ledger()
        read.return_value.data = None
        self.assertIsNone(budget.snapshot(ACTOR, verified=True)["usd_today"])
        read.return_value.data = [{"total_tokens": 48_395, "cost_usd": 0.036286}]
        self.assertEqual(budget.snapshot(ACTOR, verified=True)["usd_today"], 0.036286)
        self.assertEqual(read.call_count, 2)