// local addition: phone access. Edit Hub also listens on this computer's Tailscale address (a private network of the
// creator's own devices and the people they share it with; never the public internet), and everything arriving there
// needs a sign-in: a person and their PIN. Requests from this computer (127.0.0.1) are the creator, as always.
// People (config remote.people): { id, name, salt, hash, owner, roles: { <Director folder>: reviewer|approver|producer } }
//   owner     - the creator on their phone: everything except the terminal, these settings and folder pickers
//   reviewer  - the films of that channel: watch, step through, leave notes
//   approver  - also answer the Director's plan questions while that channel's Director is the one working
//   producer  - also render, and set a film's status (Approved books it into the posting plan)
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { config, saveConfig } from './config.js';
import { DATA_DIR, readJson, writeJson } from './util.js';
import { crews } from './crew.js';
import { channelOf } from './posting.js';

export const ROLES = ['reviewer', 'approver', 'producer'];
const RANK = { reviewer: 1, approver: 2, producer: 3 };
const SESSIONS = path.join(DATA_DIR, 'remote-sessions.json'), DAY = 864e5, SESSION_DAYS = 30;
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const same = (a, b) => path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase();

// ---------- the Tailscale address (100.64.0.0/10) of this computer, if Tailscale is installed and signed in
export function tailscaleIp(ifaces = os.networkInterfaces()) {
  for (const list of Object.values(ifaces)) for (const a of list || []) {
    if (a.family !== 'IPv4' && a.family !== 4) continue;
    const [x, y] = a.address.split('.').map(Number);
    if (x === 100 && y >= 64 && y <= 127) return a.address;
  }
  return null;
}
export const settings = () => ({ on: !!config().remote?.on, people: Array.isArray(config().remote?.people) ? config().remote.people : [] });
const savePeople = people => saveConfig({ remote: { ...settings(), people } });

// ---------- people (managed only from this computer)
const hash = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
const pub = p => ({ id: p.id, name: p.name, owner: !!p.owner, roles: p.roles || {} });
export function status(port) {
  const ip = tailscaleIp();
  return { on: settings().on, ip, url: ip ? `http://${ip}:${port}` : null, people: settings().people.map(pub), channels: crews().filter(c => !c.head).map(c => ({ name: c.name, dir: c.dir })), roles: ROLES };
}
export function setOn({ on } = {}) { saveConfig({ remote: { ...settings(), on: !!on } }); return { on: !!on }; }
function cleanRoles(roles) {
  const out = {};
  for (const [dir, r] of Object.entries(roles || {})) if (ROLES.includes(r) && crews().some(c => same(c.dir, dir))) out[dir] = r;
  return out;
}
export function savePerson({ id, name, pin, owner, roles } = {}) {
  const people = settings().people.slice(), i = id ? people.findIndex(p => p.id === id) : -1;
  name = String(name || '').trim();
  if (!name) throw bad('Give the person a name.');
  if (people.some((p, k) => k !== i && p.name.toLowerCase() === name.toLowerCase())) throw bad('Someone already has that name.');
  if (pin != null && pin !== '' && !/^\d{6,12}$/.test(String(pin))) throw bad('The PIN is 6 to 12 digits.');
  if (i < 0 && !pin) throw bad('Give a PIN of 6 to 12 digits.');
  const p = i >= 0 ? { ...people[i] } : { id: crypto.randomBytes(6).toString('hex') };
  p.name = name; p.owner = !!owner; p.roles = cleanRoles(roles);
  if (pin) { p.salt = crypto.randomBytes(16).toString('hex'); p.hash = hash(pin, p.salt); dropSessions(p.id); }
  if (i >= 0) people[i] = p; else people.push(p);
  savePeople(people); return pub(p);
}
export function removePerson({ id } = {}) { savePeople(settings().people.filter(p => p.id !== id)); dropSessions(id); return { ok: true }; }

// ---------- sign-in: a session cookie for 30 days; 5 wrong PINs from one address lock it for 10 minutes
const fails = new Map();
const sessions = () => { const s = readJson(SESSIONS, {}); return s && typeof s === 'object' ? s : {}; };
function dropSessions(personId) { const s = sessions(); for (const [t, v] of Object.entries(s)) if (v.person === personId) delete s[t]; writeJson(SESSIONS, s); }
export function login({ name, pin } = {}, ip = '') {
  const f = fails.get(ip) || { n: 0, at: 0 }, recent = Date.now() - f.at < 10 * 60e3;
  if (recent && f.n >= 5) throw bad('Too many wrong PINs. Try again in 10 minutes.', 429);
  const p = settings().people.find(x => x.name.toLowerCase() === String(name || '').trim().toLowerCase());
  const ok = !!(p && p.hash && crypto.timingSafeEqual(Buffer.from(hash(pin || '', p.salt), 'hex'), Buffer.from(p.hash, 'hex')));
  if (!ok) { fails.set(ip, { n: (recent ? f.n : 0) + 1, at: Date.now() }); throw bad('Wrong name or PIN.', 401); }
  fails.delete(ip);
  const token = crypto.randomBytes(32).toString('hex'), s = sessions();
  for (const [t, v] of Object.entries(s)) if (v.exp < Date.now()) delete s[t];
  s[token] = { person: p.id, exp: Date.now() + SESSION_DAYS * DAY }; writeJson(SESSIONS, s);
  return { token, person: pub(p) };
}
export const cookie = token => `ehs=${token || ''}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? SESSION_DAYS * 86400 : 0}`;
export function personOf(req) {
  const t = (String(req.headers.cookie || '').match(/(?:^|;\s*)ehs=([0-9a-f]{64})/) || [])[1];
  if (!t) return null;
  const v = sessions()[t]; if (!v || v.exp < Date.now()) return null;
  const p = settings().people.find(x => x.id === v.person);
  return p ? { ...pub(p), token: t } : null;
}
export function logout(person) { if (person) { const s = sessions(); delete s[person.token]; writeJson(SESSIONS, s); } return { ok: true }; }

// ---------- what a signed-in person may reach
const chanCache = new Map();
function channelFor(film) {
  const c = chanCache.get(film); if (c && Date.now() - c.at < 10 * 60e3) return c.dir;
  const dir = channelOf(film)?.dir || null; chanCache.set(film, { dir, at: Date.now() }); return dir;
}
export const rankIn = (person, dir) => person?.owner ? 9 : RANK[Object.entries(person?.roles || {}).find(([d]) => same(d, dir))?.[1]] || 0;
export function rank(person, film) {
  if (!person) return 0; if (person.owner) return 9;
  const dir = film && channelFor(film); return dir ? rankIn(person, dir) : 0;
}
// owner on the phone: everything but these (they act on this computer itself or change who gets in)
const OWNER_DENY = [/^\/api\/term\b/, /^\/api\/remote\/(people|on)\b/, /^\/api\/pick-folder$/, /^\/api\/open$/, /^\/api\/show$/, /^\/api\/project\/[^/]+\/(open-folder|delete-folder)$/, /^\/api\/accounts\b/, /^\/api\/requirements\/setup$/];
// everyone signed in: the app's own pages and these (lists are filtered to their films by the hub)
const ANY = [/^\/api\/ping$/, /^\/api\/remote\/(me|logout|asks|asks\/answer)$/, /^\/api\/events$/, /^\/api\/projects$/, /^\/api\/find$/];
// null = allowed; otherwise why not. project(id) and projectOfFile(path) come from the hub's index.
export function decide({ person, method, pathname, url, project, projectOfFile, body }) {
  const appFile = !pathname.startsWith('/api/') && pathname !== '/media' && !pathname.startsWith('/live/') && !pathname.startsWith('/posts-live/');
  if (appFile && !person) return null;   // the app's own files (code, no data): the page that shows the sign-in
  if (!person) return 'sign-in';
  if (person.owner) return OWNER_DENY.some(r => r.test(pathname)) ? 'owner-only-on-this-pc' : null;
  if (appFile) return null;
  if (ANY.some(r => r.test(pathname))) return null;
  const pm = pathname.match(/^\/(?:api\/project|live)\/([0-9a-f]{12})(\/.*)?$/);
  if (pm) {
    const p = project(pm[1]); if (!p) return 'not-your-channel';
    const r = rank(person, p.path), rest = pm[2] || '';
    if (method === 'GET') return r >= 1 ? null : 'not-your-channel';
    if (/^\/(notes|note\/\d+)$/.test(rest)) return r >= 1 ? null : 'not-your-channel';
    if (rest === '/meta') return r >= 3 && Object.keys(body || {}).every(k => k === 'status') ? null : 'producer-only';
    return 'owner-only';
  }
  if (method === 'GET' && (pathname === '/media' || pathname.startsWith('/api/media/'))) {
    const f = url.searchParams.get('p'), p = f && projectOfFile(f);
    return p && rank(person, p.path) >= 1 ? null : 'not-your-channel';
  }
  if (pathname === '/api/jobs' && method === 'GET') return null;   // filtered to their films
  if (pathname === '/api/jobs' && method === 'POST') { const p = project(body?.project); return p && rank(person, p.path) >= 3 ? null : 'producer-only'; }
  return 'owner-only';
}
// a request on the Tailscale address must name that address (or a Tailscale name) as its host, and come from a page of it
export function foreignRemote(req, ip) {
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (host !== ip && !host.endsWith('.ts.net')) return 'host';
  const sfs = req.headers['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') return 'site';
  const origin = req.headers.origin;
  if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { let o = null; try { o = new URL(origin); } catch { } if (!o || o.host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) return 'origin'; }
  return null;
}
