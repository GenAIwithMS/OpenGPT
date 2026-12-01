"""What the user picked with @ (a connected app or one of its tools) and /
(a skill) in the chat's message box or the Agent page's input.

The frontend sends picks as strings (see frontend/src/lib/mentions.js):
``skill:<name>``, ``connector:<id>`` or ``tool:<connector id>:<tool>``.
Chat sends them in the message's ``tools`` list; the agent with its task or
instruction. ``text()`` turns them into prompt text for the model.
"""
from app.services import mcp_tools, skills

SKILL, CONNECTOR, TOOL = "skill:", "connector:", "tool:"
MAX_PICKS = 12
MAX_PICK_CHARS = 200


def is_pick(value: str) -> bool:
    return isinstance(value, str) and value.startswith((SKILL, CONNECTOR, TOOL))


def clean(picks) -> list[str]:
    """Valid picks, without repeats (for requests that only take picks)."""
    return list(dict.fromkeys(p for p in (picks or []) if is_pick(p) and len(p) <= MAX_PICK_CHARS))[:MAX_PICKS]


def text(picks: list, scope: str = "message") -> str:
    """Prompt text for the picks, "" when there are none. ``scope`` names what
    they are for ("message" in chat, "task" for the agent). A skill's
    instructions are included; a pick that is no longer available is
    mentioned so the model can tell the user."""
    skill_names = [p[len(SKILL):] for p in picks if p.startswith(SKILL)]
    connector_ids = [p[len(CONNECTOR):] for p in picks if p.startswith(CONNECTOR)]
    tool_picks = [p[len(TOOL):].split(":", 1) for p in picks if p.startswith(TOOL)]
    tool_picks = [t for t in tool_picks if len(t) == 2]
    parts = []

    for name in dict.fromkeys(skill_names):
        content = skills.read(name)
        if content.startswith("No enabled skill named"):
            parts.append(f"The user picked the skill {name!r}, but it is not available (removed or turned off). Say so.")
        else:
            parts.append(f"The user picked the skill {name!r} for this {scope}. Follow it:\n"
                         f"<skill name={name!r}>\n{content}\n</skill>")

    if connector_ids or tool_picks:
        index = {c["id"]: c for c in mcp_tools.tool_index()}
        for cid in dict.fromkeys(connector_ids):
            conn = index.get(cid)
            if conn is None:
                parts.append("The user picked a connected app that is no longer on for chat. Say so.")
            elif not conn["connected"]:
                parts.append(f"The user picked {conn['title']}, but it isn't connected right now. Say so.")
            else:
                parts.append(f"The user picked {conn['title']} for this {scope}: use its tools "
                             f"(named {conn['name']}__...).")
        for cid, tool in dict.fromkeys(map(tuple, tool_picks)):
            conn = index.get(cid)
            found = next((t for t in conn["tools"] if t["tool"] == tool), None) if conn else None
            if found is None:
                parts.append(f"The user picked the tool {tool!r}, but it isn't available right now. Say so.")
            else:
                parts.append(f"The user picked the tool {found['name']} ({conn['title']}: {found['title']}) "
                             f"for this {scope}: call it.")

    if not parts:
        return ""
    return (f"What the user picked with @ and / (it takes priority for this {scope}):\n\n"
            + "\n\n".join(parts))
