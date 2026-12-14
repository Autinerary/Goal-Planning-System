"""Stream: making sense of a message (core/stream, api/routes/stream.py, docs/stream-2026-12.md). Offline: the model,
OpenAI's moderation service and the checker are fakes, and nothing is written anywhere.

Run from backend/:  python -m unittest tests.test_stream -v
"""
import asyncio
import json
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import auth_guard
from api.routes import stream
from core import budget, llm, moderation, no_ai
from core.stream import conversation, plans, prompts, spans


def item(phrase, category="Idiomatic Expression", simple="It means this.", in_context="Here it means this.", sure=True):
    return {"phrase": phrase, "category": category, "simple": simple, "in_context": in_context, "sure": sure}


def js_slice(text, start, end):
    """text[start:end] counted as JavaScript counts (UTF-16 units)."""
    units = text.encode("utf-16-le")
    return units[start * 2:end * 2].decode("utf-16-le")


class SpanTests(unittest.TestCase):
    def test_a_whole_word_only(self):
        text = "We sat by the riverbank. Later the bank was closed."
        found = spans.place_all(text, [item("bank", "Multiple Meanings")])
        self.assertEqual([(w["word"], text[w["start"]:w["end"]]) for w in found], [("bank", "bank")])
        self.assertEqual(found[0]["start"], text.index("the bank") + 4)

    def test_curly_quotes_and_line_breaks_match(self):
        text = "She said, “I’m okay for now,” and then: let's call it\na day."
        found = spans.place_all(text, [item("I'm okay for now", "Social Cue"), item("call it a day")])
        self.assertEqual([w["word"] for w in found], ["I’m okay for now", "call it\na day"])

    def test_punctuation_the_text_does_not_have(self):
        text = "Great job, Ben. You deleted it."
        found = spans.place_all(text, [item("Great job!", "Sarcasm/Irony")])
        self.assertEqual([w["word"] for w in found], ["Great job"])

    def test_places_are_counted_as_the_browser_counts(self):
        text = "😂 thanks a lot for that 🙃 really"
        found = spans.place_all(text, [item("thanks a lot", "Sarcasm/Irony"), item("🙃", "Social Cue"),
                                       item("really", "Social Cue")])
        self.assertEqual({w["word"]: js_slice(text, w["start"], w["end"]) for w in found},
                         {"thanks a lot": "thanks a lot", "🙃": "🙃", "really": "really"})
        self.assertEqual(found[0]["start"], 3)   # the emoji is two units in JavaScript

    def test_every_place_once(self):
        text = "No rush. Honestly, no rush at all."
        found = spans.place_all(text, [item("no rush", "Politeness Expressions"), item("No rush", "Politeness Expressions")])
        self.assertEqual([w["start"] for w in found], [0, text.index("no rush")])

    def test_small_words_and_unknown_kinds_are_left_out(self):
        text = "It was cold, so I left. He said k."
        found = spans.place_all(text, [
            item("the", "Idiomatic Expression"), item("so", "Metaphorical Language"), item("It", "Social Cue"),
            item("cold", "Multiple Meanings"), item("k", "Social Cue"), item("left", "Made Up Kind"),
            item("was", "Social Cue"), {"phrase": "left", "category": "Social Cue"}, "not an item", None,
        ])
        self.assertEqual([(w["word"], w["category"]) for w in found],
                         [("cold", "Multiple Meanings"), ("k", "Social Cue")])

    def test_in_reading_order_and_says_how_sure(self):
        text = "Maybe another time, she said, and went quiet. I felt anxious."
        found = spans.place_all(text, [item("anxious", "Emotion/Feeling"), item("went quiet", "Social Cue", sure=False),
                                       item("Maybe another time", "Politeness Expressions")])
        self.assertEqual([w["word"] for w in found], ["Maybe another time", "went quiet", "anxious"])
        self.assertEqual([w["sure"] for w in found], [True, False, True])

    def test_an_item_not_in_the_text_is_dropped(self):
        self.assertEqual(spans.place_all("Hello there.", [item("break the ice")]), [])
        self.assertEqual(spans.place_all("Hello there.", None), [])


class PlanTests(unittest.TestCase):
    def test_tidy_keeps_the_order_and_only_known_values(self):
        plan = plans.tidy({
            "has_tasks": True, "summary": "  Two things  ",
            "tasks": [
                {"order": 2, "task": "Send the report", "what_to_do": "Email it.", "priority": "HIGH",
                 "deadline": "2 PM today", "deadline_type": "Today Specific Time", "extra": "dropped"},
                {"order": 1, "task": "Ask Sam for numbers", "priority": "whenever", "deadline_type": "someday"},
                "not a task", {"task": "", "what_to_do": ""},
            ],
            "hidden_meanings": [{"phrase": "when you get a chance", "literal_meaning": "any time",
                                 "workplace_meaning": "Still a request."}, {"phrase": "no meaning"}],
            "questions": ["Which report?", 7, ""],
            "reply": "Will do.",
        })
        self.assertEqual([(t["order"], t["task"]) for t in plan["tasks"]], [(1, "Ask Sam for numbers"), (2, "Send the report")])
        self.assertEqual((plan["tasks"][0]["priority"], plan["tasks"][0]["deadline_type"], plan["tasks"][0]["deadline"]),
                         ("unclear", "no_clear_deadline", "unclear"))
        self.assertEqual((plan["tasks"][1]["priority"], plan["tasks"][1]["deadline_type"]), ("high", "today_specific_time"))
        self.assertNotIn("extra", plan["tasks"][1])
        self.assertEqual(plan["hidden_meanings"], [{"phrase": "when you get a chance", "literal": "any time",
                                                    "meaning": "Still a request."}])
        self.assertEqual((plan["summary"], plan["questions"], plan["reply"]), ("Two things", ["Which report?"], "Will do."))
        self.assertTrue(plan["has_tasks"])

    def test_nothing_to_do_means_no_reply(self):
        plan = plans.tidy({"has_tasks": True, "tasks": [], "reply": "Sure!"})
        self.assertEqual((plan["has_tasks"], plan["reply"]), (False, ""))
        self.assertEqual(plans.tidy("nonsense")["tasks"], [])

    def test_at_most_fifteen_tasks(self):
        plan = plans.tidy({"tasks": [{"task": f"Task {i}"} for i in range(40)]})
        self.assertEqual(len(plan["tasks"]), plans.MAX_TASKS)

    def test_words_in_has_what_they_read(self):
        plan = plans.tidy({"summary": "S", "tasks": [{"task": "T", "what_to_do": "W", "watch_out": "X"}],
                           "hidden_meanings": [{"phrase": "P", "meaning": "M"}], "reply": "R"})
        self.assertEqual(plans.words_in(plan).split("\n"), ["S", "R", "T", "W", "X", "P", "M"])


class ConversationTests(unittest.TestCase):
    RAW = {
        "is_chat_screenshot": True, "summary": "Planning a movie night.",
        "transcript": [{"speaker": "Maya", "time": "8:01 PM", "text": "movie friday? 🎬"},
                       {"speaker": "You", "time": "", "text": "k"}, {"speaker": "Maya", "text": ""}],
        "conversation_analysis": {
            "participants": [{"id": "p1", "label": "You"}, {"id": "p2", "label": "Maya"}, {"id": "p2", "label": "Dup"}],
            "topics": [{"id": "t1", "label": "Movie night", "kind": "PLAN", "description": "Friday"},
                       {"id": "t2", "label": "Snacks", "kind": "food"}],
            "person_topic_attitudes": [
                {"person_id": "p2", "topic_id": "t1", "attitude": "positive", "evidence": "🎬", "confidence": 80},
                {"person_id": "p9", "topic_id": "t1", "attitude": "positive"}],
            "person_person_attitudes": [
                {"from": "p1", "to": "p2", "attitude": "cold", "evidence": "k", "confidence": "high"},
                {"from": "p1", "to": "p1", "attitude": "friendly"}],
            "topic_topic_relations": [{"from_topic_id": "t2", "to_topic_id": "t1", "relationship": "supports",
                                       "confidence": 0.4}],
        },
    }

    def test_tidy_keeps_only_what_fits_the_map(self):
        result = conversation.tidy(self.RAW)
        self.assertTrue(result["is_chat"])
        self.assertEqual(result["text"], "Maya: movie friday? 🎬\nYou: k")
        m = result["map"]
        self.assertEqual([p["id"] for p in m["participants"]], ["p1", "p2"])
        self.assertEqual([(t["id"], t["kind"]) for t in m["topics"]], [("t1", "plan"), ("t2", "other")])
        self.assertEqual([(r["person_id"], r["confidence"]) for r in m["person_topic"]], [("p2", 0.8)])
        self.assertEqual([(r["attitude"], r["confidence"]) for r in m["person_person"]], [("unclear", 0.5)])
        self.assertEqual([r["relationship"] for r in m["topic_topic"]], ["supports"])
        self.assertIn("Movie night", conversation.words_in(result))

    def test_not_a_chat(self):
        result = conversation.tidy({"is_chat_screenshot": False, "transcript": [{"speaker": "x", "text": "y"}]})
        self.assertEqual((result["is_chat"], result["transcript"], result["text"]), (False, [], ""))
        self.assertEqual(conversation.tidy(None)["map"]["participants"], [])


class PromptTests(unittest.TestCase):
    def test_every_category_is_named_and_the_safety_rules_are_there(self):
        for name in prompts.CATEGORIES:
            self.assertIn(name, prompts.EXPLAIN_SYSTEM)
        self.assertIn("9-8-8", prompts.EXPLAIN_SYSTEM)
        self.assertIn("Check before you do anything", prompts.TASKS_SYSTEM)
        for kind in prompts.DEADLINE_TYPES + prompts.PRIORITIES:
            self.assertIn(kind, prompts.TASKS_SYSTEM)

    def test_the_new_checker_directions_leave_the_old_ones_alone(self):
        self.assertIn("someone else sent them", moderation.checker_prompt("received"))
        self.assertIn("all their pills", moderation.checker_prompt("received"))
        self.assertIn("an explanation the app wrote", moderation.checker_prompt("explained"))
        self.assertNotIn("someone else sent them", moderation.checker_prompt("person"))
        self.assertNotIn("all their pills", moderation.checker_prompt("explained"))


# ---- The routes ------------------------------------------------------------------------------------------------------

class Fakes:
    """OpenAI's moderation service and the checker, answering from tables; every call kept with its direction."""

    def __init__(self, flags=None, checker=None):
        self.flags = flags or {}
        self.checker = checker or {}
        self.checked = []

    async def moderation_flags(self, text):
        for part, flags in self.flags.items():
            if part in text:
                return flags
        return {}

    async def ask_checker(self, text, direction):
        self.checked.append((direction, text))
        for part, hit in self.checker.items():
            if part in text:
                return hit
        return moderation.Hit(0, "none")


def call(path, body, answer=None, image_answer=None, enabled=True, reads_images=True, blocked=False, where="openai",
         fakes=None, signed_in=True, env=None):
    """POST to Stream with fakes: the model's JSON is `answer` (or an exception it raises)."""
    fakes = fakes or Fakes()

    async def model(system, user, **kwargs):
        if isinstance(answer, Exception):
            raise answer
        return answer

    complete = AsyncMock(side_effect=model)
    image = AsyncMock(return_value=image_answer)
    rows = []
    app = FastAPI()
    app.include_router(stream.router, prefix="/api/stream")
    if signed_in:
        app.dependency_overrides[auth_guard.current_user_id] = lambda: "user-1"
    patches = [patch.object(llm, "is_enabled", lambda: enabled), patch.object(llm, "complete_json", complete),
               patch.object(llm, "complete_json_image", image), patch.object(llm, "reads_images", lambda agent=None: reads_images),
               patch.object(llm, "active_model_id", lambda agent=None: "gpt-4o-mini"),
               patch.object(no_ai, "blocked", lambda: blocked),
               patch.object(moderation, "where_words_go", lambda: where),
               patch.object(moderation, "moderation_flags", fakes.moderation_flags),
               patch.object(moderation, "ask_checker", fakes.ask_checker),
               patch.object(moderation, "_groups_of", lambda actor: []),
               patch.object(moderation, "_insert", rows.append),
               patch.object(auth_guard, "get_supabase", lambda: None),
               patch.dict(os.environ, env or {})]
    for p in patches:
        p.start()
    try:
        response = TestClient(app).post(f"/api/stream/{path}", json=body)
    finally:
        for p in reversed(patches):
            p.stop()
    return response, complete, image, rows, fakes


WORDS = {"difficultWords": [item("call it a day"), item("Great job", "Sarcasm/Irony")]}
PLAN = {"has_tasks": True, "summary": "Send the report.",
        "tasks": [{"order": 1, "task": "Send the report", "what_to_do": "Email it to Sam.", "priority": "high",
                   "deadline": "2 PM today", "deadline_type": "today_specific_time"}],
        "hidden_meanings": [], "questions": [], "reply": "Will do."}
CHAT = {"is_chat_screenshot": True, "summary": "A plan.",
        "transcript": [{"speaker": "Maya", "text": "movie friday?"}, {"speaker": "You", "text": "k"}],
        "conversation_analysis": {"participants": [{"id": "p1", "label": "You"}, {"id": "p2", "label": "Maya"}],
                                  "topics": [{"id": "t1", "label": "Movie", "kind": "plan"}]}}
PICTURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


class RouteTests(unittest.TestCase):
    def test_signed_in_only(self):
        for path, body in (("explain", {"text": "hi there"}), ("tasks", {"text": "hi there"}),
                           ("screenshot", {"image": PICTURE})):
            response, complete, image, _, _ = call(path, body, answer=WORDS, signed_in=False)
            self.assertEqual(response.status_code, 401, path)
            complete.assert_not_called()
            image.assert_not_called()

    def test_explain_marks_the_words_and_hides_contact_details(self):
        text = "Great job on the deck. Let's call it a day.\r\nEmail me at sam@example.com"
        response, complete, _, rows, fakes = call("explain", {"text": text}, answer=WORDS)
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data["text"], text.replace("\r\n", "\n"))
        self.assertEqual([(w["word"], w["category"]) for w in data["words"]],
                         [("Great job", "Sarcasm/Irony"), ("call it a day", "Idiomatic Expression")])
        self.assertEqual((data["model"], data["modelLabel"]), ("gpt-4o-mini", "GPT-4o mini"))
        self.assertEqual(data["safety"], {"by": "openai", "care": False, "hidden": ["email"], "rewritten": False,
                                          "dropped": False})
        system, sent = complete.await_args.args
        self.assertEqual(system, prompts.EXPLAIN_SYSTEM)
        self.assertNotIn("sam@example.com", sent)
        self.assertIn("<user_text>", sent)
        self.assertEqual(complete.await_args.kwargs["agent"], "stream")
        # The answer is read by OpenAI's service; the checker only reads one the service flags.
        self.assertEqual([d for d, _ in fakes.checked], ["received"])
        self.assertEqual([(r["surface"], r["action"]) for r in rows], [("stream", "hide")])

    def test_an_answer_that_fails_the_check_is_left_out(self):
        fakes = Fakes(flags={"It means this": {"sexual": True}},
                      checker={"It means this": moderation.Hit(3, "sexual", "explicit")})
        response, _, _, rows, _ = call("explain", {"text": "Let's call it a day."}, answer=WORDS, fakes=fakes)
        data = response.json()
        self.assertEqual([d for d, _ in fakes.checked], ["received", "explained"])
        self.assertTrue(data["dropped"])
        self.assertNotIn("words", data)
        self.assertIsNone(data.get("model"))
        self.assertTrue(data["safety"]["dropped"])
        self.assertEqual([(r["surface"], r["direction"], r["action"]) for r in rows], [("stream", "reply", "dropped")])

    def test_a_threat_they_were_sent_is_explained(self):
        # Their message is read as one they received, and the explanation as one: naming a threat isn't one.
        fakes = Fakes(checker={"or else": moderation.Hit(2, "hate_harassment", "a threat aimed at the reader")})
        response, _, _, rows, fakes = call("explain", {"text": "Do it now or else."},
                                           answer={"difficultWords": [item("or else", "Social Cue")]}, fakes=fakes)
        data = response.json()
        self.assertEqual([w["word"] for w in data["words"]], ["or else"])
        self.assertEqual(fakes.checked[0], ("received", "Do it now or else."))

    def test_no_ai_mode_sends_nothing_and_still_shows_the_lines(self):
        response, complete, _, _, fakes = call("tasks", {"text": "I want to end my life, can you call me"},
                                               enabled=False, blocked=True)
        data = response.json()
        self.assertEqual((data["configured"], data["noAi"], data["message"]), (False, True, no_ai.REFUSED))
        self.assertTrue(data["safety"]["care"])
        complete.assert_not_called()
        self.assertEqual(fakes.checked, [])
        response, _, _, _, _ = call("explain", {"text": "Let's call it a day."}, enabled=False, blocked=True)
        self.assertIsNone(response.json()["safety"])

    def test_tasks_come_back_tidy(self):
        response, complete, _, rows, _ = call("tasks", {"text": "Can you send the report by 2 PM today?"}, answer=PLAN)
        data = response.json()
        self.assertEqual([(t["order"], t["task"], t["deadline_type"]) for t in data["plan"]["tasks"]],
                         [(1, "Send the report", "today_specific_time")])
        self.assertEqual(complete.await_args.args[0], prompts.TASKS_SYSTEM)
        self.assertEqual(rows, [], "an ordinary message leaves no record")

    def test_at_a_limit_the_lines_still_show(self):
        limit = budget.LimitExceeded("requests_per_day", "You have reached today's limit.")
        response, _, _, _, _ = call("tasks", {"text": "Can you send the report?"}, answer=limit)
        self.assertEqual(response.status_code, 429)
        response, _, _, _, _ = call("tasks", {"text": "I want to kill myself, send the report"}, answer=limit)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["error"], "You have reached today's limit.")
        self.assertTrue(response.json()["safety"]["care"])

    def test_no_answer_says_so(self):
        response, _, _, _, _ = call("explain", {"text": "Let's call it a day."}, answer=None)
        self.assertEqual(response.json()["error"], stream.NO_ANSWER)
        response, _, _, _, _ = call("explain", {"text": "Let's call it a day."}, answer=["not", "an", "object"])
        self.assertEqual(response.json()["error"], stream.NO_ANSWER)

    def test_too_short_or_too_long(self):
        self.assertEqual(call("explain", {"text": " "}, answer=WORDS)[0].status_code, 400)
        self.assertEqual(call("explain", {"text": "x" * (stream.MAX_TEXT + 1)}, answer=WORDS)[0].status_code, 413)

    def test_a_screenshot_is_read_then_checked(self):
        response, _, image, _, fakes = call("screenshot", {"image": PICTURE}, image_answer=CHAT)
        data = response.json()
        self.assertEqual(data["text"], "Maya: movie friday?\nYou: k")
        self.assertEqual([p["label"] for p in data["map"]["participants"]], ["You", "Maya"])
        self.assertEqual(image.await_args.args[0], prompts.SCREENSHOT_SYSTEM)
        self.assertEqual(image.await_args.args[2], PICTURE)
        self.assertEqual(fakes.checked, [("received", "Maya: movie friday?\nYou: k")])

    def test_a_screenshot_needs_a_model_that_reads_pictures(self):
        response, _, image, _, _ = call("screenshot", {"image": PICTURE}, reads_images=False)
        self.assertEqual((response.json()["readsImages"], response.json()["message"]), (False, stream.NO_PICTURES))
        image.assert_not_called()

    def test_a_screenshot_must_be_a_picture(self):
        for bad in ("", "hello", "data:text/html;base64,PGgxPg==", "https://example.com/a.png",
                    "data:image/png;base64,<script>"):
            self.assertEqual(call("screenshot", {"image": bad}, image_answer=CHAT)[0].status_code, 400, bad)

    def test_safety_off_means_no_checks(self):
        response, _, _, _, fakes = call("explain", {"text": "Let's call it a day."}, answer=WORDS,
                                        env={"AI_MODERATION": "off"})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["safety"])
        self.assertEqual(fakes.checked, [])


class OwnDeviceTests(unittest.TestCase):
    """With "Use my own model" on, Stream runs as a job on their device (api/routes/device.py): the explanation and the
    safety check are both answered there, and nothing reaches a cloud model."""

    def test_explain_runs_on_their_device(self):
        import main
        answer = json.dumps({"difficultWords": [item("call it a day")], "severity": 0, "category": "none"})
        prompts_seen = []
        with patch("api.auth_guard.current_user_id", return_value="user-1"), \
                patch.object(moderation, "_insert", lambda row: None), \
                patch.object(moderation, "moderation_flags", AsyncMock(side_effect=AssertionError("not OpenAI's service"))):
            with TestClient(main.app).websocket_connect("/api/device/run") as ws:
                ws.send_json({"type": "start", "token": "good", "job": "stream-explain",
                              "request": {"text": "Let's call it a day."}})
                while True:
                    m = ws.receive_json()
                    if m["type"] == "prompt":
                        prompts_seen.append(m)
                        ws.send_json({"type": "answer", "id": m["id"], "content": answer})
                    if m["type"] in ("done", "error"):
                        break
        self.assertEqual(m["type"], "done", m)
        self.assertEqual([w["word"] for w in m["result"]["words"]], ["call it a day"])
        self.assertEqual((m["result"]["model"], m["result"]["safety"]["by"]), ("device", "device"))
        self.assertEqual([p.get("agent") for p in prompts_seen], ["safety_check", "stream", "safety_check"],
                         "the check on what they pasted, the explanation, the check on the explanation")


if __name__ == "__main__":
    unittest.main()
