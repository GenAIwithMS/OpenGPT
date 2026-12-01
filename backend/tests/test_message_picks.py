"""The message box's @ and / picks: what the chat model is told."""
import unittest
from unittest import mock

from tests import _helpers

_helpers.use_sqlite()

from langchain_core.messages import HumanMessage, SystemMessage  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from app.schema.models import ChatRequest  # noqa: E402
from app.services import picks  # noqa: E402
import importlib  # noqa: E402

cb = importlib.import_module("app.services.chatbot")

INDEX = [
    {"id": "c1", "name": "notes", "title": "Notes", "connected": True, "error": None,
     "tools": [{"name": "notes__add_note", "tool": "add_note", "title": "Add note", "description": ""}]},
    {"id": "c2", "name": "mail", "title": "Mail", "connected": False, "error": "down", "tools": []},
]


def fake_read(name, file=None):
    return "Write in haiku." if name == "haiku" else f"No enabled skill named {name!r}. Enabled skills: haiku."


class PicksTextTests(unittest.TestCase):
    def setUp(self):
        for target, value in ((picks.skills, ("read", fake_read)), (picks.mcp_tools, ("tool_index", lambda: INDEX))):
            patcher = mock.patch.object(target, value[0], value[1])
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_nothing_picked(self):
        self.assertEqual(picks.text([]), "")
        self.assertEqual(picks.text(["search", "blogs"]), "")

    def test_skill_instructions_are_included(self):
        text = picks.text(["skill:haiku"])
        self.assertIn("picked the skill 'haiku'", text)
        self.assertIn("Write in haiku.", text)

    def test_missing_skill_is_reported(self):
        self.assertIn("not available", picks.text(["skill:gone"]))

    def test_connector_and_tool(self):
        text = picks.text(["connector:c1", "tool:c1:add_note"])
        self.assertIn("picked Notes for this message", text)
        self.assertIn("notes__", text)
        self.assertIn("notes__add_note (Notes: Add note)", text)

    def test_unavailable_connector_and_tool(self):
        text = picks.text(["connector:c2", "connector:zz", "tool:c1:nope"])
        self.assertIn("Mail, but it isn't connected", text)
        self.assertIn("no longer on for chat", text)
        self.assertIn("'nope', but it isn't available", text)

    def test_connector_index_only_when_needed(self):
        with mock.patch.object(picks.mcp_tools, "tool_index") as index:
            picks.text(["skill:haiku"])
            index.assert_not_called()


class ChatNodePicksTests(unittest.TestCase):
    def test_picks_reach_the_system_prompt(self):
        from tests.test_chat_node import _Recorder
        model = _Recorder()
        old, cb.model = cb.model, model
        self.addCleanup(setattr, cb, "model", old)
        with mock.patch.object(picks.skills, "read", fake_read):
            cb.chat_node({"messages": [HumanMessage("hi")], "thread_id": None, "has_document": False,
                          "tools": ["skill:haiku"]})
        system = model.seen[0]
        self.assertIsInstance(system, SystemMessage)
        self.assertIn("Write in haiku.", system.content)


class AgentPicksTests(unittest.TestCase):
    def test_scope_is_named(self):
        with mock.patch.object(picks.skills, "read", fake_read):
            self.assertIn("for this task", picks.text(["skill:haiku"], scope="task"))

    def test_clean_keeps_only_picks(self):
        self.assertEqual(picks.clean(["search", "skill:a", "skill:a", "tool:c:t", "x" * 300]),
                         ["skill:a", "tool:c:t"])
        self.assertEqual(picks.clean(None), [])


class RequestTests(unittest.TestCase):
    def test_picks_fit_in_the_tools_list(self):
        chosen = ["search"] + [f"tool:c1:t{i}" for i in range(10)]
        self.assertEqual(len(ChatRequest(message="hi", tools=chosen).tools), 11)

    def test_too_many_or_too_long_is_refused(self):
        with self.assertRaises(ValidationError):
            ChatRequest(message="hi", tools=[f"skill:s{i}" for i in range(13)])
        with self.assertRaises(ValidationError):
            ChatRequest(message="hi", tools=["skill:" + "x" * 300])


if __name__ == "__main__":
    unittest.main()
