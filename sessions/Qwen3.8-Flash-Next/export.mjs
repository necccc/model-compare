#!/usr/bin/env node
// Export every OpenCode session on this machine (except the current one) and
// render a browsable HTML report of the past sessions.
//
//   node analysis/export.mjs
//
// Output:
//   analysis/index.html            summary page (click a session for full detail)
//   analysis/sessions/<slug>.json  raw export of each session
//   analysis/manifest.json         index of exported sessions

import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SESSIONS_DIR = path.join(ROOT, "sessions");

const RUNTIME = "Intel(R) Core(TM) i5-14600K 32 GB RAM, Nvidia RTX 5080 16 GB";
const MODEL_NAME = "Qwen3.8 Flash Next";
const CURRENT_SESSION = process.env.OPENCODE_SESSION_ID || "";
const TOOL_OUTPUT_LIMIT = 2000;

// The local provider exposes one model; label it for the report.
const MODEL_LABELS = { "local/coder": MODEL_NAME };

function api(url) {
  return new Promise((resolve, reject) => {
    execFile("opencode", ["api", "get", url], (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error(`Bad JSON from ${url}: ${e.message}`));
      }
    });
  });
}

// Every path (absolute or relative) is reduced to its file name so no machine
// pathnames appear in the report. URLs are left untouched, as are route
// templates such as "tasks/:id" and numeric ratios such as "12/12".
function scrub(text) {
  if (typeof text !== "string") return text;
  const urls = [];
  let out = text.replace(/https?:\/\/[^\s)<>"']+/g, (m) => {
    urls.push(m);
    return `\u0000u${urls.length - 1}\u0000`;
  });
  out = out.replace(/(?:\/+)?(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+/g, (m) => {
    const parts = m.split("/").filter(Boolean);
    if (parts.length < 2) return m;
    if (/^[0-9/]+$/.test(m)) return m;
    return parts[parts.length - 1];
  });
  return out.replace(/\u0000u(\d+)\u0000/g, (_, i) => urls[Number(i)]);
}

function truncate(text, limit) {
  if (typeof text !== "string") return "";
  return text.length > limit ? text.slice(0, limit) + "…" : text;
}

function summarizeInput(input) {
  if (!input || typeof input !== "object") return "";
  const bits = [];
  for (const [key, value] of Object.entries(input)) {
    if (key === "command" && typeof value === "string") {
      bits.push(scrub(truncate(value, 400)));
    } else if (typeof value === "string") {
      bits.push(`${key}: ${scrub(truncate(value, 120))}`);
    } else if (value !== undefined && value !== null) {
      bits.push(`${key}: ${JSON.stringify(value)}`);
    }
  }
  return bits.join(" · ");
}

function normalize(raw) {
  const info = raw.info;
  const messages = raw.messages || [];
  const models = new Map();
  const agents = new Map();
  const tools = new Map();
  const files = new Set();

  const timeline = messages.map((m) => {
    const model = m.model ? `${m.model.providerID}/${m.model.id}` : "";
    if (model) models.set(model, (models.get(model) || 0) + 1);
    if (m.agent) agents.set(m.agent, (agents.get(m.agent) || 0) + 1);

    const items = [];
    if (m.type === "user" && typeof m.text === "string" && m.text.trim()) {
      items.push({ kind: "text", text: scrub(m.text) });
    }
    for (const part of m.content || []) {
      if (part.type === "tool") {
        const name = part.name || "tool";
        tools.set(name, (tools.get(name) || 0) + 1);
        const out = (part.state?.content || [])
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n");
        const input = summarizeInput(part.state?.input);
        const target = part.state?.input?.path || part.state?.input?.file || part.state?.input?.filePath;
        if (typeof target === "string") {
          const base = scrub(target).split("/").pop();
          if (base && /\.[A-Za-z0-9]+$/.test(base)) files.add(base);
        }
        items.push({
          kind: "tool",
          name,
          input,
          output: truncate(scrub(out), TOOL_OUTPUT_LIMIT),
          outputChars: out.length,
          status: part.state?.status || "unknown",
          time: part.time?.created,
        });
      } else if (part.type === "text") {
        items.push({ kind: "text", text: scrub(part.text || "") });
      } else if (part.type === "reasoning") {
        items.push({
          kind: "reasoning",
          text: truncate(scrub(part.text || ""), 1500),
        });
      }
    }
    return {
      id: m.id,
      type: m.type,
      agent: m.agent,
      model,
      time: m.time,
      tokens: m.tokens,
      finish: m.finish,
      outcome: m.outcome,
      items,
    };
  }).filter((event) => event.items.length > 0);

  const first = timeline.filter((m) => m.type === "user").map((m) => m.items.find((i) => i.kind === "text")?.text || "");
  const final = [...timeline].reverse().find((m) => m.type === "assistant" && m.items.some((i) => i.kind === "text"));

  return {
    id: info.id,
    title: info.title || "Untitled session",
    created: info.time?.created,
    updated: info.time?.updated,
    busy: info.time?.busy,
    idle: info.time?.idle,
    duration: (info.time?.updated || 0) - (info.time?.created || 0),
    outcome: info.outcome || "unknown",
    cost: info.cost || 0,
    tokens: info.tokens || { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    messageCount: timeline.length,
    userPrompts: first.length,
    toolCalls: [...tools.values()].reduce((a, b) => a + b, 0),
    tools: [...tools.entries()].sort((a, b) => b[1] - a[1]),
    models: [...models.entries()].sort((a, b) => b[1] - a[1]),
    agents: [...agents.entries()],
    files: [...files].sort(),
    openingPrompt: first[0] || "",
    finalSummary: (final?.items.find((i) => i.kind === "text")?.text || "").slice(0, 4000),
    timeline,
  };
}

async function main() {
  mkdirSync(SESSIONS_DIR, { recursive: true });

  const list = await api("/api/session?limit=200");
  const all = list.data || list;
  const targets = all.filter((s) => s.id !== CURRENT_SESSION);

  console.log(`Found ${(list.data || []).length} sessions, exporting ${targets.length} (current session skipped).`);

  const manifest = [];
  for (const s of targets) {
    const raw = await api(`/api/experimental/session/${s.id}/export`);
    const exportData = raw.data ?? raw;
    const normalized = normalize(exportData);
    const slug = normalized.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || normalized.id;
    normalized.slug = slug;
    const file = path.join(SESSIONS_DIR, `${slug}.json`);
    writeFileSync(file, JSON.stringify(exportData, null, 2));
    manifest.push(normalized);
    console.log(`  exported ${normalized.title} → sessions/${slug}.json (${normalized.messageCount} messages, ${normalized.toolCalls} tool calls)`);
  }

  manifest.sort((a, b) => b.created - a.created);

  const data = {
    generated: new Date().toISOString(),
    runtime: RUNTIME,
    model: MODEL_NAME,
    skipped: CURRENT_SESSION,
    sessions: manifest,
  };

  writeFileSync(path.join(ROOT, "manifest.json"), JSON.stringify(data, null, 2));

  const template = readFileSync(path.join(ROOT, "template.html"), "utf8");
  const json = JSON.stringify(data).replace(/<\/(script)/gi, "<\\/$1");
  // split/join instead of replace: a "$'" inside the JSON would otherwise be
  // expanded as a replacement pattern.
  writeFileSync(path.join(ROOT, "index.html"), template.split("__DATA__").join(json));
  console.log(`Wrote index.html with ${manifest.length} sessions.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
