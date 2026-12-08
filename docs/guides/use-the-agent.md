# Use the agent

> **Status: not fully tested yet.** The agent and schedules are built, but
> they need proper testing in real use. Treat these features as a preview and
> check what they do.

The **Agent** page runs a task in the background: it plans, uses your tools and
connected apps, and ends with a summary. You can
close the page while it works.

## Give it a task

1. Open **Agent** in the sidebar and describe the task. Say what you want at
   the end: "Check my open GitHub issues and draft a short status update."
2. Watch the plan and each step, or leave. The sidebar shows a number when
   a session needs you; turn on notifications in Settings > General.
3. When it asks something, answer in the card. When it wants to change
   something (post, send, create, delete), it shows what and waits for
   **Allow** or **Deny**.
4. **Stop** at any time. After a stop, a limit or a restart, **Continue**
   goes on. When it's done, type an instruction to give it more to do.

In the task box, type **@** to point the task at a connected app or one of
its tools, or **/** to use a skill; they show as chips and the agent follows
them for the whole session.

Choose its model in Settings > Models (**Agent**). It needs a model that calls
tools well.

## Schedules

On the Agent page, **New schedule** (or **Schedule** on a session) runs a
task at set times: once, every day, on some weekdays, or by a cron line, in
your timezone.

A scheduled run prepares everything and **waits for your approval** before
it changes anything. If nobody answers within a day, nothing is changed and
the session ends as expired. OpenGPT must be running at that time; a time
missed while it was off is skipped (or run once at startup with
`AGENT_SCHEDULE_CATCH_UP=true`).

## What is stored, and how to delete it

| What | Where | Delete it |
|---|---|---|
| Sessions: task, plan, steps, tool results (cut to 8,000 characters), your answers to questions, the result | The database (`agent_sessions`, `agent_events`) and the agent's checkpoint | Delete the session (sidebar menu on the Agent page) |
| Schedules | The database (`agent_schedules`) | Delete the schedule on the Agent page |

## Limits

| Setting | Default | Meaning |
|---|---|---|
| `AGENT_MAX_STEPS` | 50 | Model calls per run; then it stops and Continue goes on |
| `AGENT_MAX_MINUTES` | 30 | Minutes per run, the same way |
| `AGENT_APPROVAL_HOURS` | 24 | A scheduled run's unanswered approval expires after this |

One session runs at a time; others wait their turn. See
[agent](../services/agent.md) for how it works.
