// local addition: the way back to the Claude conversation that is editing a film (no crew needed).
// Every review button the user presses (rough cut approved, storyboard approved or noted, notes sent, film approved)
// appends one line to <film>/.videohub/events.jsonl. The conversation waits on it with `node server/cli.js hub_wait
// {"project": ...}` in the background: the wait returns the new events, marks them seen and wakes the conversation.
// With the crew switched on (Settings, `crew`), the same messages go to the Director as before.
import fs from 'node:fs';
import path from 'node:path';
import { project } from './scan.js';
import { vhDir } from './notes.js';
import { config } from './config.js';
import { say } from './director.js';
import { readJson, writeJson } from './util.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findClaude, cleanEnv } from './terminal.js';
import * as accounts from './accounts.js';

const file = p => path.join(vhDir(p), 'events.jsonl');
const seenFile = p => path.join(vhDir(p), 'events.seen.json');
export function list(p) {
  try { return fs.readFileSync(file(p), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
export const seen = p => +(readJson(seenFile(p), {}).seq || 0);
export const unseen = p => { const s = seen(p); return list(p).filter(e => e.seq > s); };
export function markSeen(p, seq) { writeJson(seenFile(p), { seq: Math.max(seen(p), +seq || 0) }); return { seq: seen(p) }; }
export function add(p, kind, text) {
  fs.mkdirSync(vhDir(p), { recursive: true });
  const ev = { seq: (list(p).at(-1)?.seq || 0) + 1, at: new Date().toISOString(), kind: String(kind || 'note').slice(0, 40), text: String(text || '').slice(0, 20000) };
  fs.appendFileSync(file(p), JSON.stringify(ev) + '\n');
  return ev;
}
// Is a conversation on this film? hub_wait polls every 1.5 s (listening); once it hands events over, that conversation
// is working on them for a while and will wait again (busy). A new conversation counts as busy from its launch.
const LISTEN_MS = 10e3, BUSY_MS = 15 * 60e3, polled = new Map(), handed = new Map();
// Each hub_wait sends the time it started: the conversation that started last has the film. An older one is told to stop,
// so notes never go to a chat the user has left. false = replaced.
const claims = new Map();
export function polling(id, now = Date.now(), started = 1) {
  if (started < (claims.get(id) || 0)) return false;
  claims.set(id, started); polled.set(id, now); return true;
}
export const handedOver = (id, now = Date.now()) => handed.set(id, now);
export function listener(id, now = Date.now()) {
  if (now - (polled.get(id) || 0) < LISTEN_MS) return 'listening';
  if (now - (handed.get(id) || 0) < BUSY_MS) return 'busy';
  return null;
}

// no conversation on this film: open one in a new terminal window, in the film folder, on Edit Hub's active account
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.js').replace(/\\/g, '/');
// the edit in words any agent on this computer can start from (the "Continue in another chat" button): plain commands,
// no MCP needed. A bare path works as the argument in every shell (server/cli.js).
export function handoffText(p) {
  const dir = p.path.replace(/\\/g, '/'), run = t => `node "${CLI}" ${t} "${dir}"`;
  return [`Continue editing my video "${p.title}". The film is in ${dir}. Another conversation started it; everything you need is on this computer.`,
    `1. Where it stands (stage, my open notes, what was decided): ${run('hub_resume')}`,
    `2. How to work, read it before you change anything: ${CLI.replace('server/cli.js', 'skill/edithub/SKILL.md')} and the film rules in ${CLI.replace('server/cli.js', 'docs/PROJECT-CONTRACT.md')}`,
    `3. My notes: ${run('hub_notes')} . The timeline I edit by hand: ${run('hub_timeline')} . Never undo cuts or moves I made.`,
    `4. When you want me to look: ${run('hub_live')} . It opens the film on the Edit page. Do not render unless I ask.`,
    `5. Then wait for my notes: ${run('hub_wait')} . Run it in the background if you can; it ends when I press Send. If you cannot run things in the background, stop and I will tell you when my notes are ready.`,
    `If you have the edithub MCP tools, use those instead of the commands. Keep RESUME.md in the film folder current.`].join('\n');
}
export const canOpen = () => process.platform === 'win32' && !!findClaude();
export function launchPrompt(p) {
  const dir = p.path.replace(/\\/g, '/');
  return `Continue the Edit Hub edit of the film in ${dir}. First call hub_resume with project ${dir} (without the MCP tool: node ${CLI} hub_resume ${dir}), handle the reviews it lists, keep RESUME.md current, then run hub_wait for that project in the background so the next Send comes back here.`;
}
export function launch(p, { spawnFn = spawn, claude = findClaude(), env = { ...cleanEnv(), ...accounts.envFor() } } = {}) {
  // shortcut: Windows only (a cmd window); elsewhere the review waits for the next conversation that runs hub_wait
  if (process.platform !== 'win32' || !claude) return false;
  fs.mkdirSync(vhDir(p), { recursive: true }); const bat = path.join(vhDir(p), 'open-claude.cmd');
  fs.writeFileSync(bat, `@echo off\r\ncd /d "${p.path}"\r\n"${claude}" "${launchPrompt(p).replace(/"/g, "'").replace(/%/g, '%%')}"\r\n`);
  spawnFn('cmd.exe', ['/c', `start "Edit Hub" cmd /k "${bat}"`], { env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  return true;
}

// one place for every "hand this to the agent" button
export function toAgent(p, kind, text, { start = launch } = {}) {
  const who = listener(p.id);   // the conversation that is editing this film gets it, also when the crew is switched on
  if (config().crew && !who) return { ...say({ text: kind === 'notes' ? '[Edit Hub review notes] Hand these to the crew agent that made this film (or the right style editor).\n\n' + text : text }), to: 'director' };
  const ev = add(p, kind, text);
  if (who) return { ...ev, to: 'claude', listener: who };
  if (start(p)) { handedOver(p.id); return { ...ev, to: 'claude', listener: 'new' }; }
  return { ...ev, to: 'claude', listener: null };
}

export function routes(route, readBody) {
  const need = id => { const p = project(id); if (!p) throw Object.assign(new Error('Project not found'), { code: 404 }); return p; };
  route('POST', '/api/project/:id/to-agent', async (req, url, { id }) => { const b = await readBody(req); return toAgent(need(id), b.kind, b.text); });
  // ?wait=<when that hub_wait or hub_resume started, ms>: a conversation is on this film
  route('GET', '/api/project/:id/events', (req, url, { id }) => { const p = need(id), w = +url.searchParams.get('wait'); return w && !polling(p.id, Date.now(), w) ? { replaced: true, seen: seen(p), events: [] } : { seen: seen(p), events: unseen(p) }; });
  route('GET', '/api/project/:id/handoff', (req, url, { id }) => ({ text: handoffText(need(id)), canOpen: canOpen() }));
  route('POST', '/api/project/:id/handoff/open', (req, url, { id }) => { const p = need(id); if (!launch(p)) throw Object.assign(new Error('Claude Code was not found on this computer. Copy the message instead.'), { code: 409 }); handedOver(p.id); return { ok: true }; });
  route('POST', '/api/project/:id/events/seen', async (req, url, { id }) => { const p = need(id), r = markSeen(p, (await readBody(req)).seq); handedOver(p.id); return r; });
}
