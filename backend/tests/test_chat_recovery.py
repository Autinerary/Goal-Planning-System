import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from core import llm


def completion(text, reason="stop", refusal=None):
    message = SimpleNamespace(content=text, refusal=refusal)
    return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason=reason)])


class RecoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_empty_successes_get_one_more_budgeted_attempt(self):
        for first, second, expected, count in [
            (completion(" ", "length"), completion("Start here"), "Start here", 2),
            (completion(""), completion(None), None, 2),
            (completion(None, "content_filter"), None, None, 1),
            (completion(None, refusal="declined"), None, None, 1),
            (RuntimeError("unavailable"), None, None, 1),
        ]:
            create = AsyncMock(side_effect=[first, second])
            client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
            selected = (llm.registry.MODELS["gpt-4o-mini"], llm.registry.resolve_effort("medium"))
            with patch.object(llm, "resolve", return_value=selected), patch.object(llm, "_client_for", return_value=client), \
                    patch.object(llm, "_guard") as guard, patch.object(llm, "_record") as record:
                answer = await llm.complete_chat([{"role": "user", "content": "help me plan"}])
            self.assertEqual(answer, expected)
            self.assertEqual(create.await_count, count)
            self.assertEqual(guard.await_count, count)
            self.assertEqual(record.call_count, count - int(isinstance(first, Exception)))
            self.assertEqual({c.kwargs["model"] for c in create.await_args_list}, {"gpt-4o-mini"})