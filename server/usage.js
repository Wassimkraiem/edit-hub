// local addition: what a Director conversation and each of its crew agents used, read from Claude Code's own
// conversation logs (<transcripts of the crew folder>/<id>.jsonl and <id>/subagents/agent-*.jsonl). Works the same for
// the chat Director and the terminal Director (which reports nothing to VideoHub while it runs). Estimates at API list
// prices, not a bill: on a Claude plan this is how much of the limit was used.
import fs from 'node:fs';
import path from 'node:path';
import { transcriptsOf } from './history.js';

// $ per million tokens (Claude API list prices, 2026-11). Cache writes: 1.25× input for 5 minutes, 2× for 1 hour.
// shortcut: a fixed table, update it when prices change (a model not listed shows its tokens without $)
export const PRICES = {
  opus: { in: 4, out: 20, read: 0.2 }, sonnet: { in: 2, out: 10, read: 0.1 },
  haiku: { in: 0.1, out: 0.5, read: 0.01 }, fable: { in: 8, out: 40, read: 0.2 },
};
const family = model => (/claude-([a-z]+)/.exec(String(model)) || [])[1];
// parts: what the cost went on - re-reading the conversation (cache read), writing it to the cache, the answer (output,
// thinking included), uncached input. startCtx: the context before any work (instructions, tools, skills list);
// peakCtx: the biggest it got (every turn re-sends it).
const empty = () => ({ fresh: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0, priced: true, models: {}, turns: 0, startCtx: 0, peakCtx: 0, parts: { read: 0, write: 0, output: 0, fresh: 0 } });
function add(t, u, model) {
  const write = u.cache_creation_input_tokens || 0, long = u.cache_creation?.ephemeral_1h_input_tokens || 0, short = write - long;
  const c = { fresh: u.input_tokens || 0, cacheWrite: write, cacheRead: u.cache_read_input_tokens || 0, output: u.output_tokens || 0 };
  for (const k of Object.keys(c)) t[k] += c[k];
  const ctx = c.fresh + c.cacheWrite + c.cacheRead; t.turns++; if (!t.startCtx) t.startCtx = ctx; t.peakCtx = Math.max(t.peakCtx, ctx);
  const p = PRICES[family(model)];
  const parts = p ? { read: c.cacheRead * p.read, write: (short * 1.25 + long * 2) * p.in, output: c.output * p.out, fresh: c.fresh * p.in } : { read: 0, write: 0, output: 0, fresh: 0 };
  for (const k in parts) t.parts[k] += parts[k] / 1e6;
  const cost = (parts.read + parts.write + parts.output + parts.fresh) / 1e6;
  if (!p) t.priced = false;
  t.cost += cost;
  const m = t.models[family(model) || String(model)] ||= { tokens: 0, cost: 0 };
  m.tokens += c.fresh + c.cacheWrite + c.cacheRead + c.output; m.cost += cost;
}
// one log file → its totals; each API response counted once (parallel tool calls repeat the same message id)
export function totalsOf(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const t = empty(), seen = new Set(); let codeMode = false;
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.type !== 'assistant' || !m.message?.usage) continue;
    if (Array.isArray(m.message.content) && m.message.content.some(b => b.type === 'tool_use' && b.name === 'REPL')) codeMode = true;   // Code Mode runs its code through the REPL tool
    if (seen.has(m.message.id)) continue; seen.add(m.message.id);
    add(t, m.message.usage, m.message.model);
  }
  return { ...t, calls: seen.size, codeMode };
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
// Claude Code's own record of each crew agent of a conversation (agent-<id>.meta.json): the Director's call that
// launched it (toolUseId), its type and whether it finished. VideoHub checks its "working" agents against it.
export function agentMetas({ cwd, session } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(session))) return [];
  const subs = path.join(transcriptsOf(cwd), session, 'subagents');
  let files = []; try { files = fs.readdirSync(subs).filter(f => /^agent-\w+\.meta\.json$/.test(f)); } catch { return []; }
  const at = f => { try { return fs.statSync(path.join(subs, f)).mtimeMs; } catch { return 0; } };
  return files.map(f => ({ agentId: f.slice(6, -10), ...readJson(path.join(subs, f)), mtime: at(f) })).filter(m => m.toolUseId);
}
const bad = (msg, code) => Object.assign(new Error(msg), { code });
// a conversation: the Director's own work, each crew agent run and the sum; or one agent run (agent = its id).
// No session id: the most recent conversation of the folder.
export function usage({ cwd, session, agent } = {}) {
  const dir = transcriptsOf(cwd);
  if (!session) { try { session = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0]?.f.slice(0, -6); } catch { } }
  if (!session) throw bad('No conversation yet', 404);
  if (!/^[0-9a-f-]{36}$/i.test(session)) throw bad('Bad conversation id', 400);
  if (agent && !/^\w{1,64}$/.test(agent)) throw bad('Bad agent id', 400);
  const subs = path.join(dir, session, 'subagents');
  const agentRow = id => { const t = totalsOf(path.join(subs, `agent-${id}.jsonl`)); if (!t) return null; const meta = readJson(path.join(subs, `agent-${id}.meta.json`)); return { id, agent: meta.agentType || 'crew agent', description: meta.description || '', ...t }; };
  if (agent) return agentRow(agent) || (() => { throw bad('That agent has no log yet', 404); })();
  const director = totalsOf(path.join(dir, session + '.jsonl'));
  if (!director) throw bad('No log for this conversation', 404);
  let ids = []; try { ids = fs.readdirSync(subs).filter(f => /^agent-\w+\.jsonl$/.test(f)).map(f => f.slice(6, -6)); } catch { }
  const agents = ids.map(agentRow).filter(Boolean);
  const total = empty(); total.codeMode = director.codeMode || agents.some(a => a.codeMode);
  for (const r of [director, ...agents]) {
    for (const k of ['fresh', 'cacheWrite', 'cacheRead', 'output', 'cost', 'turns']) total[k] += r[k];
    for (const k in r.parts) total.parts[k] += r.parts[k]; total.peakCtx = Math.max(total.peakCtx, r.peakCtx);
    if (!r.priced) total.priced = false;
    for (const [m, v] of Object.entries(r.models)) { const x = total.models[m] ||= { tokens: 0, cost: 0 }; x.tokens += v.tokens; x.cost += v.cost; }
  }
  director.why = diagnose(director, 'director'); for (const a of agents) a.why = diagnose(a, 'agent');
  return { session, director, agents, total };
}

// why a run cost what it did, in plain words, biggest cause first: [{ cause, fix }]. Thresholds from measured jobs
// (2026-11-23: editors peaked at 145-181k, wrote 130-250k output on Opus; a Director conversation reached 229k).
export function diagnose(r, role = 'agent') {
  const out = [], k = n => Math.round(n / 1e3) + 'k', share = x => r.cost > 0 ? x / r.cost : 0;
  if (role === 'director' && r.peakCtx > 100e3) out.push({ w: share(r.parts.read + r.parts.write), cause: `The conversation grew to ${k(r.peakCtx)} tokens; every message and every agent report re-sends all of it.`, fix: 'One job per conversation: write the handoff, then New conversation.' });
  if (role !== 'director' && r.peakCtx > 120e3) out.push({ w: share(r.parts.read + r.parts.write), cause: `Its context grew to ${k(r.peakCtx)} tokens over ${r.turns} turns, and each turn re-sends it.`, fix: 'Smaller jobs per agent (one film, one pass), small outputs (grep / sed -n, not whole files), reuse kits and parts instead of re-reading.' });
  if (share(r.parts.output) > 0.3) out.push({ w: share(r.parts.output), cause: `It wrote ${k(r.output)} tokens (answers, thinking and whole files), the most expensive kind.`, fix: 'Edit files in place instead of rewriting them; a cheaper model for mechanical build steps.' });
  if (r.startCtx > 40e3) out.push({ w: 0.05, cause: `It started at ${k(r.startCtx)} tokens before doing anything (instructions, tools, skills list).`, fix: 'Fewer skills and MCP tools in this Director\'s kit.' });
  const opus = Object.keys(r.models || {}).includes('opus');
  if (opus && r.cost > 3) out.push({ w: 0.04, cause: 'Runs on Opus, which uses a plan\'s limits fastest.', fix: 'Opus for planning; Sonnet can build from an approved plan.' });
  return out.sort((a, b) => b.w - a.w).map(({ cause, fix }) => ({ cause, fix }));
}
