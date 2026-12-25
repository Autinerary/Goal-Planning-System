"""No-AI mode (core/no_ai.py): "a toggle that no information is going through the AI" (the team, December 2026).

What must hold for an account with the switch on (profiles.preferences.noAi): no model answers anything, a cloud
model or their own device's; no summary of them is embedded, and the sweep takes their vector out; sharing an agent,
which needs an AI check, is refused; the fine-tuning exports leave their rows out; and when the switch can't be
read, the request is treated as No-AI. For everyone else nothing changes. And every place in this code that sends
words to a model is one of the few this test names, each behind the guard: a new one fails here until it is too.

Run from backend/:  python -m unittest tests.test_no_ai -v
"""
import asyncio
import base64
import importlib.util
import json
import os
import re
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from core import device_llm, llm, no_ai, model_registry as registry

BACKEND = Path(__file__).resolve().parent.parent
ON = "11111111-1111-4111-8111-111111111111"
OFF = "22222222-2222-4222-8222-222222222222"


def token_for(sub):
    part = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
    return f"{part({'alg': 'HS256'})}.{part({'sub': sub, 'role': 'authenticated'})}.not-signed"


class Query:
    """A stand-in for one supabase-py query: remembers what was asked, answers from the table's rows."""

    def __init__(self, db, table):
        self.db, self.table, self.filters, self.deleting, self.window = db, table, [], False, None

    def select(self, *_a, **_k):
        return self

    def delete(self):
        self.deleting = True
        return self

    def eq(self, column, value):
        self.filters.append((column, value))
        return self

    def limit(self, _n):
        return self

    def order(self, *_a, **_k):
        return self

    def range(self, start, end):
        self.window = (start, end)
        return self

    def execute(self):
        self.db.calls.append((self.table, "delete" if self.deleting else "select", tuple(self.filters)))
        if self.db.fail:
            raise RuntimeError("the database didn't answer")
        rows = list(self.db.tables.get(self.table, []))
        for column, value in self.filters:
            if column == "preferences->>noAi":
                rows = [r for r in rows if str((r.get("preferences") or {}).get("noAi")).lower() == value]
            else:
                rows = [r for r in rows if str(r.get(column)) == str(value)]
        if self.deleting:
            self.db.tables[self.table] = [r for r in self.db.tables.get(self.table, []) if r not in rows]
            return SimpleNamespace(data=rows)
        if self.window:
            rows = rows[self.window[0]:self.window[1] + 1]
        return SimpleNamespace(data=rows)


class FakeDB:
    def __init__(self, fail=False):
        self.fail, self.calls = fail, []
        self.tables = {
            "profiles": [{"id": ON, "preferences": {"noAi": True, "audience": "self"}},
                         {"id": OFF, "preferences": {"audience": "self"}}],
            "pattern_user_embeddings": [{"user_id": ON, "goals": []}, {"user_id": OFF, "goals": []}],
        }

    def table(self, name):
        return Query(self, name)


def with_db(db):
    return mock.patch("database.supabase_client.get_supabase", return_value=db)


class TheSwitch(unittest.TestCase):
    def test_only_a_real_true_counts(self):
        self.assertTrue(no_ai.switch_in({"noAi": True}))
        self.assertTrue(no_ai.switch_in('{"noAi": true}'))
        for prefs in ({}, {"noAi": False}, {"noAi": "true"}, {"noAi": 1}, None, "not json", [], "[]"):
            self.assertFalse(no_ai.switch_in(prefs), prefs)

    def test_it_is_read_from_the_account(self):
        db = FakeDB()
        self.assertTrue(no_ai.read(ON, db))
        self.assertFalse(no_ai.read(OFF, db))
        self.assertFalse(no_ai.read("33333333-3333-4333-8333-333333333333", db), "an account with no profile row")

    def test_no_database_is_no_switch_but_one_that_does_not_answer_is_on(self):
        with with_db(None):
            self.assertFalse(no_ai.read(ON))
        self.assertTrue(no_ai.read(OFF, FakeDB(fail=True)), "we can't tell, so no model is used")

    def test_the_account_in_a_token(self):
        self.assertEqual(no_ai.account_in(token_for(ON)), ON)
        for bad in (None, "", "abc", "a.b", "a.b.c", token_for("not-an-id"), token_for(None), f"x.{'!' * 8}.y"):
            self.assertIsNone(no_ai.account_in(bad), bad)

    def test_it_is_read_once_per_request(self):
        db = FakeDB()
        with with_db(db), no_ai.acting_for(ON):
            self.assertTrue(no_ai.blocked())
            self.assertTrue(no_ai.blocked())
            self.assertTrue(no_ai.is_on(ON))
        self.assertEqual(len(db.calls), 1)

    def test_nobody_in_particular_is_not_blocked(self):
        with with_db(FakeDB()) as db:
            self.assertFalse(no_ai.blocked())
            self.assertFalse(no_ai.is_on(None))
            db.assert_not_called()

    def test_accounts_on_and_leaving_their_rows_out(self):
        db = FakeDB()
        db.tables["profiles"].append({"id": "x", "preferences": {"noAi": "true"}})   # a string is not the switch
        off = no_ai.accounts_on(db)
        self.assertEqual(off, {ON})
        rows = [{"user_id": ON, "n": 1}, {"user_id": OFF, "n": 2}, {"user_id": None, "n": 3}]
        self.assertEqual([r["n"] for r in no_ai.without(rows, off)], [2, 3])
        with self.assertRaises(RuntimeError):
            no_ai.accounts_on(FakeDB(fail=True))


class NoModelAnswers(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {"OPENAI_API_KEY": "sk-test", "OPENAI_MODEL": "gpt-4o-mini"}, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_for_everyone_else_a_model_still_answers(self):
        with with_db(FakeDB()), no_ai.acting_for(OFF):
            model, _effort = llm.resolve()
            self.assertIsNotNone(model)
            self.assertTrue(llm.is_enabled())
            self.assertFalse(llm.no_model_here())

    def test_with_the_switch_on_no_model_answers(self):
        with with_db(FakeDB()), no_ai.acting_for(ON):
            self.assertEqual(llm.resolve()[0], None)
            self.assertEqual(llm.resolve("path_planning")[0], None)
            self.assertFalse(llm.is_enabled())
            self.assertTrue(llm.no_model_here())
            self.assertIsNone(asyncio.run(llm.complete_text("system", "what they typed")))
            self.assertIsNone(asyncio.run(llm.complete_json("system", "what they typed")))

    def test_not_a_model_they_chose_and_not_their_own_device(self):
        selection = llm.parse_selection({"model": "gpt-4o-mini"})
        with with_db(FakeDB()), no_ai.acting_for(ON), llm.use_selection(selection, actor=ON, verified=True):
            self.assertIsNone(llm.resolve()[0])
            sent = []

            async def send(message):
                sent.append(message)

            with device_llm.use_device(device_llm.DeviceRelay(send)):
                self.assertIsNone(llm.resolve()[0])
                self.assertFalse(llm.is_enabled())
                self.assertIsNone(asyncio.run(llm.complete_text("system", "what they typed")))
            self.assertEqual(sent, [], "nothing went to their device")

    def test_when_the_switch_cannot_be_read_no_model_answers(self):
        with with_db(FakeDB(fail=True)), no_ai.acting_for(OFF):
            self.assertIsNone(llm.resolve()[0])

    def test_the_safety_check_has_nowhere_to_send_words(self):
        from core import moderation
        with with_db(FakeDB()):
            with no_ai.acting_for(ON):
                self.assertEqual(moderation.where_words_go(), "none")
            with no_ai.acting_for(OFF):
                self.assertEqual(moderation.where_words_go(), "openai")


class TheAssistant(unittest.TestCase):
    def test_it_says_no_ai_mode_is_on_and_still_answers_a_crisis_by_its_rules(self):
        from api.routes import assistant

        def ask(words):
            req = assistant.ChatRequest(messages=[assistant.ChatMessage(role="user", content=words)])
            return asyncio.run(assistant.chat(req, actor=ON))

        # Exercise the route, not the wording of the old unconfigured apology.
        with mock.patch.object(assistant.moderation, "enabled", return_value=True), \
             mock.patch.object(llm, "complete_chat") as model, no_ai.acting_for(ON, on=True):
            ordinary = ask("Help me plan my day")
            self.assertTrue(ordinary["noAi"])
            self.assertEqual(ordinary["reply"], no_ai.REFUSED)
            care = ask("I don't want to be alive anymore")
            self.assertEqual(care["reply"], assistant.moderation.CARE_REPLY)
            self.assertTrue(care["safety"]["care"])
            self.assertIsNone(care["model"])
            model.assert_not_called()


class NothingIsEmbedded(unittest.TestCase):
    def agent(self):
        from core.agents.pattern_recognition_agent import PatternRecognitionAgent
        agent = PatternRecognitionAgent()
        calls = []

        async def create(**kwargs):
            calls.append(kwargs)
            return SimpleNamespace(data=[SimpleNamespace(embedding=[0.0] * 1536)])

        agent._openai_client = SimpleNamespace(embeddings=SimpleNamespace(create=create))
        agent.initialized = True
        return agent, calls

    def embed(self, agent):
        return asyncio.run(agent._generate_embedding(profile={}, goals=["Get a job"], barriers=["adhd"]))

    def test_everyone_else_is_embedded_as_before(self):
        agent, calls = self.agent()
        with with_db(FakeDB()), no_ai.acting_for(OFF):
            self.assertIsNotNone(self.embed(agent))
        self.assertEqual(len(calls), 1)

    def test_with_the_switch_on_nothing_is_sent(self):
        agent, calls = self.agent()
        with with_db(FakeDB()), no_ai.acting_for(ON):
            self.assertIsNone(self.embed(agent))
        self.assertEqual(calls, [])

    def test_nor_for_work_asked_to_be_done_without_ai(self):
        # A journal entry saved "without AI" used to send the profile summary all the same.
        agent, calls = self.agent()
        with with_db(FakeDB()), no_ai.acting_for(OFF), llm.without_a_model():
            self.assertIsNone(self.embed(agent))
        self.assertEqual(calls, [])

    def test_the_sweep_takes_their_vector_out_and_rebuilds_everyone_elses(self):
        from core import pattern_reindex
        indexed = []

        class Orchestrator:
            async def index_user(self, **kwargs):
                indexed.append(kwargs["user_id"])
                return True

        db = FakeDB()
        db.tables.update({"user_barriers": [], "user_paths": []})
        self.assertFalse(asyncio.run(pattern_reindex.reindex_user(db, Orchestrator(), ON)))
        self.assertEqual([r["user_id"] for r in db.tables["pattern_user_embeddings"]], [OFF], "theirs is gone")
        self.assertEqual(indexed, [])
        self.assertTrue(asyncio.run(pattern_reindex.reindex_user(db, Orchestrator(), OFF)))
        self.assertEqual(indexed, [OFF])


class SharingAnAgent(unittest.TestCase):
    def test_the_ai_check_is_not_run_and_nothing_is_shared(self):
        from api.routes import shared_agents as sa
        agent = sa.AgentIn(name="Sensory check", purpose="Spots noise, light and crowds in a step.",
                           instructions="Look at the step and say what might be loud or bright.", sees=[])
        posts = []

        def post(url, payload, key):
            posts.append(payload)
            return {"results": [{"flagged": False, "categories": {}}]}

        fine = {"passed": True, "why": ""}
        # The other checks have their own tests (tests/test_shared_agents.py); here they pass, so only the AI one decides.
        with mock.patch.dict(os.environ, {"OPENAI_API_KEY": "sk-test"}), \
                mock.patch.object(sa, "known_names", return_value=[]), \
                mock.patch.object(sa, "crowd_check", return_value=fine), \
                mock.patch.object(sa, "audience_check", return_value=fine), \
                mock.patch.object(sa, "lineage_check", return_value=fine):
            with with_db(FakeDB()), no_ai.acting_for(ON):
                harm = sa.run_checks(SimpleNamespace(), ON, agent, post)["harm"]
                self.assertFalse(harm["passed"])
                self.assertIn("No-AI mode is on", harm["why"])
                self.assertEqual(posts, [], "nothing went to the moderation service")
            with with_db(FakeDB()), no_ai.acting_for(OFF):
                self.assertTrue(sa.run_checks(SimpleNamespace(), OFF, agent, post)["harm"]["passed"])
                self.assertEqual(len(posts), 1)


class TheMiddleware(unittest.TestCase):
    def run_request(self, method, token):
        seen = {}

        async def app(scope, receive, send):
            seen["caller"] = no_ai._caller.get()
            seen["memo"] = dict(no_ai._memo.get() or {})
            seen["blocked"] = no_ai.blocked()

        headers = [(b"authorization", f"Bearer {token}".encode())] if token else []
        db = FakeDB()
        with with_db(db):
            asyncio.run(no_ai.NoAiMiddleware(app)({"type": "http", "method": method, "headers": headers}, None, None))
        return seen, db

    def test_a_request_that_changes_something_reads_the_switch_first(self):
        seen, db = self.run_request("POST", token_for(ON))
        self.assertEqual(seen["caller"], ON)
        self.assertEqual(seen["memo"], {ON: True})
        self.assertTrue(seen["blocked"])
        self.assertEqual(len(db.calls), 1, "once, before the route, and not again inside it")

    def test_a_request_that_only_reads_looks_it_up_only_if_a_model_is_reached(self):
        seen, db = self.run_request("GET", token_for(OFF))
        self.assertEqual(seen["memo"], {})
        self.assertFalse(seen["blocked"])
        self.assertEqual(len(db.calls), 1, "read when asked, inside the request")

    def test_signed_out_and_made_up_tokens_name_nobody(self):
        for token in (None, "abc", token_for("someone")):
            seen, db = self.run_request("POST", token)
            self.assertIsNone(seen["caller"])
            self.assertFalse(seen["blocked"])
            self.assertEqual(db.calls, [])

    def test_nothing_is_left_behind_after_the_request(self):
        self.run_request("POST", token_for(ON))
        self.assertIsNone(no_ai._caller.get())
        self.assertIsNone(no_ai._memo.get())

    def test_a_slow_database_does_not_hold_the_request(self):
        import time
        seen = {}

        async def app(scope, receive, send):
            seen["blocked"] = no_ai.blocked()

        def slow(_user_id, _sb=None):
            time.sleep(0.4)
            return False

        with mock.patch.object(no_ai, "read", side_effect=slow), mock.patch.object(no_ai, "READ_SECONDS", 0.05):
            started = time.monotonic()
            asyncio.run(no_ai.NoAiMiddleware(app)(
                {"type": "http", "method": "POST", "headers": [(b"authorization", f"Bearer {token_for(OFF)}".encode())]}, None, None))
            waited = time.monotonic() - started
        self.assertTrue(seen["blocked"], "not read in time: the request goes on without AI")
        self.assertLess(waited, 2.0)

    def test_it_is_installed(self):
        main = (BACKEND / "main.py").read_text()
        self.assertIn("app.add_middleware(NoAiMiddleware)", main)
        self.assertLess(main.index("app.add_middleware(NoAiMiddleware)"), main.index("CORSMiddleware,"),
                        "added before CORS, so CORS stays outermost")


class TheTrainingExports(unittest.TestCase):
    def helper(self, relative):
        """The helper as each script defines it, without running the script."""
        source = (BACKEND / relative).read_text()
        start = source.index("def _without_no_ai(sb, rows):")
        end = source.index("\n\n\n", start)
        scope = {}
        exec(source[start:end], scope)
        return scope["_without_no_ai"]

    def test_both_scripts_leave_their_rows_out(self):
        rows = [{"user_id": ON, "id": 1}, {"user_id": OFF, "id": 2}]
        for script in ("scripts/export_reflections_for_lora.py", "scripts/modal_app.py"):
            kept = self.helper(script)(FakeDB(), rows)
            self.assertEqual([r["id"] for r in kept], [2], script)
            with self.assertRaises(RuntimeError, msg=f"{script}: stops when it can't tell"):
                self.helper(script)(FakeDB(fail=True), rows)

    def test_every_fetch_of_reflections_goes_through_it(self):
        for script in ("scripts/export_reflections_for_lora.py", "scripts/modal_app.py"):
            source = (BACKEND / script).read_text()
            fetches = source.count('sb.table("reflections")')
            self.assertGreaterEqual(fetches, 1, script)
            self.assertEqual(source.count("_without_no_ai(sb, rows)") - 1, fetches, f"{script}: one filter per fetch")


class EveryWayToAModel(unittest.TestCase):
    """The places in the app's code (api/, core/, main.py) that send words to a model. Each is behind the guard:
    core/llm.py's resolve(), which every agent and the device relay go through, or no_model_here() / no_ai directly.
    A new place fails this test until it is added here, with its guard."""

    SENDS = re.compile(r"chat\.completions\.create|embeddings\.create|/v1/moderations|initiate_chat\(|"
                       r"api\.openai\.com|generativelanguage|aiplatform|google_embedding_url\(|AsyncOpenAI\(|OpenAI\(")
    GUARDED = {
        "core/llm.py": "no_model_here()",
        "core/agents/pattern_recognition_agent.py": "llm.no_model_here()",
        "core/moderation.py": "llm.resolve()",
        "api/routes/shared_agents.py": "no_ai.is_on(user_id)",
        "core/autogen_orchestrator.py": "llm.no_model_here()",
        # The list of providers and their addresses; nothing is sent from here.
        "core/model_registry.py": None,
        # The person's own device, as one more client of core/llm.py: used only when resolve() picks it, which it
        # doesn't for a No-AI account, and its sockets refuse such an account before any work (below).
        "core/device_llm.py": None,
    }

    def test_only_the_guarded_places_reach_a_model(self):
        found = set()
        for folder in ("api", "core"):
            for path in (BACKEND / folder).rglob("*.py"):
                if self.SENDS.search(path.read_text()):
                    found.add(path.relative_to(BACKEND).as_posix())
        if self.SENDS.search((BACKEND / "main.py").read_text()):
            found.add("main.py")
        self.assertEqual(found - set(self.GUARDED), set(), "a new place sends words to a model: guard it, then add it here")
        for name, guard in self.GUARDED.items():
            if guard:
                self.assertIn(guard, (BACKEND / name).read_text(), f"{name} lost its guard")

    def test_the_moderation_service_is_only_asked_when_a_model_answers(self):
        source = (BACKEND / "core/moderation.py").read_text()
        # moderation_flags is called only where the words already go to OpenAI ("openai"), which resolve() decides.
        for call in re.finditer(r"^(.*)moderation_flags\(", source, re.M):
            if call.group(1).strip().startswith(("def ", "async def ")):
                continue
            before = source[max(0, call.start() - 400):call.start()]
            self.assertIn('"openai"', before, "moderation_flags must stay behind the where == \"openai\" check")

    def test_device_jobs_and_training_tools_refuse(self):
        device = (BACKEND / "api/routes/device.py").read_text()
        self.assertEqual(device.count("await asyncio.to_thread(no_ai.read, actor)"), 2, "both sockets check before any work")
        training = (BACKEND / "api/routes/training.py").read_text()
        self.assertEqual(training.count("no_ai.is_on, user_id"), 2, "the scrubber and the approval both check")


if __name__ == "__main__":
    unittest.main()
