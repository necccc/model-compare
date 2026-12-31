#!/usr/bin/env node
/**
 * Export all OpenCode sessions (except the current one) into this folder:
 *   analysis/sessions/<slug>.json  - sanitized conversation data per session
 *   analysis/index.html            - graphical summary page
 */
import { Database } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DB = path.join(os.homedir(), '.local/share/opencode/opencode.db');
const CURRENT = process.env.OPENCODE_SESSION_ID;
const OUT_DIR = path.dirname(fileURLToPath(import.meta.url));

const db = new Database(DB, { readOnly: true });

// ---------------------------------------------------------------------------
// Sanitization: never surface filesystem pathnames
// ---------------------------------------------------------------------------
const ABS_PATH = /(?:[A-Z]:[\\/]|~?\/|\\)[A-Za-z0-9._\-]+(?:[\\/][A-Za-z0-9._\-]+)+/g;
function maskPath(s) {
  return s.replace(ABS_PATH, (m) => m.split(/[\\/]/).pop() || 'file');
}
const DROP_KEYS = new Set(['directory', 'cwd', 'project', 'snapshot']);
function sanitize(value) {
  if (typeof value === 'string') return maskPath(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (DROP_KEYS.has(k)) continue;
      out[k] = sanitize(v);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Data collection
// ---------------------------------------------------------------------------
const sessions = db
  .prepare('SELECT * FROM session_v2 WHERE id != ? ORDER BY time_updated DESC')
  .all(CURRENT);

const partsStmt = db.prepare('SELECT * FROM session_part WHERE session_id = ? ORDER BY ordinal');
const messagesStmt = db.prepare('SELECT * FROM session_message WHERE session_id = ? ORDER BY seq');

const exported = [];
for (const s of sessions) {
  const messages = messagesStmt.all(s.id);
  const parts = partsStmt.all(s.id);
  const byMessage = new Map();
  for (const p of parts) {
    const list = byMessage.get(p.message_id) ?? [];
    list.push({ ordinal: p.ordinal, type: p.type, call_id: p.call_id, data: sanitize(JSON.parse(p.data)) });
    byMessage.set(p.message_id, list);
  }
  const msgs = messages.map((m) => {
    const data = JSON.parse(m.data);
    const partsList = byMessage.get(m.id) ?? [];
    return {
      id: m.id,
      type: m.type,
      seq: m.seq,
      created: m.time_created,
      updated: m.time_updated,
      text: data.text ?? null,
      agent: data.agent ?? null,
      model: data.model ?? null,
      parts: partsList,
    };
  });
  exported.push({
    id: s.id,
    slug: s.slug,
    title: s.title,
    agent: s.agent,
    model: s.model,
    cost: s.cost,
    tokens: {
      input: s.tokens_input,
      output: s.tokens_output,
      reasoning: s.tokens_reasoning,
      cache_read: s.tokens_cache_read,
      cache_write: s.tokens_cache_write,
    },
    created: s.time_created,
    updated: s.time_updated,
    summary: {
      additions: s.summary_additions,
      deletions: s.summary_deletions,
      files: s.summary_files,
    },
    messages: msgs,
  });
}

const outDir = path.join(OUT_DIR, 'sessions');
fs.mkdirSync(outDir, { recursive: true });
for (const s of exported) {
  fs.writeFileSync(path.join(outDir, `${s.slug}.json`), JSON.stringify(s, null, 2));
}
db.close();

// ---------------------------------------------------------------------------
// HTML generation
// ---------------------------------------------------------------------------
const payload = JSON.stringify({ sessions: exported }).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenCode Sessions</title>
<style>
  :root{
    --bg:#0e1116; --panel:#161b22; --panel2:#1c2330; --border:#2b3444;
    --text:#d7e0ea; --dim:#8b98a8; --accent:#5ec8f2; --accent2:#7ee7d0;
    --ok:#3fbf7c; --err:#e0564a; --warn:#e0a33f; --user:#2b3f5c;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .wrap{max-width:1100px;margin:0 auto;padding:28px 20px}
  header{border-bottom:1px solid var(--border);padding-bottom:20px;margin-bottom:28px}
  header h1{margin:0 0 6px;font-size:26px;letter-spacing:.3px}
  header .sub{color:var(--dim);font-size:14px}
  header .badge{display:inline-block;background:var(--panel2);border:1px solid var(--border);border-radius:999px;padding:4px 12px;margin:6px 6px 0 0;font-size:13px;color:var(--accent)}
  header .badge.env{color:var(--accent2)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:28px}
  .stat{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px 16px}
  .stat .v{font-size:20px;font-weight:600}
  .stat .k{color:var(--dim);font-size:12px;margin-top:4px}
  h2{margin:28px 0 14px;font-size:18px}
  .chart{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:16px}
  .row{display:grid;grid-template-columns:170px 1fr;gap:10px;align-items:center;padding:5px 0;cursor:pointer}
  .row:hover .bar{filter:brightness(1.25)}
  .row .label{font-size:13px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bar{height:22px;background:var(--panel2);border-radius:6px;position:relative}
  .bar .fill{height:100%;border-radius:6px;background:linear-gradient(90deg,#2f6f8f,var(--accent));min-width:3px}
  .bar .val{position:absolute;right:8px;top:0;line-height:22px;font-size:12px;color:var(--dim)}
  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
  .card{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:18px;cursor:pointer;transition:border-color .15s,transform .15s}
  .card:hover{border-color:var(--accent);transform:translateY(-2px)}
  .card .title{font-size:17px;font-weight:600;margin-bottom:6px}
  .card .meta{color:var(--dim);font-size:13px;display:flex;flex-wrap:wrap;gap:4px 14px}
  .card .chips{margin-top:12px;display:flex;flex-wrap:wrap;gap:6px}
  .chip{background:var(--panel2);border-radius:999px;padding:2px 10px;font-size:12px;color:var(--dim)}
  .chip.tok{color:var(--accent)}
  .chip.tool{color:var(--accent2)}
  .chip.cost{color:var(--warn)}
  .chip.mod{color:#c9a8ff}
  .detail-head{display:flex;align-items:center;gap:12px;margin-bottom:16px}
  .back{background:var(--panel2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px 14px;cursor:pointer;font-size:14px}
  .back:hover{border-color:var(--accent)}
  .detail-title{font-size:20px;font-weight:600}
  .tokenbar{display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--panel2);margin:12px 0 4px}
  .tokenbar div{min-width:2px}
  .t-input{background:#3a7f5c}.t-output{background:#3f6fbf}.t-reason{background:#8f5fbf}.t-cachew{background:#bf7f3f}.t-cacher{background:#5f8fbf}
  .legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--dim)}
  .legend span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:1px}
  .lg-input::before{background:#3a7f5c}.lg-output::before{background:#3f6fbf}.lg-reason::before{background:#8f5fbf}.lg-cachew::before{background:#bf7f3f}.lg-cacher::before{background:#5f8fbf}
  .msg{border:1px solid var(--border);border-radius:12px;margin:12px 0;overflow:hidden}
  .msg.user{background:var(--user)}
  .msg .mhead{padding:8px 14px;font-size:12px;color:var(--dim);background:var(--panel2);border-bottom:1px solid var(--border)}
  .msg.user .mhead{background:transparent;border-bottom:0}
  .msg .mbody{padding:12px 16px}
  .msg.user .mbody{background:var(--user)}
  .asst{display:flex;gap:10px;align-items:center}
  .asst .dot{width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,#2f6f8f,#5ec8f2);display:flex;align-items:center;justify-content:center;font-size:13px;color:#fff;font-weight:700}
  .asst .who{font-weight:600;font-size:13px;color:var(--accent)}
  .asst .when{font-size:12px;color:var(--dim)}
  details.reasoning{margin:8px 0;border:1px solid var(--border);border-radius:10px;background:var(--panel2)}
  details.reasoning summary{cursor:pointer;padding:8px 12px;font-size:13px;color:#b9a8e8;list-style:none}
  details.reasoning summary::before{content:"\\25B8";margin-right:8px;color:#8f5fbf}
  details.reasoning .body{padding:0 12px 10px;font-size:13px;color:var(--dim);white-space:pre-wrap}
  .text{white-space:pre-wrap;font-size:14px}
  .text code{background:#0a0d12;border:1px solid var(--border);border-radius:4px;padding:1px 5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
  .text pre{background:#0a0d12;border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin:8px 0;overflow-x:auto;font-size:12.5px}
  .text .code-lang{color:var(--dim);font-size:11px;margin-bottom:4px}
  .text ul,.text ol{margin:6px 0;padding-left:20px}
  .tool{border:1px solid var(--border);border-radius:10px;margin:10px 0;background:var(--panel2)}
  .tool summary{cursor:pointer;padding:8px 12px;display:flex;gap:10px;align-items:center;list-style:none;font-size:13px}
  .tool summary .name{font-weight:600;color:var(--accent2)}
  .badge{border-radius:999px;padding:1px 9px;font-size:11px;border:1px solid var(--border)}
  .badge.ok{color:var(--ok)}.badge.err{color:var(--err)}.badge.run{color:var(--warn)}
  .tool .args{padding:0 12px 4px;font-size:12px;color:var(--dim);white-space:pre-wrap}
  .tool .out{padding:8px 12px;font-size:12px;color:var(--dim);white-space:pre-wrap;max-height:220px;overflow:hidden;border-top:1px solid var(--border)}
  .tool .out.open{max-height:none;overflow:auto}
  .tool .expand{padding:6px 12px;font-size:12px;color:var(--accent);cursor:pointer;border-top:1px solid var(--border)}
  .hidden{display:none}
  .count{color:var(--dim);font-size:13px;margin:18px 0 6px}
  .empty{color:var(--dim)}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>OpenCode Sessions</h1>
    <div class="sub">All past sessions exported from the local session store</div>
    <div>
      <span class="badge">Model: Qwen3.8 27B Fable 5 Coding Distilled</span>
      <span class="badge env">Intel(R) Core(TM) i5-14600K 32 GB RAM, Nvidia RTX 5080 16 GB</span>
    </div>
  </header>
  <div id="app"></div>
</div>
<script>
const DATA = ${payload};

const app = document.getElementById('app');
const fmtN = n => (n ?? 0).toLocaleString('en-US');
const fmtTime = ms => new Date(ms).toLocaleString('en-US',{dateStyle:'medium'});
const fmtDur = ms => { const s = Math.max(1, Math.round(ms/1000)); return s >= 3600 ? Math.floor(s/3600)+'h'+Math.floor((s%3600)/60)+'m' : s >= 60 ? Math.floor(s/60)+'m'+(s%60)+'s' : s+'s'; };
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function md(s){
  let out = esc(s);
  out = out.replace(/\`\`\`([a-zA-Z0-9]*)\\n([\\s\\S]*?)\`\`\`/g, (m,lang,code) => '<div class="code-block"><div class="code-lang">'+lang+'</div><pre>'+code+'</pre></div>');
  out = out.replace(/\`([^\`\`]+)\`/g, '<code>$1</code>');
  out = out.replace(/^#{1,6} (.*)$/gm, '<strong>$1</strong>');
  out = out.replace(/(^|\\n)(-|\\d\\.) /g, '$1&bull; ');
  return out.replace(/\\n/g,'<br>');
}

function toolCall(p){
  const d = p.data ?? {};
  const name = d.name ?? 'tool';
  const st = d.state?.status ?? 'unknown';
  const badge = st === 'completed' ? '<span class="badge ok">done</span>' : st === 'error' ? '<span class="badge err">error</span>' : '<span class="badge run">'+esc(st)+'</span>';
  const args = d.state?.input ? esc(JSON.stringify(d.state.input,null,2)) : '';
  const outs = (d.state?.content ?? []);
  const outText = outs.map(c => (c.type === 'text' ? c.text : JSON.stringify(c))).join('\\n\\n');
  const long = outText.length > 900;
  const oid = 'o_'+Math.random().toString(36).slice(2);
  return '<details class="tool"><summary><span class="name">'+esc(name)+'</span>'+badge+'<span class="args-inline">'+esc(name)+'( … )</span></summary>'
    + (args ? '<div class="args">'+args+'</div>' : '')
    + (long ? '<div id="'+oid+'" class="out">'+esc(outText)+'</div><div class="expand" data-t="'+oid+'">show more</div>' : (outText ? '<div class="out">'+esc(outText)+'</div>' : ''))
    + '</details>';
}

function partHtml(p){
  if (p.type === 'reasoning') return '<details class="reasoning"><summary>reasoning</summary><div class="body">'+esc(p.data?.text ?? '')+'</div></details>';
  if (p.type === 'text') return '<div class="text">'+md(p.data?.text ?? '')+'</div>';
  if (p.type === 'tool') return toolCall(p);
  return '<div class="text">'+md(JSON.stringify(p.data ?? {}))+'</div>';
}

function sessionCard(s, i){
  const tokens = s.tokens;
  const total = tokens.input + tokens.output + tokens.reasoning + tokens.cache_read + tokens.cache_write;
  const tools = s.messages.flatMap(m => m.parts.filter(p => p.type === 'tool'));
  return '<div class="card" data-session="'+i+'">'
    + '<div class="title">'+esc(s.title ?? s.slug)+'</div>'
    + '<div class="meta"><span>'+fmtTime(s.created)+'</span><span>duration '+fmtDur(s.updated - s.created)+'</span></div>'
    + '<div class="chips"><span class="chip tok">'+fmtN(total)+' tokens</span><span class="chip tool">'+tools.length+' tool calls</span>'
    + (s.cost ? '<span class="chip cost">$'+Number(s.cost).toFixed(4)+'</span>' : '')
    + (s.model ? '<span class="chip mod">'+esc(s.model)+'</span>' : '')
    + '</div></div>';
}

function messageHtml(m){
  if (m.type === 'user') {
    return '<div class="msg user"><div class="mhead">user &bull; '+fmtTime(m.created)+'</div><div class="mbody text">'+md(m.text ?? '')+'</div></div>';
  }
  if (m.type === 'assistant') {
    const who = m.agent ? m.agent : 'assistant';
    const head = '<div class="asst"><div class="dot">A</div><div class="who">'+esc(who)+(m.model ? ' &bull; '+esc(m.model) : '')+'</div><div class="when">'+fmtTime(m.created)+'</div></div>';
    return '<div class="msg"><div class="mhead">'+head+'</div><div class="mbody">'+m.parts.map(partHtml).join('')+'</div></div>';
  }
  return '';
}

function viewList(){
  const total = DATA.sessions;
  const sumTokens = total.reduce((a,s) => a + Object.values(s.tokens).reduce((x,y)=>x+y,0), 0);
  const sumCost = total.reduce((a,s) => a + (s.cost ?? 0), 0);
  const maxTokens = Math.max(...total.map(s => Object.values(s.tokens).reduce((x,y)=>x+y,0)), 1);
  const chart = total.map((s,i) => {
    const t = Object.values(s.tokens).reduce((x,y)=>x+y,0);
    return '<div class="row" data-session="'+i+'"><div class="label">'+esc(s.title ?? s.slug)+'</div><div class="bar"><div class="fill" style="width:'+(t/maxTokens*100)+'%"></div><div class="val">'+fmtN(t)+'</div></div></div>';
  }).join('');
  const cards = total.map((s,i) => sessionCard(s,i)).join('');
  return '<div class="grid">'
    + '<div class="stat"><div class="v">'+total.length+'</div><div class="k">sessions</div></div>'
    + '<div class="stat"><div class="v">'+fmtN(sumTokens)+'</div><div class="k">total tokens</div></div>'
    + '<div class="stat"><div class="v">$'+sumCost.toFixed(4)+'</div><div class="k">total cost</div></div>'
    + '<div class="stat"><div class="v">'+total.reduce((a,s)=>a+s.messages.length,0)+'</div><div class="k">messages</div></div>'
    + '</div>'
    + '<h2>Token usage</h2><div class="chart">'+chart+'</div>'
    + '<h2>Sessions</h2><div class="cards">'+cards+'</div>';
}

function viewDetail(s){
  const tokens = s.tokens;
  const total = tokens.input + tokens.output + tokens.reasoning + tokens.cache_read + tokens.cache_write;
  const pct = k => total ? (tokens[k]/total*100) : 0;
  const bar = '<div class="tokenbar">'
    + '<div class="t-input" style="width:'+pct('input')+'%"></div><div class="t-output" style="width:'+pct('output')+'%"></div><div class="t-reason" style="width:'+pct('reasoning')+'%"></div><div class="t-cachew" style="width:'+pct('cache_write')+'%"></div><div class="t-cacher" style="width:'+pct('cache_read')+'%"></div></div>'
    + '<div class="legend"><span class="lg-input">input '+fmtN(tokens.input)+'</span><span class="lg-output">output '+fmtN(tokens.output)+'</span><span class="lg-reason">reasoning '+fmtN(tokens.reasoning)+'</span><span class="lg-cachew">cache write '+fmtN(tokens.cache_write)+'</span><span class="lg-cacher">cache read '+fmtN(tokens.cache_read)+'</span></div>';
  const files = s.summary;
  const filesTxt = (files && (files.additions || files.deletions || files.files)) ? '<div class="stat"><div class="v">'+fmtN(files.files)+'</div><div class="k">files touched (+'+fmtN(files.additions)+' / &minus;'+fmtN(files.deletions)+')</div></div>' : '';
  const tools = s.messages.flatMap(m => m.parts.filter(p => p.type === 'tool'));
  const toolByType = {};
  for (const p of tools) toolByType[p.data?.name ?? '?'] = (toolByType[p.data?.name ?? '?'] ?? 0) + 1;
  const toolRows = Object.entries(toolByType).map(([k,v]) => '<span class="chip tool">'+esc(k)+' ×'+v+'</span>').join('');
  const msgs = s.messages.map(messageHtml).join('');
  return '<div class="detail-head"><button class="back" onclick="back()">← all sessions</button><div class="detail-title">'+esc(s.title ?? s.slug)+'</div></div>'
    + '<div class="grid"><div class="stat"><div class="v">'+fmtTime(s.created)+'</div><div class="k">started</div></div>'
    + '<div class="stat"><div class="v">'+fmtDur(s.updated - s.created)+'</div><div class="k">duration</div></div>'
    + '<div class="stat"><div class="v">'+fmtN(total)+'</div><div class="k">tokens</div></div>'
    + '<div class="stat"><div class="v">$'+Number(s.cost ?? 0).toFixed(4)+'</div><div class="k">cost</div></div>' + filesTxt + '</div>'
    + bar + '<div class="count">'+s.messages.length+' messages &bull; '+tools.length+' tool calls</div>'
    + (toolRows ? '<div class="chips" style="margin-bottom:18px">'+toolRows+'</div>' : '')
    + msgs;
}

let current = null;
function render(){
  if (current === null) app.innerHTML = viewList();
  else app.innerHTML = viewDetail(DATA.sessions[current]);
}
function back(){ current = null; render(); }
render();
app.addEventListener('click', e => {
  const el = e.target.closest('[data-session]');
  if (el && !current === null ? false : el) {}
  if (el) { current = Number(el.dataset.session); render(); }
  if (e.target.classList.contains('expand')) {
    const o = document.getElementById(e.target.dataset.t);
    o.classList.toggle('open');
    e.target.textContent = o.classList.contains('open') ? 'hide' : 'show more';
  }
});
</script>
</body>
</html>`;

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html);
console.log(`exported ${exported.length} sessions -> ${OUT_DIR}`);
for (const s of exported) console.log(`  ${s.slug}  "${s.title}"  ${Object.values(s.tokens).reduce((a,b)=>a+b,0)} tokens`);
