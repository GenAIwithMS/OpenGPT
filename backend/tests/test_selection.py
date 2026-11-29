"""Selection actions: prompt building, the streaming route, and saving a rewrite."""
import json
import unittest
import uuid
from unittest import mock

from tests import _helpers

_helpers.use_sqlite()

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.router.chat as chat_routes  # noqa: E402
from app.error_handlers import register_error_handlers  # noqa: E402
from app.services import selection  # noqa: E402
from app.services.chat import ChatService  # noqa: E402


def make_client():
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(chat_routes.chat_router, prefix="/api")
    return TestClient(app)


def sse_events(text):
    return [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:")]


class PromptTests(unittest.TestCase):
    def test_rewrite_uses_only_the_passage(self):
        system, user = selection._build("hello world", "improve", None)
        self.assertEqual(system.content, selection._REWRITE_SYSTEM)
        self.assertIn("hello world", user.content)
        self.assertIn("return only the edited passage", system.content.lower())

    def test_tone_and_custom_use_instruction(self):
        _, tone = selection._build("text", "tone", "cheerful")
        self.assertIn("cheerful", tone.content)
        _, custom = selection._build("text", "custom", "make it a haiku")
        self.assertIn("make it a haiku", custom.content)

    def test_tone_and_custom_have_defaults(self):
        _, tone = selection._build("text", "tone", None)
        self.assertIn(selection.DEFAULT_TONE, tone.content)
        _, custom = selection._build("text", "custom", None)
        self.assertIn(selection.DEFAULT_CUSTOM, custom.content)

    def test_explain_uses_its_own_prompt(self):
        system, user = selection._build("some passage", "explain", None)
        self.assertEqual(system.content, selection._EXPLAIN_SYSTEM)
        self.assertIn("some passage", user.content)


class RouteTests(unittest.TestCase):
    def setUp(self):
        self.client = make_client()

    def test_action_streams_and_finishes(self):
        with mock.patch.object(selection, "stream_action", lambda *a, **k: iter(["Hel", "lo"])):
            r = self.client.post("/api/chat/actions/stream", json={"text": "x", "action": "improve"})
        self.assertEqual(r.status_code, 200)
        events = sse_events(r.text)
        self.assertEqual("".join(e.get("content", "") for e in events), "Hello")
        self.assertTrue(events[-1].get("done"))

    def test_invalid_action_is_rejected(self):
        r = self.client.post("/api/chat/actions/stream", json={"text": "x", "action": "explode"})
        self.assertEqual(r.status_code, 422)

    def test_empty_text_is_rejected(self):
        r = self.client.post("/api/chat/actions/stream", json={"text": "", "action": "improve"})
        self.assertEqual(r.status_code, 422)

    def test_replace_missing_thread_is_404(self):
        r = self.client.put(f"/api/threads/{uuid.uuid4()}/messages/0", json={"content": "new"})
        self.assertEqual(r.status_code, 404)

    def test_replace_returns_not_found_for_bad_index(self):
        tid = ChatService.create_new_thread()
        with mock.patch.object(ChatService, "replace_message_content", return_value=False):
            r = self.client.put(f"/api/threads/{tid}/messages/5", json={"content": "new"})
        self.assertEqual(r.status_code, 404)

    def test_replace_saves(self):
        tid = ChatService.create_new_thread()
        with mock.patch.object(ChatService, "replace_message_content", return_value=True) as saved:
            r = self.client.put(f"/api/threads/{tid}/messages/2", json={"content": "new text"})
        self.assertEqual(r.status_code, 200)
        saved.assert_called_once_with(tid, 2, "new text")


class ReplaceMessageContentTests(unittest.TestCase):
    """The service replaces the displayed message at an index and keeps metadata."""

    def test_empty_thread_returns_false(self):
        self.assertFalse(ChatService.replace_message_content(str(uuid.uuid4()), 0, "x"))

    def _seed(self):
        from langchain_core.messages import AIMessage, HumanMessage
        from app.services.chatbot import chatbot

        tid = ChatService.create_new_thread()
        chatbot.update_state(
            {"configurable": {"thread_id": tid}},
            {"messages": [HumanMessage("hi"), AIMessage("old answer")]},
            as_node="chat_node",
        )
        return tid

    def test_replaces_reply_at_display_index(self):
        tid = self._seed()
        self.assertTrue(ChatService.replace_message_content(tid, 1, "new answer"))
        messages = ChatService.load_conversation(tid)
        self.assertEqual([m["type"] for m in messages], ["human", "ai"])
        self.assertEqual(messages[1]["content"], "new answer")

    def test_refuses_to_replace_a_user_message(self):
        tid = self._seed()
        self.assertFalse(ChatService.replace_message_content(tid, 0, "changed"))



if __name__ == "__main__":
    unittest.main()
