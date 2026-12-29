#!/usr/bin/env python3
"""Generate a summary HTML page (and per-session detail pages) from exported
OpenCode session JSON files in this directory.

The current session is excluded. Absolute filesystem paths are removed
from the HTML output: `location.directory` is omitted and absolute paths
in tool inputs/outputs are rewritten to project-relative paths (or basenames).
"""

import json
import html
import os
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
CURRENT_SESSION_ID = os.environ.get("OPENCODE_SESSION_ID", "ses_d3e28d5f2ffesKclVDaeAHXFet")

MODEL_NAME = "Muse Glimmer 1.5 30B"
RUNNING_ENVIRONMENT = "Intel(R) Core(TM) i5-14600K 32 GB RAM, Nvidia RTX 5080 16 GB"


def _strip_abs_path(value: str) -> str:
    """Remove a leading /Users/<user>/ (or /home/<user>/) prefix, and the
    project-root prefix, leaving a relative path. Never returns an absolute path."""
    # Any leading root segment like /Users/<name>/github/model-compare/
    # or /Users/<name>/.../
    import re
    # Strip leading /Users/anything/ or /home/anything/
    value = re.sub(r"^/(?:Users|home)/[^/]+/", "", value)
    # Also strip a bare leading / if the remaining path still looks absolute
    # (e.g. after removing a project-root prefix, keep the remainder)
    value = re.sub(r"^/+", "", value)
    return value


def sanitize(obj):
    """Recursively sanitize strings: remove absolute filesystem paths."""
    if isinstance(obj, str):
        # Replace occurrences of /Users/.../ with the relative remainder.
        # This handles paths embedded in tool outputs / texts.
        import re
        # Replace /Users/<user>/github/model-compare/<rest> -> <rest>
        # and /Users/<user>/<rest> -> <rest>, /home/<user>/<rest> -> <rest>
        def repl(m):
            tail = m.group(1)
            return tail
        obj = re.sub(r"/(?:Users|home)/[^/]+/(?:github/model-compare/)?([^/\s\"'<>]+(?:/[^/\s\"'<>]+)*)", repl, obj)
        # Any remaining absolute path starting with /Users/ or /home/
        obj = re.sub(r"/(?:Users|home)/[^/\s\"'<>]*", "", obj)
        return obj
    if isinstance(obj, list):
        return [sanitize(x) for x in obj]
    if isinstance(obj, dict):
        # Drop the location.directory field entirely.
        if obj.get("location") and isinstance(obj["location"], dict):
            obj = dict(obj)
            obj["location"] = {k: v for k, v in obj["location"].items() if k != "directory"}
        return {k: sanitize(v) for k, v in obj.items()}
    return obj


def fmt_date(ms):
    if not ms:
        return "—"
    dt = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    # Show local-ish format without timezone abbreviation confusion: use ISO-like
    return dt.strftime("%Y-%m-%d %H:%M:%S UTC")


def fmt_duration(created_ms, updated_ms):
    if not created_ms or not updated_ms:
        return "—"
    secs = (updated_ms - created_ms) / 1000
    mins = int(secs // 60)
    secs = int(secs % 60)
    if mins >= 60:
        h, m = divmod(mins, 60)
        return f"{h}h {m}m"
    return f"{mins}m {secs}s"


def session_stats(session):
    msgs = session.get("messages", [])
    user_count = sum(1 for m in msgs if m.get("type") == "user")
    assistant_count = sum(1 for m in msgs if m.get("type") == "assistant")
    tool_counts = Counter()
    text_parts = []
    tool_calls = []
    for m in msgs:
        if m.get("type") == "assistant":
            for c in m.get("content", []):
                if c.get("type") == "tool":
                    tool_counts[c.get("name", "unknown")] += 1
                    tool_calls.append(c)
                if c.get("type") == "text":
                    text_parts.append(c.get("text", ""))
    final_text = text_parts[-1] if text_parts else ""
    first_user = next((m.get("text", "") for m in msgs if m.get("type") == "user"), "")
    info = session.get("info", {})
    tokens = info.get("tokens", {})
    return {
        "id": info.get("id", ""),
        "title": info.get("title", "Untitled session"),
        "slug": Path(os.path.dirname(__file__)).name,  # placeholder, overwritten below
        "created": info.get("time", {}).get("created"),
        "updated": info.get("time", {}).get("updated"),
        "duration": fmt_duration(info.get("time", {}).get("created"), info.get("time", {}).get("updated")),
        "outcome": info.get("outcome", ""),
        "cost": info.get("cost", 0),
        "tokens": tokens,
        "user_count": user_count,
        "assistant_count": assistant_count,
        "message_count": len(msgs),
        "tool_count": sum(tool_counts.values()),
        "tool_counts": dict(tool_counts.most_common()),
        "first_user": first_user,
        "final_text": final_text,
    }


def load_sessions():
    sessions = []
    for path in sorted(BASE.glob("*.json"), key=lambda p: p.name):
        # Skip the generator's own files / any non-session JSON
        try:
            data = json.load(open(path))
        except Exception:
            continue
        if not isinstance(data, dict) or "info" not in data or "messages" not in data:
            continue
        if data["info"].get("id") == CURRENT_SESSION_ID:
            continue
        # Sanitize a copy for HTML embedding
        sanitized = sanitize(data)
        stats = session_stats(sanitized)
        stats["slug"] = path.stem  # e.g. mighty-river
        stats["file"] = path.stem + ".html"
        stats["raw_file"] = path.name
        sessions.append((stats, sanitized))
    sessions.sort(key=lambda t: (t[0]["updated"] or 0), reverse=True)
    return sessions


def escape_js(obj):
    return json.dumps(obj, indent=2, ensure_ascii=False)


def header_html(generated_at):
    return f"""<header class="page-header">
  <h1>Past OpenCode Sessions</h1>
  <p class="subtitle">Summary of past sessions on this machine — current session excluded.</p>
  <div class="header-meta">
    <span><strong>Model:</strong> {html.escape(MODEL_NAME)}</span>
    <span><strong>Running environment:</strong> {html.escape(RUNNING_ENVIRONMENT)}</span>
    <span><strong>Generated:</strong> {generated_at}</span>
  </div>
</header>"""


def session_card_html(stats):
    tool_badge = ", ".join(f"{k}: {v}" for k, v in list(stats["tool_counts"].items())[:5]) or "No tools"
    return f"""<article class="session-card" data-session-id="{html.escape(stats['id'])}" data-slug="{html.escape(stats['slug'])}" tabindex="0" role="button" aria-label="View {html.escape(stats['title'])}">
  <h2>{html.escape(stats['title'])}</h2>
  <div class="meta">
    <span class="slug">{html.escape(stats['slug'])}</span>
    <span>{fmt_date(stats['created'])} → {fmt_date(stats['updated'])} ({html.escape(stats['duration'])})</span>
    <span>{stats['message_count']} messages · {stats['assistant_count']} assistant · {stats['user_count']} user</span>
    <span>{stats['tool_count']} tool calls</span>
    <span>Outcome: {html.escape(stats['outcome'] or '—')}</span>
  </div>
  <div class="stats-grid">
    <div><strong>Input tokens</strong><br>{stats['tokens'].get('input', 0):,}</div>
    <div><strong>Output tokens</strong><br>{stats['tokens'].get('output', 0):,}</div>
    <div><strong>Cache read</strong><br>{stats['tokens'].get('cache', {}).get('read', 0):,}</div>
    <div><strong>Cost</strong><br>${stats['cost']:.2f}</div>
  </div>
  <p class="tool-summary">Tools: {html.escape(tool_badge)}</p>
  <p class="prompt-preview"><strong>Prompt:</strong> {html.escape(stats['first_user'][:220])}…</p>
  <p class="final-preview"><strong>Final answer:</strong> {html.escape(stats['final_text'][:400])}…</p>
  <button class="open-btn" type="button">Open details →</button>
</article>"""


def detail_html(stats, session, generated_at):
    # Build transcript HTML
    transcript_items = []
    for idx, m in enumerate(session.get("messages", []), start=1):
        if m.get("type") == "user":
            transcript_items.append(f"""<section class="msg user">
  <h3>Message #{idx} — User</h3>
  <p class="msg-time">{fmt_date(m.get('time', {}).get('created'))}</p>
  <div class="msg-body"><p>{html.escape(m.get('text', ''))}</p></div>
</section>""")
        elif m.get("type") == "assistant":
            blocks = []
            for c in m.get("content", []):
                if c.get("type") == "reasoning":
                    blocks.append(f"""<details class="block reasoning"><summary>Reasoning</summary><p>{html.escape(c.get('text', ''))}</p></details>""")
                elif c.get("type") == "text":
                    blocks.append(f"""<div class="block text"><p>{html.escape(c.get('text', ''))}</p></div>""")
                elif c.get("type") == "tool":
                    state = c.get("state", {}) or {}
                    status = state.get("status", "—")
                    tool_name = html.escape(str(c.get("name", "unknown")))
                    tool_id = html.escape(str(c.get("id", "")))
                    inputs = html.escape(json.dumps(state.get("input", {}), indent=2, ensure_ascii=False))
                    outputs = []
                    for part in state.get("content", []) or []:
                        if part.get("type") == "text":
                            outputs.append(html.escape(part.get("text", "")))
                    output_text = html.escape("\n".join(outputs)) if outputs else "—"
                    blocks.append(f"""<div class="block tool">
  <h4>{tool_name} <span class="tool-id">{tool_id}</span> — {html.escape(status)}</h4>
  <details><summary>Input</summary><pre><code>{inputs}</code></pre></details>
  <details><summary>Output</summary><pre><code>{output_text}</code></pre></details>
</div>""")
            blocks_html = "\n".join(blocks)
            transcript_items.append(f"""<section class="msg assistant">
  <h3>Message #{idx} — Assistant</h3>
  <p class="msg-time">{fmt_date(m.get('time', {}).get('created'))}</p>
  <p class="msg-meta">Agent: {html.escape(str(m.get('agent', '')))} · Model: {html.escape(str((m.get('model') or {}).get('id', '')))} · Finish: {html.escape(str(m.get('finish', '')))}</p>
  <p class="msg-meta">Tokens: input {m.get('tokens', {}).get('input', 0):,} · output {m.get('tokens', {}).get('output', 0):,}</p>
  {blocks_html}
</section>""")
        elif m.get("type") == "idle":
            transcript_items.append(f"""<section class="msg idle"><p>Idle — outcome: {html.escape(str(m.get('outcome', '')))}</p></section>""")

    tool_rows = ""
    for name, count in stats["tool_counts"].items():
        pct = round(100 * count / stats["tool_count"], 1) if stats["tool_count"] else 0
        tool_rows += f"""<tr><th>{html.escape(name)}</th><td>{count}</td><td><div class="bar" style="width:{pct}%"></div></td><td>{pct}%</td></tr>"""
    if not tool_rows:
        tool_rows = "<tr><td colspan='4'>No tool calls recorded.</td></tr>"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(stats['title'])} — Past OpenCode Sessions</title>
<style>
body {{ font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #f4f4f4; color: #222; }}
.page-header {{ background: #1a1a1a; color: #fff; padding: 1.5rem; border-radius: 8px; margin-bottom: 1.5rem; }}
.page-header h1 {{ margin: 0 0 .5rem; }}
.page-header p {{ margin: 0; }}
.header-meta {{ display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1rem; }}
.header-meta span {{ background: #333; padding: .35rem .6rem; border-radius: 4px; }}
a.back {{ display: inline-block; margin-bottom: 1rem; text-decoration: none; color: #0066cc; font-weight: bold; }}
.summary-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin: 1rem 0; }}
.summary-grid div {{ background: #fff; padding: 1rem; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }}
table {{ width: 100%; border-collapse: collapse; margin: 1rem 0; background: #fff; }}
th, td {{ padding: .5rem; border-bottom: 1px solid #ddd; text-align: left; }}
.bar {{ height: 12px; background: #4a90e2; border-radius: 2px; }}
.msg {{ background: #fff; padding: 1rem; margin: 1rem 0; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }}
.msg.user {{ border-left: 4px solid #0066cc; }}
.msg.assistant {{ border-left: 4px solid #28a745; }}
.block {{ margin: .75rem 0; padding: .75rem; background: #f8f8f8; border-radius: 4px; }}
.block.tool {{ background: #f0f0f0; }}
pre {{ overflow-x: auto; white-space: pre-wrap; word-break: break-word; }}
details {{ margin: .5rem 0; }}
summary {{ cursor: pointer; font-weight: bold; }}
</style>
</head>
<body>
{header_html(generated_at)}
<a class="back" href="index.html">← Back to summary</a>
<h2>{html.escape(stats['title'])}</h2>
<p>Session ID: <code>{html.escape(stats['id'])}</code> · Slug: <code>{html.escape(stats['slug'])}</code></p>
<p>Created: {fmt_date(stats['created'])} · Updated: {fmt_date(stats['updated'])} · Duration: {html.escape(stats['duration'])} · Outcome: {html.escape(stats['outcome'])}</p>

<h3>Overview</h3>
<div class="summary-grid">
<div><strong>Messages</strong><br>{stats['message_count']}</div>
<div><strong>User / Assistant</strong><br>{stats['user_count']} / {stats['assistant_count']}</div>
<div><strong>Tool calls</strong><br>{stats['tool_count']}</div>
<div><strong>Input tokens</strong><br>{stats['tokens'].get('input', 0):,}</div>
<div><strong>Output tokens</strong><br>{stats['tokens'].get('output', 0):,}</div>
<div><strong>Cache read</strong><br>{stats['tokens'].get('cache', {}).get('read', 0):,}</div>
<div><strong>Cost</strong><br>${stats['cost']:.2f}</div>
</div>

<h3>Tools used</h3>
<table>
<thead><tr><th>Tool</th><th>Calls</th><th>Share</th><th>%</th></tr></thead>
<tbody>{tool_rows}</tbody>
</table>

<h3>First prompt</h3>
<p>{html.escape(stats['first_user'])}</p>

<h3>Final answer</h3>
<p>{html.escape(stats['final_text'])}</p>

<h3>Full transcript</h3>
{''.join(transcript_items)}
<p class="footer">Generated: {generated_at} · Model: {html.escape(MODEL_NAME)} · Running environment: {html.escape(RUNNING_ENVIRONMENT)}</p>
</body>
</html>"""


def index_html(all_sessions, generated_at):
    cards = "\n".join(session_card_html(s) for s, _ in all_sessions)
    total_messages = sum(s["message_count"] for s, _ in all_sessions)
    total_tools = sum(s["tool_count"] for s, _ in all_sessions)
    total_tokens_input = sum(s["tokens"].get("input", 0) for s, _ in all_sessions)
    total_tokens_output = sum(s["tokens"].get("output", 0) for s, _ in all_sessions)
    total_cache = sum(s["tokens"].get("cache", {}).get("read", 0) for s, _ in all_sessions)
    total_cost = sum(s["cost"] for s, _ in all_sessions)
    data_json = escape_js([s for s, _ in all_sessions])

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Past OpenCode Sessions — {html.escape(MODEL_NAME)}</title>
<meta name="description" content="Summary of past OpenCode sessions on this machine.">
<style>
body {{ font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #f4f4f4; color: #222; }}
.page-header {{ background: #1a1a1a; color: #fff; padding: 1.5rem; border-radius: 8px; margin-bottom: 1.5rem; }}
.page-header h1 {{ margin: 0 0 .5rem; }}
.page-header p {{ margin: 0; }}
.header-meta {{ display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1rem; }}
.header-meta span {{ background: #333; padding: .35rem .6rem; border-radius: 4px; }}
.summary-banner {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin: 1rem 0; }}
.summary-banner div {{ background: #fff; padding: 1rem; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }}
.filters {{ display: flex; gap: .75rem; margin: 1rem 0; flex-wrap: wrap; }}
.filters input, .filters select {{ padding: .5rem; border: 1px solid #ccc; border-radius: 4px; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 1rem; }}
.session-card {{ background: #fff; padding: 1rem; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.1); cursor: pointer; }}
.session-card:hover {{ outline: 2px solid #4a90e2; }}
.session-card h2 {{ margin: 0 0 .5rem; }}
.meta {{ display: flex; flex-wrap: wrap; gap: .75rem; font-size: .9rem; color: #555; }}
.stats-grid {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: .75rem; margin: 1rem 0; font-size: .9rem; }}
.stats-grid div {{ background: #f8f8f8; padding: .75rem; border-radius: 4px; }}
.tool-summary, .prompt-preview, .final-preview {{ font-size: .9rem; }}
.open-btn {{ margin-top: .75rem; padding: .5rem 1rem; background: #0066cc; color: #fff; border: none; border-radius: 4px; cursor: pointer; }}
#detail {{ margin-top: 2rem; background: #fff; padding: 1.5rem; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.1); display: none; }}
#detail h2 {{ margin: 0 0 .5rem; }}
#detail .close {{ float: right; background: #ccc; border: none; padding: .25rem .75rem; border-radius: 4px; cursor: pointer; }}
.footer {{ margin-top: 2rem; color: #555; font-size: .9rem; }}
</style>
</head>
<body>
{header_html(generated_at)}
<div class="summary-banner">
  <div><strong>Past sessions</strong><br>{len(all_sessions)}</div>
  <div><strong>Total messages</strong><br>{total_messages:,}</div>
  <div><strong>Total tool calls</strong><br>{total_tools:,}</div>
  <div><strong>Total input tokens</strong><br>{total_tokens_input:,}</div>
  <div><strong>Total output tokens</strong><br>{total_tokens_output:,}</div>
  <div><strong>Total cache read</strong><br>{total_cache:,}</div>
  <div><strong>Total cost</strong><br>${total_cost:.2f}</div>
</div>

<div class="filters">
  <input id="search" type="search" placeholder="Search sessions by title, slug, or tool…" aria-label="Search sessions">
  <select id="sort" aria-label="Sort sessions">
    <option value="newest">Newest first</option>
    <option value="oldest">Oldest first</option>
    <option value="most-tools">Most tool calls</option>
    <option value="most-messages">Most messages</option>
  </select>
</div>

<div class="grid" id="grid">{cards}</div>

<section id="detail" aria-live="polite"></section>

<script>
const sessions = {data_json};
const grid = document.getElementById('grid');
const detail = document.getElementById('detail');
const search = document.getElementById('search');
const sortSel = document.getElementById('sort');

function renderDetail(s) {{
  detail.style.display = 'block';
  detail.innerHTML = `
    <button class="close" type="button" onclick="detail.style.display='none'">Close</button>
    <h2>${{s.title}} <span style="color:#888">(${{s.slug}})</span></h2>
    <p>Created: ${{new Date(s.created*1000).toISOString()}} · Updated: ${{new Date(s.updated*1000).toISOString()}} · Duration: ${{s.duration}} · Outcome: ${{s.outcome || '—'}}</p>
    <p>Messages: ${{s.message_count}} (user ${{s.user_count}}, assistant ${{s.assistant_count}}) · Tool calls: ${{s.tool_count}} · Input tokens: ${{(s.tokens.input || 0).toLocaleString()}} · Output tokens: ${{(s.tokens.output || 0).toLocaleString()}} · Cache read: ${{(s.tokens.cache?.read || 0).toLocaleString()}} · Cost: $${{(s.cost || 0).toFixed(2)}}</p>
    <h3>Tools</h3>
    <p>${{Object.entries(s.tool_counts).map(([k,v]) => k + ': ' + v).join(', ')}}</p>
    <h3>First prompt</h3>
    <p>${{s.first_user.replace(/\\n/g, '<br>')}}</p>
    <h3>Final answer</h3>
    <p>${{s.final_text.replace(/\\n/g, '<br>')}}</p>
    <p><a href="${{s.file}}">Open full detail page →</a></p>
  `;
  window.location.hash = 'session-' + s.id;
  window.scrollTo({{top: detail.offsetTop - 20, behavior: 'smooth'}});
}}

document.querySelectorAll('.session-card').forEach(card => {{
  const open = () => {{
    const id = card.dataset.sessionId;
    const s = sessions.find(x => x.id === id);
    if (s) renderDetail(s);
  }};
  card.addEventListener('click', open);
  card.addEventListener('keydown', e => {{ if (e.key === 'Enter' || e.key === ' ') {{ e.preventDefault(); open(); }} }});
}});

function applyFilter() {{
  const q = search.value.toLowerCase();
  const cards = [...document.querySelectorAll('.session-card')];
  cards.forEach(card => {{
    const text = (card.querySelector('h2')?.textContent + ' ' + card.querySelector('.slug')?.textContent + ' ' + card.querySelector('.tool-summary')?.textContent || '').toLowerCase();
    card.style.display = text.includes(q) || q === '' ? '' : 'none';
  }});
  const visible = cards.filter(c => c.style.display !== 'none');
  if (sortSel.value === 'oldest') visible.reverse();
  if (sortSel.value === 'most-tools') visible.sort((a,b) => parseInt(b.textContent.match(/\\d+ tool calls/)[0]) - parseInt(a.textContent.match(/\\d+ tool calls/)[0]));
  if (sortSel.value === 'most-messages') visible.sort((a,b) => parseInt(b.textContent.match(/\\d+ messages/)[0]) - parseInt(a.textContent.match(/\\d+ messages/)[0]));
  visible.forEach(c => grid.appendChild(c));
}}
search.addEventListener('input', applyFilter);
sortSel.addEventListener('change', applyFilter);
</script>
<p class="footer">Generated: {generated_at} · Model: {html.escape(MODEL_NAME)} · Running environment: {html.escape(RUNNING_ENVIRONMENT)} · The current session is excluded. Filesystem paths are omitted.</p>
</body>
</html>"""


def main():
    generated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    sessions = load_sessions()
    if not sessions:
        print("No past sessions found (excluding current).")
        return
    for stats, session in sessions:
        (BASE / f"{stats['slug']}.html").write_text(detail_html(stats, session, generated_at))
    (BASE / "index.html").write_text(index_html(sessions, generated_at))
    print(f"Generated index.html + {len(sessions)} detail pages for: {[s['title'] for s, _ in sessions]}")


if __name__ == "__main__":
    main()
