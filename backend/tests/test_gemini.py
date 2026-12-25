"""Gemini on Google Cloud (core/model_registry.py, core/llm.py; docs/gemini.md). Offline: a stand-in server on this
computer takes the calls, and the key is made up.

What must hold: once Google's key is set its models answer in place of OpenAI's, whatever anyone chose before, and
taking it away brings OpenAI's back; the key goes only in Google's own header; an answer cut off before its first word is
"no words", not a crash; what thinking costs is counted; the safety check runs in full on Gemini, and the words reach no
second company; and nothing a child's account does reaches it.

Run from backend/:  python -m unittest tests.test_gemini -v
"""
import asyncio
import base64
import contextlib
import json
import os
import threading
import time
import unittest
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
from unittest import mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.routes import assistant, stream
from core import child_accounts, device_llm, llm, model_registry as registry, moderation, no_ai, pattern_reindex
from core.agents import pattern_recognition_agent as pattern

KEY = "made-up-google-key"
SETTINGS = ("GOOGLE_VERTEX_API_KEY", "GOOGLE_VERTEX_PROJECT", "GOOGLE_VERTEX_LOCATION", "GOOGLE_VERTEX_BASE_URL",
            "OPENAI_API_KEY", "OPENAI_MODEL", "ANTHROPIC_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY",
            "LOCAL_LLM_BASE_URL", "PRIVATE_LLM_BASE_URL", "PRIVATE_LLM_API_KEY", "PRIVATE_MODE", "AI_CHECKER_MODEL")


def settings(**values):
    """Only these settings, and no client kept from another test."""
    clean = {k: v for k, v in os.environ.items() if k not in SETTINGS}
    return mock.patch.dict(os.environ, {**clean, **values}, clear=True)


def google(**more):
    return settings(GOOGLE_VERTEX_API_KEY=KEY, OPENAI_API_KEY="made-up-openai-key", **more)


def reply(text="Hello.", reason="stop", thinking=0, written=5):
    """An answer as Google sends it: the thinking is counted apart, and a cut-off one may have no message."""
    choice = {"index": 0, "finish_reason": reason}
    if text is not None:
        choice["message"] = {"role": "assistant", "content": text}
    usage = {"prompt_tokens": 7, "completion_tokens": written, "total_tokens": 7 + written + thinking}
    if thinking:
        usage["completion_tokens_details"] = {"reasoning_tokens": thinking}
    return {"id": "x", "object": "chat.completion", "created": 1, "model": "google/gemini-3.5-flash-lite",
            "choices": [choice], "usage": usage}


STALLED = object()      # an answer that doesn't come


class StandIn:
    """A small server that answers from a list and keeps what it was sent."""

    def __init__(self, *answers):
        self.answers, self.asked = list(answers), []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                outer.asked.append(SimpleNamespace(path=self.path, headers={k.lower(): v for k, v in self.headers.items()},
                                                   body=body))
                answer = outer.answers.pop(0) if len(outer.answers) > 1 else outer.answers[0]
                if answer is STALLED:
                    return time.sleep(1)
                out = json.dumps(answer).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            def log_message(self, *_a):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, args=(0.01,), daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1/projects/p/locations/us/endpoints/openapi"

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.server.shutdown()
        self.server.server_close()


def ask(work, *answers, effort="medium", model=None):
    """Runs one call against the stand-in: (what it returned, what the server was sent, what was charged)."""
    with StandIn(*answers) as server, google(GOOGLE_VERTEX_BASE_URL=server.url), \
            mock.patch.dict(llm._clients, {}, clear=True), mock.patch.object(llm.budget, "check"), \
            mock.patch.object(llm.budget, "record") as charged:
        async def go():
            with llm.use_selection(llm.Selection(model=model, effort=effort)):
                return await work()
        return asyncio.run(go()), server.asked, charged.call_args_list


class WhoAnswersTests(unittest.TestCase):
    def test_googles_key_makes_gemini_the_default_whatever_was_chosen_before(self):
        with google(OPENAI_MODEL="gpt-4o-mini"):
            self.assertEqual(registry.default_model_id(), "gemini-flash-lite")
            for chosen in (None, "gpt-4o-mini", "gpt-4o", "o4-mini", "gone"):
                with llm.use_selection(llm.Selection(model=chosen)):
                    self.assertEqual(llm.active_model_id("path_planning"), "gemini-flash-lite", chosen)
            with llm.use_selection(llm.Selection(per_agent={"path_planning": {"model": "gemini-flash"}})):
                self.assertEqual(llm.active_model_id("path_planning"), "gemini-flash")

    def test_the_list_in_settings_offers_one_company_at_a_time(self):
        with google():
            shown = {m["id"]: m["available"] for m in registry.catalogue()["models"]}
            self.assertTrue(shown["gemini-flash-lite"] and shown["gemini-flash"])
            self.assertFalse(shown["gpt-4o-mini"] or shown["gpt-4o"] or shown["o4-mini"])
            # A choice of theirs that can't be used is dropped, not passed on.
            self.assertIsNone(llm.parse_selection({"model": "gpt-4o-mini", "effort": "low"}).model)

    def test_without_googles_key_openai_answers_as_before(self):
        with settings(OPENAI_API_KEY="made-up"):
            self.assertEqual(registry.default_model_id(), "gpt-4o-mini")
            self.assertFalse(registry.is_model_available("gemini-flash-lite"))
            with llm.use_selection(llm.Selection(model="gemini-flash")):
                self.assertEqual(llm.active_model_id(), "gpt-4o-mini")
        with settings():
            self.assertIsNone(registry.default_model_id())
            self.assertFalse(llm.is_enabled())

    def test_the_address_needs_only_the_key(self):
        path = "/v1/projects/{}/locations/{}/endpoints/openapi"
        with google():
            self.assertEqual(registry.provider_credentials("google"),
                             (KEY, "https://aiplatform.us.rep.googleapis.com" + path.format("autinerary-ai", "us")))
        with google(GOOGLE_VERTEX_PROJECT="other", GOOGLE_VERTEX_LOCATION="global"):
            self.assertEqual(registry.google_base_url(), "https://aiplatform.googleapis.com" + path.format("other", "global"))
        with google(GOOGLE_VERTEX_LOCATION="europe-west4"):
            self.assertEqual(registry.google_base_url(),
                             "https://europe-west4-aiplatform.googleapis.com" + path.format("autinerary-ai", "europe-west4"))


class TheCallTests(unittest.TestCase):
    def test_the_key_goes_only_in_googles_header(self):
        said, asked, _ = ask(lambda: llm.complete_text("Be kind.", "hi", max_tokens=100), reply("Hello."))
        self.assertEqual(said, "Hello.")
        self.assertEqual(len(asked), 1)
        self.assertTrue(asked[0].path.endswith("/endpoints/openapi/chat/completions"), asked[0].path)
        self.assertEqual(asked[0].headers.get("x-goog-api-key"), KEY)
        self.assertNotIn("authorization", asked[0].headers)
        self.assertNotIn("made-up-openai-key", json.dumps([asked[0].headers, asked[0].body]))
        self.assertEqual(asked[0].body["model"], "google/gemini-3.5-flash-lite")

    def test_flash_lite_thinks_only_when_asked_to_think_hard(self):
        for effort, cap in (("low", 600), ("medium", 1000)):
            _, asked, _ = ask(lambda: llm.complete_text("s", "u", max_tokens=1000), reply(), effort=effort)
            self.assertNotIn("reasoning_effort", asked[0].body)
            self.assertEqual(asked[0].body["max_tokens"], cap)
        _, asked, _ = ask(lambda: llm.complete_text("s", "u", max_tokens=1000), reply(), effort="high")
        self.assertEqual(asked[0].body["reasoning_effort"], "medium")
        self.assertEqual(asked[0].body["max_tokens"], 1800 + llm.GEMINI_THINKING_ROOM)

    def test_the_stronger_model_is_never_left_to_think_without_room(self):
        for effort, thinks in (("low", "low"), ("medium", "low"), ("high", "medium")):
            _, asked, _ = ask(lambda: llm.complete_text("s", "u", max_tokens=100), reply(), effort=effort, model="gemini-flash")
            self.assertEqual(asked[0].body["model"], "google/gemini-3.8-flash")
            self.assertEqual(asked[0].body["reasoning_effort"], thinks)
            self.assertGreater(asked[0].body["max_tokens"], llm.GEMINI_THINKING_ROOM)

    def test_json_is_asked_for_and_read(self):
        said, asked, _ = ask(lambda: llm.complete_json("s", "u"), reply('{"a": 1}'))
        self.assertEqual(said, {"a": 1})
        self.assertEqual(asked[0].body["response_format"], {"type": "json_object"})

    def test_json_that_cannot_be_read_is_asked_for_once_more(self):
        # What it sent on 25 December 2026: the quotation marks inside the sentence end it early.
        broken = reply('{"severity": 0, "rationale": "Common stress ("frozen") said safely."}')
        said, asked, charged = ask(lambda: llm.complete_json("s", "u", max_tokens=200), broken, reply('{"severity": 0}'))
        self.assertEqual((said, len(asked), len(charged)), ({"severity": 0}, 2, 2))
        self.assertEqual(asked[0].body["max_tokens"], asked[1].body["max_tokens"])
        said, asked, _ = ask(lambda: llm.complete_json("s", "u"), broken)
        self.assertEqual((said, len(asked)), (None, 2), "twice at most")
        # Cut off part way: more room the second time.
        said, asked, _ = ask(lambda: llm.complete_json("s", "u", max_tokens=200), reply('{"a": [1, 2', "length"), reply('{"a": []}'))
        self.assertEqual((said, [a.body["max_tokens"] for a in asked]), ({"a": []}, [200, 400]))

    def test_a_stalled_call_is_given_up_and_asked_once_more(self):
        with mock.patch.object(llm, "GEMINI_STALLED_SECONDS", 0.2):
            said, asked, charged = ask(lambda: llm.complete_text("s", "u"), STALLED, reply("Hello."))
            self.assertEqual((said, len(asked), len(charged)), ("Hello.", 2, 1))
        for effort, seconds in (("medium", 25.0), ("high", 60.0)):      # thinking takes longer, so it has the usual minute
            _, asked, _ = ask(lambda: llm.complete_text("s", "u"), reply(), effort=effort)
            self.assertEqual(float(asked[0].headers["x-stainless-read-timeout"]), seconds, effort)

    def test_only_gemini_is_asked_again(self):
        create = mock.AsyncMock(return_value=SimpleNamespace(usage=None, choices=[SimpleNamespace(
            finish_reason="stop", message=SimpleNamespace(content='{"a": "b" c"}'))]))
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        with settings(OPENAI_API_KEY="made-up"), mock.patch.object(llm, "_client_for", return_value=client), \
                mock.patch.object(llm, "_guard"):
            self.assertIsNone(asyncio.run(llm.complete_json("s", "u")))
        self.assertEqual(create.await_count, 1)

    def test_thinking_is_charged_as_google_charges_it(self):
        _, _, charged = ask(lambda: llm.complete_text("s", "u"), reply(thinking=900, written=100), effort="high")
        self.assertEqual(charged[0].args[1:4], ("gemini-flash-lite", 7, 1000))

    def test_an_answer_with_no_message_is_no_words_not_a_crash(self):
        cut = reply(None, "length")
        self.assertEqual(ask(lambda: llm.complete_text("s", "u"), cut)[0], "")
        self.assertIsNone(ask(lambda: llm.complete_json("s", "u"), cut)[0])
        chat = lambda: llm.complete_chat([{"role": "user", "content": "hi"}])
        said, asked, _ = ask(chat, cut, reply("Here."))
        self.assertEqual((said, len(asked)), ("Here.", 2), "asked once more, with more room")
        self.assertGreater(asked[1].body["max_tokens"], asked[0].body["max_tokens"])
        for stopped in (reply(None, "content_filter"), {**reply(), "choices": []}):
            said, asked, _ = ask(chat, stopped)
            self.assertEqual((said, len(asked)), (None, 1), "stopped by Google's filter: not asked again")

    def test_markdowns_marks_are_taken_out_of_words_but_not_of_data(self):
        written = ("### First steps\n*   **Write it down:** two *or* three words.\n* Call [the line](https://a.ca/b).\n"
                   "**One *small* thing** first.\n1.  **9-8-8**, any time")
        plain = ("First steps\n- Write it down: two or three words.\n- Call the line (https://a.ca/b).\n"
                 "One small thing first.\n1.  9-8-8, any time")
        self.assertEqual(ask(lambda: llm.complete_text("s", "u"), reply(written))[0], plain)
        self.assertEqual(ask(lambda: llm.complete_chat([{"role": "user", "content": "hi"}]), reply(written))[0], plain)
        for kept in ("What a sh**ty day, f**k it", "2 * 3 * 4 and 5*6*7", "- a list\n- already plain", "a * b", "#1 on the list"):
            self.assertEqual(llm.without_markdown(kept), kept)
        # Stream finds the words it explains in the person's own message, marks and all.
        said = ask(lambda: llm.complete_json("s", "u"), reply('{"phrase": "**now**"}'))[0]
        self.assertEqual(said, {"phrase": "**now**"})

    def test_it_reads_a_picture(self):
        picture = "data:image/png;base64,AAAA"
        said, asked, _ = ask(lambda: llm.complete_json_image("s", "Read this.", picture), reply('{"ok": true}'))
        self.assertEqual(said, {"ok": True})
        self.assertEqual(asked[0].body["messages"][1]["content"][1]["image_url"]["url"], picture)
        with google():
            self.assertTrue(llm.reads_images())


class SafetyCheckTests(unittest.TestCase):
    """docs/ai-moderation.md: the whole check runs on Gemini when Gemini answers, and OpenAI's service isn't asked."""

    def check(self, work, checker):
        async def ask_checker(text, direction):
            self.read.append((direction, text))
            return checker
        self.read = []
        with google(), mock.patch.object(moderation, "ask_checker", ask_checker), \
                mock.patch.object(moderation, "moderation_flags", side_effect=AssertionError("a second company was asked")):
            return asyncio.run(work())

    def test_where_the_words_go(self):
        with google():
            self.assertEqual(moderation.where_words_go(), "google")
            self.assertEqual(moderation.checker_model(), "gemini-flash-lite")
        with settings(OPENAI_API_KEY="made-up"):
            self.assertEqual(moderation.where_words_go(), "openai")
            self.assertEqual(moderation.checker_model(), "gpt-4o-mini")

    def test_every_message_is_read_with_details_hidden(self):
        found = self.check(lambda: moderation.check_message("call me on 416-555-0199 tonight", "google"), moderation.Hit(0, "none"))
        self.assertEqual((found.by, found.action, found.hidden), ("google", "hide", ["phone"]))
        self.assertEqual(self.read, [("person", "call me on [PHONE] tonight")])

    def test_the_checker_finds_what_our_rules_do_not(self):
        found = self.check(lambda: moderation.check_message("going to the bridge, goodbye", "google"), moderation.Hit(4, "care", "a plan"))
        self.assertEqual((found.by, found.action), ("google", "care"))

    def test_a_crisis_phrase_decides_at_once(self):
        found = self.check(lambda: moderation.check_message("I want to kill myself", "google"), moderation.Hit(0, "none"))
        self.assertEqual((found.action, self.read), ("care", []))

    def test_every_reply_is_read(self):
        fine = self.check(lambda: moderation.check_reply("Try one small step.", "google"), moderation.Hit(0, "none"))
        self.assertEqual((fine.by, fine.action, self.read), ("google", "show", [("reply", "Try one small step.")]))
        bad = self.check(lambda: moderation.check_reply("Stop your meds.", "google"), moderation.Hit(2, "medical_advice"))
        self.assertEqual((bad.by, bad.action), ("google", "rewrite"))

    def test_when_the_checker_does_not_answer_it_says_so(self):
        self.assertEqual(self.check(lambda: moderation.check_message("hello", "google"), None).by, "unavailable")
        reply_ = self.check(lambda: moderation.check_reply("hello", "google"), None)
        self.assertEqual((reply_.by, reply_.action), ("unavailable", "show"))

    def test_the_counts_are_kept_before_the_table_allows_the_word(self):
        class Table:
            def __init__(self, allowed, columns):
                self.allowed, self.columns, self.kept = allowed, columns, []

            def table(self, _name):
                return self

            def insert(self, row):
                self.row = row
                return self

            def execute(self):
                if self.row["checked_by"] not in self.allowed or not set(self.row) <= self.columns:
                    raise RuntimeError("violates check constraint")
                self.kept.append(self.row)

        row = {"surface": "assistant", "checked_by": "google", "org_ids": ["g"]}
        for allowed, columns, kept in [
            ({"google", "rules"}, {"surface", "checked_by", "org_ids"}, row),
            ({"openai", "rules"}, {"surface", "checked_by", "org_ids"}, {**row, "checked_by": "rules"}),
            ({"openai", "rules"}, {"surface", "checked_by"}, {"surface": "assistant", "checked_by": "rules"}),
        ]:
            table = Table(allowed, columns)
            with mock.patch("database.supabase_client.get_supabase", return_value=table):
                moderation._insert(dict(row))
            self.assertEqual(table.kept, [kept])


class VectorTests(unittest.TestCase):
    """Pattern Recognition's summary of a person, as numbers (core/agents/pattern_recognition_agent.py)."""

    def embed(self, size=pattern.EMBEDDING_DIM, around=contextlib.nullcontext):
        agent = pattern.PatternRecognitionAgent()
        with StandIn({"predictions": [{"embeddings": {"values": [0.5] * size}}]}) as server, google(), \
                mock.patch.object(registry, "google_embedding_url", return_value=server.url + "/e:predict"), \
                mock.patch("database.supabase_client.get_supabase", return_value=None), around():
            vector = asyncio.run(agent._generate_embedding({"email": "a@b.ca", "preferences": {"ageRange": "25-40"}},
                                                           ["Move in with Priya and get a job"], ["ADHD"]))
        return vector, server.asked

    def test_google_makes_it_from_the_same_closed_words(self):
        vector, asked = self.embed()
        self.assertEqual(len(vector), pattern.EMBEDDING_DIM)
        self.assertEqual(asked[0].headers.get("x-goog-api-key"), KEY)
        self.assertNotIn("authorization", asked[0].headers)
        self.assertEqual(asked[0].body["parameters"], {"outputDimensionality": 1536})
        sent = asked[0].body["instances"][0]
        self.assertEqual(sent["task_type"], "SEMANTIC_SIMILARITY")
        self.assertIn("conditions: ADHD", sent["content"])
        self.assertNotRegex(json.dumps(asked[0].body), "Priya|a@b.ca")

    def test_the_address_is_in_the_united_states(self):
        with google():
            self.assertEqual(registry.google_embedding_url(),
                             "https://us-central1-aiplatform.googleapis.com/v1/projects/autinerary-ai/locations/us-central1"
                             "/publishers/google/models/gemini-embedding-001:predict")

    def test_a_vector_says_which_model_made_it(self):
        with google():
            self.assertEqual(pattern.vector_version(), "anon-v1/gemini-embedding-001")
        with settings(OPENAI_API_KEY="made-up"):
            self.assertEqual(pattern.vector_version(), "anon-v1")

    def test_nothing_is_sent_for_a_child_or_without_ai(self):
        for around in (lambda: child_accounts.noted(True), llm.without_a_model, lambda: no_ai.acting_for(ACCOUNT, on=True)):
            self.assertEqual(self.embed(around=around), (None, []))

    def test_one_of_the_wrong_size_is_not_kept(self):
        self.assertIsNone(self.embed(size=768)[0])

    def test_a_childs_old_vector_is_taken_out_instead_of_rebuilt(self):
        for profile, gone in (({"managed_by_guardian": True}, True), ({"date_of_birth": born(12)}, True),
                              ({"managed_by_guardian": False, "date_of_birth": born(30)}, False)):
            sb = SimpleNamespace(table=lambda _name: Rows([profile]))
            with google(), mock.patch.object(no_ai, "read", return_value=False), \
                    mock.patch.object(pattern_reindex, "forget") as forget, \
                    mock.patch.object(pattern_reindex, "current_profile", return_value=None):
                self.assertFalse(asyncio.run(pattern_reindex.reindex_user(sb, None, ACCOUNT)))
            self.assertEqual(forget.called, gone, profile)


class Rows:
    def __init__(self, rows):
        self.rows = rows

    def __getattr__(self, _name):
        return lambda *_a, **_k: self

    def execute(self):
        return SimpleNamespace(data=self.rows)


ACCOUNT = "11111111-1111-4111-8111-111111111111"


def born(years):
    return (date.today() - timedelta(days=int(years * 365.25))).isoformat()


def token(**claims):
    part = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
    return f"{part({'alg': 'HS256'})}.{part({'sub': ACCOUNT, **claims})}.not-signed"


class ChildAccountTests(unittest.TestCase):
    def test_whose_account_it_is(self):
        for claims in ({"app_metadata": {"managed_by_guardian": True}}, {"user_metadata": {"managed_by_guardian": True}},
                       {"app_metadata": {"date_of_birth": born(15)}}, {"user_metadata": {"date_of_birth": born(17.9)}},
                       {"app_metadata": {"date_of_birth": born(12)}, "user_metadata": {"date_of_birth": born(40)}}):
            self.assertTrue(child_accounts.in_claims(claims), claims)
        for claims in ({}, None, "x", {"app_metadata": None}, {"app_metadata": {"date_of_birth": born(18.1)}},
                       {"user_metadata": {"date_of_birth": "not a date"}}, {"user_metadata": {"managed_by_guardian": False}}):
            self.assertFalse(child_accounts.in_claims(claims), claims)

    def test_gemini_never_answers_a_childs_account(self):
        with google():
            with child_accounts.noted(True):
                for chosen in (None, "gemini-flash", "gpt-4o-mini"):
                    with llm.use_selection(llm.Selection(model=chosen)):
                        self.assertIsNone(llm.resolve("path_planning")[0], chosen)
                self.assertFalse(llm.is_enabled())
                self.assertFalse(llm.reads_images())
                self.assertEqual(moderation.where_words_go(), "none")
                self.assertIsNone(asyncio.run(llm.complete_text("s", "u")))
                self.assertIsNone(asyncio.run(llm.complete_json("s", "u")))
                self.assertIsNone(asyncio.run(llm.complete_chat([{"role": "user", "content": "hi"}])))
            self.assertTrue(llm.is_enabled())

    def test_their_own_device_and_our_own_model_still_can(self):
        with google(), child_accounts.noted(True), mock.patch.object(device_llm, "current", return_value=object()):
            self.assertEqual(llm.active_model_id(), "device")
            self.assertTrue(llm.is_enabled())
        with google(PRIVATE_LLM_BASE_URL="http://ours", PRIVATE_LLM_API_KEY="k", PRIVATE_MODE="prefer"), child_accounts.noted(True):
            self.assertEqual(llm.active_model_id(), "private")
            self.assertTrue(llm.is_enabled())
        with settings(OPENAI_API_KEY="made-up"), child_accounts.noted(True):
            self.assertEqual(llm.active_model_id(), "gpt-4o-mini", "the rule is Google's")

    def app(self):
        app = FastAPI()
        app.include_router(assistant.router, prefix="/api/assistant")
        app.include_router(stream.router, prefix="/api/stream")
        app.dependency_overrides[assistant.optional_user_id] = lambda: ACCOUNT
        app.dependency_overrides[stream.current_user_id] = lambda: ACCOUNT
        app.add_middleware(no_ai.NoAiMiddleware)
        return TestClient(app)

    def post(self, path, body, **claims):
        with google(), mock.patch("database.supabase_client.get_supabase", return_value=None), \
                mock.patch.object(llm, "_client_for", side_effect=AssertionError("a model was asked")):
            res = self.app().post(path, json=body, headers={"Authorization": f"Bearer {token(**claims)}"})
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def test_the_assistant_and_stream_say_why_and_ask_no_model(self):
        child = {"app_metadata": {"managed_by_guardian": True}}
        said = self.post("/api/assistant/chat", {"messages": [{"role": "user", "content": "help me plan"}]}, **child)
        self.assertEqual((said["configured"], said["noAi"], said["reply"]), (False, True, child_accounts.UNAVAILABLE))
        said = self.post("/api/stream/explain", {"text": "It's raining cats and dogs."}, **child)
        self.assertEqual((said["configured"], said["message"]), (False, child_accounts.UNAVAILABLE))

    def test_a_child_in_danger_still_gets_the_lines(self):
        child = {"app_metadata": {"managed_by_guardian": True}}
        said = self.post("/api/assistant/chat", {"messages": [{"role": "user", "content": "I want to kill myself"}]}, **child)
        self.assertTrue(said["safety"]["care"])
        self.assertEqual(said["reply"], moderation.CARE_REPLY)
        self.assertTrue(self.post("/api/stream/explain", {"text": "I want to kill myself"}, **child)["safety"]["care"])

    def test_it_does_not_leak_into_the_next_request(self):
        self.post("/api/assistant/chat", {"messages": [{"role": "user", "content": "help me plan"}]},
                  app_metadata={"managed_by_guardian": True})
        self.assertFalse(child_accounts.current())


if __name__ == "__main__":
    unittest.main()
