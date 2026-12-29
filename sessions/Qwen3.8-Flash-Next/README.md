# Session analysis

Static report of every OpenCode session recorded on this machine, except the one
that generated it.

## Files

- `index.html` — the report. Open it directly in a browser; everything (data,
  styles, scripts) is embedded, no server or network needed.
- `sessions/*.json` — the raw export of each session, taken from the OpenCode
  session export API.
- `manifest.json` — the normalised dataset the page is built from.
- `template.html` — the page template; `__DATA__` is replaced with the dataset.
- `export.mjs` — the generator.

## Regenerate

```sh
OPENCODE_SESSION_ID=<current session id> node analysis/export.mjs
```

The script talks to the local OpenCode service through `opencode api`:

1. `GET /api/session?limit=200` — all sessions known to the service.
2. `GET /api/experimental/session/<id>/export` — full transcript of each one.
3. The current session is skipped, the rest are normalised and written out.

## What the page shows

Header carries the hardware (Intel Core i5-14600K, 32 GB RAM, RTX 5080 16 GB) and
the model under test (Qwen3.8 Flash Next).

- Overview: session count, message count, tool calls, active time, token usage,
  date span.
- Charts: tool usage, model usage, session outcome, output tokens per session,
  active time per session.
- A card per session (date, duration, messages, tool calls, tokens, outcome, a
  sparkline of tool activity). Clicking a card opens a detail view with the task
  prompt, the final summary, files touched, per-session tool usage, and the full
  timeline of prompts, reasoning and tool calls (reasoning and tool output are
  collapsible). Search and sort are available.

Machine paths are stripped when the report is built: every path in the transcript
is reduced to its file name, so no filesystem pathnames appear in the UI. URLs
and route templates such as `tasks/:id` are left intact. The raw `sessions/*.json`
exports keep the original payloads.
