"""AI actions on a passage selected from a chat reply.

The selection bar in the frontend sends the selected text and an action
(improve, shorten, tone, grammar, explain, or a free-form instruction); this
module turns that into a prompt and streams the model's answer back.

Nothing is stored here. The client decides what to do with the result: for a
rewrite it replaces the passage in the message and saves it through
``ChatService.replace_message_content``; an explanation is shown and dropped.

Docs: docs/services/chat.md.
"""
from typing import Iterator, List, Optional

from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage

from app.llm import chat_model, split_content

# One instruction per rewrite action. "tone" and "custom" take a value.
_INSTRUCTIONS = {
    "improve": (
        "Rewrite the passage to improve clarity and flow while keeping its meaning."
    ),
    "shorten": (
        "Rewrite the passage more concisely while keeping its meaning."
    ),
    "grammar": (
        "Correct spelling, grammar and punctuation in the passage, keeping the "
        "wording otherwise."
    ),
    "tone": (
        "Rewrite the passage in a {tone} tone while keeping its meaning."
    ),
    "custom": "{instruction}",
}

_REWRITE_SYSTEM = (
    "You edit a passage selected from a chat message. Apply the instruction and "
    "return only the edited passage as plain text. Do not explain, apologise, add "
    "quotes, or wrap it in markdown fences unless the passage itself is code."
)
_EXPLAIN_SYSTEM = (
    "You explain a passage selected from a chat message. Answer in clear, plain "
    "language and keep it brief. Do not repeat the passage back unless a short "
    "quote helps."
)

DEFAULT_TONE = "professional and friendly"
DEFAULT_CUSTOM = "Rewrite the passage to improve it."


def _build(text: str, action: str, instruction: Optional[str]) -> List[BaseMessage]:
    """The system and user messages for one action."""
    passage = text.strip()

    if action == "explain":
        return [
            SystemMessage(content=_EXPLAIN_SYSTEM),
            HumanMessage(content=f'Explain the following passage:\n"""\n{passage}\n"""'),
        ]

    if action == "tone":
        line = _INSTRUCTIONS["tone"].format(tone=(instruction or DEFAULT_TONE).strip())
    elif action == "custom":
        line = _INSTRUCTIONS["custom"].format(instruction=(instruction or DEFAULT_CUSTOM).strip())
    else:
        line = _INSTRUCTIONS[action]

    return [
        SystemMessage(content=_REWRITE_SYSTEM),
        HumanMessage(content=f'{line}\n\nPassage:\n"""\n{passage}\n"""'),
    ]


def stream_action(text: str, action: str, instruction: Optional[str] = None) -> Iterator[str]:
    """Yield the model's answer for one action, token by token.

    Reasoning is dropped (empty for most models); only the answer text streams.
    """
    llm = chat_model(temperature=0.2, tags=["selection-action"])
    for chunk in llm.stream(_build(text, action, instruction)):
        piece, _reasoning = split_content(chunk)
        if piece:
            yield piece
