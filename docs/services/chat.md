# Chat

The assistant itself: a LangGraph graph that streams the model's answer and
calls tools when it needs them.

## How it works

1. `POST /api/chat/stream` (router `app/router/chat.py`) checks the message,
   takes the per-thread run lock, and calls `ChatService.stream_message`
   (`app/services/chat.py`).
2. If the user picked **Blogs** or **Deep research** in the tools menu, that
   path runs instead (see [blogs](blogs.md), [deep research](deep-research.md)).
   Otherwise the chat graph runs.
3. The graph (`app/services/chatbot.py`) has two nodes:
   - `chat_node` builds one system message (base prompt, a search
     instruction if the user turned search on, the
     [personalization](settings.md) profile, saved [memories](memory.md),
     the [knowledge base](documents-and-knowledge.md) list, enabled
     [skills](skills.md), [connector](connectors.md) tools), adds document
     context for the question when the thread has files, binds the tools and
     streams the model.
   - The model is the one sent with the message (`model`), or Auto's
     choice ([providers](providers.md#the-model-menu-and-auto)); it reaches
     `chat_node` as `configurable.model_name`.
   - `tool_node` runs the tool calls. It builds its tool list on each call,
     because connector tools change while the app runs.
4. `ChatService._relay_chat_stream` turns graph output into SSE events for
   the browser:

| Event `message_type` | Meaning |
|---|---|
| `model` | The model answering this reply, and whether Auto picked it |
| `thinking` | A status line ("Using Search...") or the model's reasoning |
| `ai` | Answer text |
| `ai_replace` | The final answer with citation markers turned into links |
| `approval` / `approval_done` | A connector tool asks before acting, then the answer |
| `research`, `progress` | Deep research and blog progress |
| final event | `done` with the thread id, or `error` |

5. The answer is saved in the thread's checkpoint; the first message of a
   new thread gets a title from the small model (`app/services/thread.py`).

## Tools

Always offered: `Search` (Parallel, falling back to Brave), `Weather`,
`Calculator`, `Stock_price` (`app/tools/`). Offered when relevant:
`Knowledge` (the knowledge base has documents), `Skill` (skills are on),
`Remember`, `Update_memory`, `Forget` and `Chat_history` ([memory](memory.md)
is on, never in temporary chats),
connector tools named `server__tool`. A tool error becomes a short message
the model can act on instead of failing the reply.

## @ and / in the message box

Typing **@** (at the start or after a space) opens a list of connected apps
(connectors on for chat, from `GET /api/connectors/tools`) and their tools;
**/** opens the enabled skills. Type to narrow it, ↑/↓ and Enter (or Tab) to
pick, Esc to close. A pick becomes a chip in the box and is sent in the
message's `tools` list (at most 12 entries, 200 characters each):

| Pick | Sent as | The model is told |
|---|---|---|
| A skill | `skill:<name>` | Its SKILL.md, included in the system prompt (no `Skill` call needed) |
| An app | `connector:<id>` | To use that app's tools (`<name>__...`) |
| A tool | `tool:<connector id>:<tool>` | To call that tool |

`app/services/picks.py` (`picks.text()`) writes that part of the system prompt; a pick that is
no longer available (skill turned off, app not connected) is mentioned so the
model can say so. Picks are saved on the user's message (its `tools`), shown
as chips above it, and used again by Regenerate and Edit. They don't change
approvals: a tool that changes something still asks. Picks are ignored for
Blogs and Deep research. The frontend side is `lib/mentions.js`,
`hooks/useMentions.js`, `components/MentionMenu.jsx` and
`components/PickChip.jsx`; the Agent page's input uses the same menus (see
[agent](agent.md#-and--in-the-task-box)). While the list is loading, Enter
waits instead of sending the typed `/que`.

## Selection actions

Select text in a reply and a small bar appears beneath it: **Explain**,
**Improve**, **Shorten**, **Tone**, **Grammar**, and a "Describe edits" box.

- `POST /api/chat/actions/stream` (`app/services/selection.py`) runs the chosen
  action on the selected passage and streams the model's answer. It is
  stateless and rate limited: nothing is saved there.
- A rewrite (Improve, Shorten, Tone, Grammar, or a custom instruction) streams
  into a panel above the bar. **Keep** replaces the passage in the message and
  saves it with `PUT /api/threads/{id}/messages/{index}` (`index` is the
  message's position in the displayed conversation, as `GET /api/threads/{id}`
  returns it; see `ChatService.replace_message_content`). **Discard** drops it.
- **Explain** streams an explanation you can copy; it does not change the
  message.
- It works inside markdown text and code blocks. A selection that spans inline
  formatting can't always be matched back to the source; the bar then says so
  and leaves the message unchanged.

## Threads and temporary chats

- Saved chats are LangGraph checkpoints in MySQL
  (`app/database/mysql_checkpoint.py`); older checkpoints beyond
  `MAX_CHECKPOINTS_PER_THREAD` are deleted. Titles, timestamps and the
  chat's project (`project_id`) are in `thread_metadata`.
- A chat in a [project](projects.md) gets the project's instructions in its
  system prompt and passages from the project's files with each question.
- Temporary chats run on an in-memory checkpointer (`chatbot_memory`) and are
  never written to the database. They are forgotten when the browser ends
  them, after an hour idle, or on restart.
- Stop: the browser aborts the stream; the partial answer is saved and any
  pending connector approval is denied.

## API

`POST /api/chat/stream`, `/chat/edit` (edit a message and regenerate),
`/chat/regenerate`, `/chat/temp/{id}/end`, `/chat/approvals/{id}`,
`/chat/actions/stream` (selection actions); `GET /api/threads`,
`GET /api/threads/{id}`, `POST /api/threads/new`
(optional `{"project_id": ...}`), `PUT /api/threads/{id}/title`,
`PUT /api/threads/{id}/project`, `PUT /api/threads/{id}/pin`
(`{"pinned": true}`), `PUT /api/threads/{id}/messages/{index}` (save an edited
reply), `DELETE /api/threads/{id}`. Full list at `/docs` on a running backend.

## The chat menu

Each chat in the sidebar has a menu: **Share** (copies the chat's link; it
opens for anyone who can already reach this OpenGPT), **Rename**, **Pin
chat** (pinned chats are listed first, with a pin icon; pinning doesn't change
a chat's last-used time), **Move to project** (hover to see the projects and
**New project**; see [projects](projects.md)), **Remove from project** (for a
chat in one) and **Delete**. `GET /api/threads` returns `pinned` and lists
pinned chats first.

## Pitfalls

- Exactly one system message, first: Anthropic-compatible APIs reject others.
- A tool offered to the model must be in the tool node's list too, or the
  call fails.
- Streamed chunks are merged into one message before saving; yielding raw
  chunks would drop the tool calls.

## Tests

`tests/test_chat_node.py`, `tests/test_api.py`, `tests/test_citations.py`,
`tests/test_checkpointer.py`, `tests/test_mcp_tools.py`, `tests/test_selection.py`,
`tests/test_message_picks.py` (@ and / picks).
