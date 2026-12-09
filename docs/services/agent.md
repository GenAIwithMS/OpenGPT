# Agent

> **Status: not fully tested yet.** The Agent page and scheduled tasks are
> built and covered by automated tests, but they still need proper testing in
> real use. So far: one live agent session with a real model worked (a
> question, a tool and a result), and scheduled tasks have only run in tests.
> Expect rough edges, and report what you find.

The **Agent** page: you give the agent a task and it works on it in the
background, step by step, with the same tools chat has (web search, weather,
calculator, stocks, knowledge base, skills, memory and your connectors). It
asks you when it needs something, and asks before a connector tool changes
anything. You can close the page; it keeps working.

It can also run tasks **on a schedule** (below). It has no browser of its
own; for websites, add a browser connector (Settings > Connectors). The
browser engine was removed ([decision 0014](../decisions/0014-remove-the-browser-engine.md)).

## Files

| Path | What |
|---|---|
| `app/services/agent/__init__.py` | What the routes call: create, answer, decide, stop, continue, delete |
| `app/services/agent/store.py` | Sessions and events in the database (`agent_sessions`, `agent_events`) |
| `app/services/agent/graph.py` | The LangGraph graph, its tools and prompt |
| `app/services/agent/runner.py` | The background worker, limits, Stop, pauses, recovery after a restart |
| `app/services/agent/schedules.py` | Scheduled tasks: next times, the scheduler thread, missed runs, expiry |
| `frontend/src/components/agent/Schedules.jsx` | The schedule list and dialog |
| `app/services/chat_approvals.py` | Approvals: in a session they pause the graph instead of waiting in chat |
| `app/router/agent.py` | `/api/agent` |
| `frontend/src/components/agent/AgentView.jsx` | The page: new task, the session timeline, question and approval cards |
| `frontend/src/hooks/useAgentSessions.js` | The session list, the sidebar badge, notifications |

## How a session runs

1. **Start.** `POST /api/agent/sessions` saves the task (status `queued`) and
   queues it. One worker thread runs one session at a time; others wait.
2. **Work.** The graph alternates between the model (the **Agent** model in
   Settings > Models, `AGENT_MODEL`, default the chat model) and tools. It
   writes a plan with `Update_plan`, then calls tools. The tools node runs
   **one tool call per step**, and every step is checkpointed (thread id
   `agent-<session id>` in the chat checkpointer; chat lists leave these
   out).
3. **Pause.** `Ask_user` and approvals call LangGraph's `interrupt()`. The
   graph stops, the session becomes `waiting`, and the worker moves on to the
   next session. There is no time limit. Your answer
   (`POST .../answer` or `.../approval`) queues the session again, and the
   graph resumes inside the same tool call. Because each call is its own
   step, a call that already finished never runs twice.

   Questions and approvals are answered in a shared card
   (`frontend/src/components/ApprovalCard.jsx`): an `Ask_user` question shows a
   free-text answer, and an approval shows Allow / Deny, with the tool
   arguments above.
4. **Finish.** When the model replies without tool calls, that reply is the
   result and the session is `done`.

Statuses: `queued`, `running`, `waiting`, `done`, `failed`, `stopped`,
`interrupted`, `expired` (a scheduled session's approval nobody answered).

| Situation | What happens |
|---|---|
| You press **Stop** | Running: it stops after the current step. Queued or waiting: at once |
| A limit is reached (`AGENT_MAX_STEPS` model calls, `AGENT_MAX_MINUTES` per run) | Stopped, with the reason; **Continue** goes on |
| The model or a tool fails | `failed`, with a message that names the problem, not internal details |
| OpenGPT restarts | Running sessions become `interrupted` (**Continue** resumes from the last saved step); queued ones are queued again; waiting ones stay waiting (a wait nothing can answer any more, such as the removed browser's questions, becomes `interrupted`) |
| Stopped while waiting | **Continue** shows the question or approval again |
| Done | Type an instruction to give it more to do in the same session |

## Scheduled tasks

A schedule starts the same kind of session at set times: **once** (date and
time), **every day**, **some days of the week**, or a **cron line**
(`m h dom mon dow`), in the user's timezone (the browser's, saved with the
schedule). Times are wall-clock times there, so 09:00 stays 09:00 across
daylight saving changes.

- **Prepare and wait.** A scheduled session is told nobody is watching: it
  reads and prepares, and anything that changes data waits for approval, as
  every change does. You get the badge and notification when it needs you.
- **Expiry.** An approval nobody answers within `AGENT_APPROVAL_HOURS`
  (default 24) ends the session as `expired`; nothing is changed. Continue
  shows the approval again.
- **One run at a time.** While a schedule's last session still works or
  waits, its next time is skipped (`skipped_busy`).
- **OpenGPT must be running.** A time missed while it was off is skipped and
  shown as `missed`; with `AGENT_SCHEDULE_CATCH_UP=true` it runs once at
  startup instead.
- A one-off schedule turns itself off after it runs. Pausing keeps it, with
  no next time.
- The scheduler is a thread in the backend that checks every 30 seconds.
- On the Agent page, the start screen lists schedules (run now, pause,
  edit, delete); a session's **Schedule** button schedules its task.

## @ and / in the task box

The Agent page's input has the same **@** (connected apps and their tools)
and **/** (skills) menus as chat (see [chat](chat.md#-and--in-the-message-box)).
The picks go with the task (`POST /api/agent/sessions {task, picks}`) or an
instruction (`POST .../continue {message, picks}`; an instruction can be
only picks). They are saved on the `task` or `instruction` event (shown as
chips) and their prompt text (`picks.text()`, with a picked skill's
SKILL.md) is added to that human message, so they stay in the session's
conversation for every later step. A schedule made from a session's
**Schedule** button copies only the task text, not its picks.

## Events

What the page shows, in order (`agent_events`, numbered per session):
`task`, `instruction`, `plan`, `message`, `tool_call`, `tool_result`,
`question`, `answer`, `approval`, `approval_done`, `result`, `status`. A
tool result shown on the page is cut at 8,000 characters (the model gets the
whole result). The page polls `GET /api/agent/sessions/{id}?after=<seq>`
every second while the session works, and every 5 seconds otherwise.

## In the app

- **Agent** in the sidebar, under Code. A dot (collapsed sidebar) or a
  number shows how many sessions are waiting for you. On the Agent page the
  sidebar lists the sessions, with rename and delete.
- `/agent` starts a task; `/agent/<id>` shows a session like a chat: the
  task or instruction, its plan (a card that ticks off steps), then the
  agent's work, then its answer (with Copy). The work
  (`components/agent/WorkLog.jsx`) holds short notes and each tool call, said plainly ("Searched "AI papers this week""; open one
  for its input and result). While the agent works the log is open, its
  header says what is happening now, and the model's thinking and answer
  appear as they are written. When the turn is over it folds into one line,
  such as "Searched the web 7 times · 36s". Questions and approvals stand on
  their own between pieces of work.
- The final answer follows the agent's instructions in `graph.py`: the
  answer or deliverable first (the steps are already on the page), Markdown,
  sources as inline links, and a note only for what failed or needs the user.
- When a session finishes, fails or starts waiting while the tab is hidden,
  you get the notification and sound chosen in Settings > General.

## API

| Route | Does |
|---|---|
| `GET /api/agent/sessions` | All sessions, latest activity first |
| `POST /api/agent/sessions` | Start `{task, picks?}` (@ and / picks) |
| `GET /api/agent/sessions/{id}?after=N` | The session and its events after event N; while it runs, `live: {text, reasoning}` is what the model is writing now (memory only, never stored) |
| `PUT /api/agent/sessions/{id}` | Rename `{title}` |
| `POST /api/agent/sessions/{id}/answer` | Answer its question `{text}` |
| `POST /api/agent/sessions/{id}/approval` | `{decision: "allow" \| "deny"}` |
| `POST /api/agent/sessions/{id}/stop` | Stop |
| `POST /api/agent/sessions/{id}/continue` | Go on; optional `{message, picks}` adds an instruction |
| `DELETE /api/agent/sessions/{id}` | Delete it, its events and its checkpoint (not while running) |
| `GET/POST /api/agent/schedules` | List, or create `{task, title?, repeat, time, date, days (Monday is 0), cron, timezone}` |
| `PUT/DELETE /api/agent/schedules/{id}` | Change any field (`enabled` pauses), or delete |
| `POST /api/agent/schedules/{id}/run` | Run it now |
| `GET /api/agent/schedules/{id}/runs` | The sessions it started |

## Not covered yet

- Several sessions at once: one runs, the rest queue.

See [decision 0010](../decisions/0010-agent-sessions.md).

## Tests

`tests/test_agent_schedules.py`: next times (timezones, daylight saving,
cron), the scheduler (one run at a time, one-off, paused), missed runs,
expiry, the scheduled-run note, routes.

`tests/test_agent.py`: runs with a scripted model (plan, tools, result),
questions, approvals (each tool call runs once), denial, Stop and Continue,
the live text while the model writes,
the step limit, failures, restart recovery, the database checkpointer, and
the routes.
