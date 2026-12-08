# 0014. Remove the browser engine

Status: accepted (2026-12-08)

Replaces [0011](0011-browser-engine-on-any-provider.md) and
[0012](0012-browser-sign-in.md).

## Context

The agent's browser (the browser engine in `backend/browser_engine/`) built
website tools in a local Chromium. It never finished a real website build,
needed Node.js 24, pnpm and Chromium (several hundred MB), had been left out
of the Docker image, and added setup steps, settings and code that most
users couldn't use.

## Decision

Remove it from the whole app: the engine, the agent's browser tools,
`/api/browser`, the `browser-input` route, Settings > Browser, the browser
models in Settings > Models, the `BROWSER_*` settings, its steps in
`start.sh`, `start.bat` and CI, and its docs. For websites, the agent uses
connectors (for example a browser MCP server from the connector catalog) and
search.

## Consequences

- Setup is simpler: no Node.js 24, pnpm or Chromium.
- Saved website tools (`app/storage/browser/`) and the site permissions in
  the app settings are no longer used; they can be deleted.
- A session that was waiting for the browser's questions becomes interrupted
  at the next start; Continue goes on without the browser.
- Bringing it back means restoring it from git history (before this record).
