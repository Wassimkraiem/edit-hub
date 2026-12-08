// local addition: the standing posting plan. Each Director folder may hold posting.json
//   { "on": true, "tz": "Africa/Tunis", "slots": [{ "day": "tue", "time": "19:30" }], "platforms": ["youtube", "facebook", "instagram"] }
// When a film's status becomes "approved" (Edit Hub, hub_project, a Producer), Edit Hub finds the channel whose Director
// made it, takes the plan's next free slot and runs one Claude Code job in that channel's folder (its own kit, Chrome on)
// that schedules the film there with copy it writes itself. One booking at a time (one Chrome). The ledger
// (data/posting.json) keeps every booking: booking, booked, failed, no-video, no-channel, no-slot.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR, readJson, writeJson } from './util.js';
import { crews, isolation, isolationEnv, kitOf, saveKit } from './crew.js';
import { transcriptsOf } from './history.js';
import { findClaude, cleanEnv } from './terminal.js';
import * as accounts from './accounts.js';

const LEDGER = path.join(DATA_DIR, 'posting.json'), LOGS = path.join(DATA_DIR, 'posting');
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const PLATFORMS = ['youtube', 'facebook', 'instagram'];
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
let notify = () => { };
export const onPosting = fn => { notify = fn; };

// ---------- the plan
const planFile = dir => path.join(dir, 'posting.json');
export function planOf(dir) {
  const p = readJson(planFile(dir), {}) || {};
  return { on: !!p.on, tz: p.tz || 'Africa/Tunis', slots: Array.isArray(p.slots) ? p.slots : [], platforms: Array.isArray(p.platforms) && p.platforms.length ? p.platforms : PLATFORMS };
}
export function savePlan({ dir, plan } = {}) {
  if (!crews().some(c => same(c.dir, dir))) throw bad('No such Director.');
  const slots = (plan?.slots || []).map(s => ({ day: String(s.day || '').toLowerCase().slice(0, 3), time: String(s.time || '') }));
  for (const s of slots) if (!DAYS.includes(s.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw bad(`A slot needs a day (mon…sun) and a time like 19:30: ${s.day} ${s.time}`);
  const platforms = (plan?.platforms || PLATFORMS).filter(p => PLATFORMS.includes(p));
  if (!platforms.length) throw bad('Pick at least one platform.');
  const out = { on: !!plan?.on, tz: plan?.tz || 'Africa/Tunis', slots, platforms };
  if (out.on && !slots.length) throw bad('Add at least one slot before turning the plan on.');
  fs.writeFileSync(planFile(dir), JSON.stringify(out, null, 2) + '\n');
  if (out.on) { const k = kitOf(dir); if (!k.skills.includes('video-scheduler')) saveKit({ dir, skills: [...k.skills, 'video-scheduler'], mcp: k.mcp }); }
  return out;
}

// ---------- time: a wall-clock slot in the plan's time zone → an instant
function offsetMin(tz, at) {   // minutes the zone is ahead of UTC at that instant
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const v = Object.fromEntries(f.formatToParts(at).map(p => [p.type, +p.value]));
  return (Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute) - Math.floor(at / 60000) * 60000) / 60000;
}
function wallToInstant(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m, d, hh, mm);
  return guess - offsetMin(tz, guess) * 60000;
}
// the plan's first slot at least `lead` minutes from now that no booking of this channel holds; null in the next 4 weeks
export function nextSlot(plan, taken = [], now = Date.now(), lead = 30) {
  const busy = new Set(taken.map(t => new Date(t).getTime()));
  const zoneNow = new Date(now + offsetMin(plan.tz, now) * 60000);   // the zone's wall clock, read with UTC getters
  for (let i = 0; i < 28; i++) {
    const day = new Date(Date.UTC(zoneNow.getUTCFullYear(), zoneNow.getUTCMonth(), zoneNow.getUTCDate() + i));
    const hits = plan.slots.filter(s => s.day === DAYS[day.getUTCDay()]).map(s => s.time).sort();
    for (const t of hits) {
      const [hh, mm] = t.split(':').map(Number);
      const at = wallToInstant(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hh, mm, plan.tz);
      if (at >= now + lead * 60000 && !busy.has(at)) return at;
    }
  }
  return null;
}
export const slotLabel = (at, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

// ---------- which channel made a film: the Director whose conversations name its folder
const same = (a, b) => path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase();
export function channelOf(film) {
  const name = path.basename(String(film || '').replace(/[\\/]+$/, ''));
  if (!name) return null;
  const re = new RegExp('films/' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w.-])', 'i');
  for (const c of crews().filter(c => !c.head)) {
    const dir = transcriptsOf(c.dir); let names = [];
    try { names = fs.readdirSync(dir).filter(n => n.endsWith('.jsonl')); } catch { continue; }
    for (const n of names) { try { if (re.test(fs.readFileSync(path.join(dir, n), 'utf8').replace(/\\+/g, '/'))) return c; } catch { } }
  }
  return null;
}

// ---------- the ledger
const ledger = () => { const l = readJson(LEDGER, []); return Array.isArray(l) ? l : []; };
const saveLedger = l => writeJson(LEDGER, l.slice(-500));
function put(entry) { const l = ledger(), i = l.findIndex(e => e.id === entry.id); if (i >= 0) l[i] = entry; else l.push(entry); saveLedger(l); notify({ kind: 'posting', entry }); return entry; }
export function list({ dir } = {}) { return { plan: dir ? planOf(dir) : null, entries: ledger().filter(e => !dir || same(e.crew, dir)).reverse() }; }

// a film just became "approved": book it, once
export function approved(p, { video } = {}) {
  if (ledger().some(e => same(e.film, p.path) && ['booking', 'booked', 'queued'].includes(e.state))) return null;
  const c = channelOf(p.path), base = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), film: p.path, title: p.title || p.name, at: new Date().toISOString() };
  if (!c) return put({ ...base, state: 'no-channel', why: 'No Director has worked on this film, so Edit Hub cannot tell which channel posts it.' });
  const plan = planOf(c.dir);
  if (!plan.on) return null;   // this channel posts by hand
  if (!video || !fs.existsSync(video)) return put({ ...base, crew: c.dir, channel: c.name, state: 'no-video', why: 'Approved, but it has no rendered video yet. Render it, then approve it again.' });
  const taken = ledger().filter(e => same(e.crew, c.dir) && ['booking', 'booked', 'queued'].includes(e.state)).map(e => e.slot);
  const at = nextSlot(plan, taken);
  if (!at) return put({ ...base, crew: c.dir, channel: c.name, state: 'no-slot', why: 'The posting plan has no free slot in the next 4 weeks.' });
  const e = put({ ...base, crew: c.dir, channel: c.name, video, slot: new Date(at).toISOString(), slotLabel: slotLabel(at, plan.tz), platforms: plan.platforms, state: 'queued' });
  queue.push(e.id); pump();
  return e;
}
export function retry({ id } = {}) {
  const e = ledger().find(x => x.id === id); if (!e) throw bad('No such booking.', 404);
  if (!['failed', 'no-video', 'no-slot'].includes(e.state)) throw bad('Only a failed booking can be tried again.');
  if (!e.video || !fs.existsSync(e.video)) throw bad('The film has no rendered video yet.');
  const plan = planOf(e.crew), taken = ledger().filter(x => x.id !== id && same(x.crew, e.crew) && ['booking', 'booked', 'queued'].includes(x.state)).map(x => x.slot);
  const at = nextSlot(plan, taken); if (!at) throw bad('The posting plan has no free slot in the next 4 weeks.');
  put({ ...e, slot: new Date(at).toISOString(), slotLabel: slotLabel(at, plan.tz), state: 'queued', why: null });
  queue.push(id); pump(); return { ok: true };
}

// ---------- the booking job: one Claude Code run in the channel's own folder and kit, one at a time
const queue = []; let running = null;
export const BOOKING = e => `[Edit Hub posting plan] The film "${e.title}" (folder ${e.film}) was approved and goes into your channel's standing posting plan.
Schedule its video ${e.video} with the video-scheduler skill on ${e.platforms.join(', ')} for ${e.slotLabel} (${e.slot} UTC), the plan's next free slot. This is a standing plan: write the title, captions and, when the film asks viewers to comment a keyword, the comment-to-DM rule yourself, in the channel's style (channel.md, brand.md, the film's script or transcript); do not wait for approval of the copy. Never post now: schedule only.
End with exactly one line: \`BOOKED | <YouTube link or -> | <the title you used>\` or \`FAILED | <what stopped you>\`.`;
function pump() {
  if (running || !queue.length) return;
  const id = queue.shift(), e = ledger().find(x => x.id === id);
  if (!e || e.state !== 'queued') return pump();
  const exe = findClaude(); if (!exe) { put({ ...e, state: 'failed', why: 'Claude Code was not found on this computer.' }); return pump(); }
  fs.mkdirSync(LOGS, { recursive: true });
  const log = path.join(LOGS, id + '.log'), out = fs.createWriteStream(log);
  running = put({ ...e, state: 'booking', log });
  const proc = spawn(exe, ['-p', BOOKING(e), '--output-format', 'json', '--permission-mode', 'auto', '--chrome', ...isolation(e.crew)], { cwd: e.crew, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...cleanEnv(), ...accounts.envFor(accounts.active()), ...isolationEnv } });
  let text = '';
  proc.stdout.on('data', d => { text += d; out.write(d); });
  proc.stderr.on('data', d => out.write(d));
  proc.on('close', code => {
    out.end();
    let result = ''; try { result = JSON.parse(text).result || ''; } catch { result = text; }
    const last = String(result).trim().split('\n').reverse().find(l => /^(BOOKED|FAILED)\b/.test(l.trim())) || '';
    const [word, a, b] = last.split('|').map(s => s.trim());
    put(word === 'BOOKED' ? { ...running, state: 'booked', link: a && a !== '-' ? a : null, postTitle: b || null, report: result.slice(-2000) }
      : { ...running, state: 'failed', why: a || (code ? 'The booking job stopped (exit ' + code + '). See its log.' : 'The booking job did not say it booked the film. See its log.'), report: result.slice(-2000) });
    running = null; pump();
  });
}

export function routes(route, readBody) {
  route('GET', '/api/posting', (req, url) => list({ dir: url.searchParams.get('dir') || undefined }));
  route('PUT', '/api/posting/plan', async req => savePlan(await readBody(req)));
  route('POST', '/api/posting/retry', async req => retry(await readBody(req)));
}
