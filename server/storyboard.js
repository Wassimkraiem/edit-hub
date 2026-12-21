// local addition: the storyboard stage (from the claude-edit harness): <film>/storyboard.json, beats on his words, each
// with stills and an optional motion page; the user marks beats Good / Change with a note, sends the notes or approves.
// Both wake the Claude conversation (events.js). Format: the claude-edit skill, "2. Storyboard".
import fs from 'node:fs';
import path from 'node:path';
import { project } from './scan.js';
import { toAgent } from './events.js';
import { isInside } from './util.js';

const file = p => path.join(p.path, 'storyboard.json');
const read = p => { try { return JSON.parse(fs.readFileSync(file(p), 'utf8')); } catch { return null; } };
const inFilm = (p, rel) => { if (typeof rel !== 'string' || !rel) return null; const f = path.resolve(p.path, rel); return isInside(f, p.path) && fs.existsSync(f) ? f : null; };
// word timings as [start, end, word]: {words: [{w|t|word, start|s, end|e}]} or a plain list
function wordsOf(p, rel) {
  const f = inFilm(p, rel); if (!f) return [];
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return []; }
  return (Array.isArray(j) ? j : j?.words || []).map(x => Array.isArray(x) ? x : [x.s ?? x.start, x.e ?? x.end, String(x.t ?? x.w ?? x.word ?? '').trim()]).filter(x => Number.isFinite(+x[0]) && Number.isFinite(+x[1]));
}
export function get(p) {
  const j = read(p); if (!j) return { none: true };
  const audioAbs = inFilm(p, j.audio);
  return { ...j, title: j.title || p.title, words: wordsOf(p, j.words), audio: audioAbs ? j.audio : null, audioAbs };
}
export function save(p, b = {}) {
  const j = read(p); if (!j || !Array.isArray(j.beats)) throw Object.assign(new Error('This film has no storyboard yet.'), { code: 404 });
  for (const beat of j.beats) { const r = b.beats?.[beat.n]; if (!r) continue; beat.review = r.review === 'ok' || r.review === 'change' ? r.review : null; beat.note = String(r.note || '').slice(0, 2000); }
  if (b.approve && j.beats.some(x => x.review === 'change')) throw Object.assign(new Error('Some beats are marked "Change": send the notes first.'), { code: 400 });
  j.status = b.approve ? 'approved' : b.send ? 'changes' : 'review'; j.savedAt = new Date().toISOString();
  fs.writeFileSync(file(p), JSON.stringify(j, null, 1));
  const changed = j.beats.filter(x => x.review === 'change' || x.note);
  if (b.approve) toAgent(p, 'storyboard', `Storyboard approved on "${p.title}" (${p.path}). Build the film from the approved beats (storyboard.json), only those.`);
  else if (b.send) toAgent(p, 'storyboard', `Storyboard notes on "${p.title}" (${p.path}): change only beats ${changed.map(x => x.n).join(', ')} (storyboard.json, review "change" and note), clear their review and note, set status back to "review".\n` + changed.map(x => `- beat ${x.n}: ${x.note || '(marked Change)'}`).join('\n'));
  return { ok: true, status: j.status, changes: changed.length };
}
export function routes(route, readBody) {
  const need = id => { const p = project(id); if (!p) throw Object.assign(new Error('Project not found'), { code: 404 }); return p; };
  route('GET', '/api/project/:id/storyboard', (req, url, { id }) => get(need(id)));
  route('POST', '/api/project/:id/storyboard', async (req, url, { id }) => save(need(id), await readBody(req)));
}
