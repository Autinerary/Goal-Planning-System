"""What counts as asking for a service, and which sentences of an answer are left out (core/chat_rules.py).
frontend/lib/chatRules.test.mjs runs the same examples."""
import json
import unittest
from pathlib import Path

from core import chat_rules

EXAMPLES = json.loads((Path(__file__).parent / "data" / "chat_rules.json").read_text(encoding="utf-8"))


class ChatRulesTests(unittest.TestCase):
    def test_a_search_is_a_search_and_a_question_is_a_question(self):
        for text in EXAMPLES["listing"]:
            with self.subTest(text=text):
                self.assertTrue(chat_rules.wants_listing(text))
        for text in EXAMPLES["chat"]:
            with self.subTest(text=text):
                self.assertFalse(chat_rules.wants_listing(text) or chat_rules.wants_others(text))
        for text in EXAMPLES["others"]:
            with self.subTest(text=text):
                self.assertTrue(chat_rules.wants_others(text))

    def test_only_the_sentence_without_a_source_goes(self):
        for case in EXAMPLES["replies"]:
            with self.subTest(reply=case["reply"]):
                self.assertEqual(chat_rules.without_unsupported(case["reply"], case.get("said", "")), case["kept"])


if __name__ == "__main__":
    unittest.main()
