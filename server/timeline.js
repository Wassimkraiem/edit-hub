// The film's timeline (timeline.json + its page copy timeline.js; contract: docs/PROJECT-CONTRACT.md §5.5), edited by
// hand on the Editor page. Every save is checked, the previous file goes to .videohub/timeline-history/ (last 50), and
// the film's own sound build (project.json "sound.build", e.g. ["python", "make_audio.py"]) runs again so the voice,
// captions and mix follow the clips. The recordings are never touched.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HUB_DIR, readJson, writeJson, run } from './util.js';
import { readMeta } from './legacy.js';
import { sourcePath, wordsOf, saveWord } from './roughcut.js';
import { applySound, needsSound } from './sound.js';
import { python } from './config.js';

export const FILE = 'timeline.json', PAGE_FILE = 'timeline.js', KEEP = 50;
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
const sec = (x, what) => { const n = +x; if (!Number.isFinite(n) || n < 0) throw bad(`${what} must be a number of seconds ≥ 0`); return +n.toFixed(3); };

// a checked copy: tracks V1.. / A1.. hold clips, T1.. are kept as they are; every other top-level key is kept
export function clean(tl, dir) {
  if (!tl || typeof tl !== 'object' || !tl.tracks || typeof tl.tracks !== 'object') throw bad('timeline: missing tracks');
  const sources = tl.sources && typeof tl.sources === 'object' ? tl.sources : {};
  for (const [k, s] of Object.entries(sources)) { if (typeof s?.file !== 'string' || !s.file) throw bad(`source "${k}" has no file`); if (dir) sourcePath(dir, s.file); }
  const ids = new Set(), links = [], tracks = {};
  let n = 0;
  for (const [k, list] of Object.entries(tl.tracks)) {
    if (/^T\d+$/.test(k)) { tracks[k] = list; continue; }
    if (!/^[VA]\d+$/.test(k)) throw bad(`unknown track "${k}" (V1.., A1.., T1..)`);
    if (!Array.isArray(list)) throw bad(`${k} must be a list of clips`);
    tracks[k] = list.map((c, i) => {
      const w = `${k}[${i}]`; if (++n > 20000) throw bad('too many clips');
      if (!c || typeof c.id !== 'string' || !c.id) throw bad(`${w}: missing id`);
      if (ids.has(c.id)) throw bad(`${w}: id "${c.id}" is used twice`); ids.add(c.id);
      const o = { ...c, at: sec(c.at, `${w}.at`) };
      if (c.src != null) {
        const s = sources[c.src]; if (!s) throw bad(`${w}: unknown source "${c.src}"`);
        o.in = sec(c.in, `${w}.in`); o.out = sec(c.out, `${w}.out`);
        if (!(o.out > o.in)) throw bad(`${w}: out must be after in`);
        // speed (V tracks): the clip still lasts out − in on the timeline and shows speed × as much of the recording
        if (c.speed != null) { o.speed = +Math.max(0.1, Math.min(10, +c.speed || 1)).toFixed(3); if (o.speed === 1) delete o.speed; else if (k[0] === 'A') throw bad(`${w}: speed works on the picture only`); }
        if (s.dur && o.in + (o.out - o.in) * (o.speed || 1) > +s.dur + 0.05) throw bad(`${w}: out ${o.out} is past the end of "${c.src}" (${s.dur} s)`);
      } else if (typeof c.anim === 'string' && c.anim) {
        if (k[0] === 'A') throw bad(`${w}: an animation cannot go on an audio track`);
        o.len = sec(c.len, `${w}.len`); o.in = sec(c.in || 0, `${w}.in`); if (!(o.len > 0)) throw bad(`${w}: len must be > 0`);
      } else if (typeof c.text === 'string' && c.text.trim()) {   // words the user put on the picture (drawn by vhtimeline.js)
        if (k[0] === 'A') throw bad(`${w}: text cannot go on an audio track`);
        o.text = c.text.slice(0, 500); o.len = sec(c.len, `${w}.len`); if (!(o.len > 0)) throw bad(`${w}: len must be > 0`);
        for (const [key, lo, hi, d] of [['x', 0, 1, 0.5], ['y', 0, 1, 0.3], ['size', 0.01, 0.4, 0.045]]) o[key] = +Math.max(lo, Math.min(hi, Number.isFinite(+c[key]) && c[key] != null ? +c[key] : d)).toFixed(4);
        o.color = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#ffffff'; o.box = !!c.box; if (!['pop', 'slide', 'none'].includes(c.move)) delete o.move;
      } else throw bad(`${w}: needs "src" (a recording), "anim" (an animation) or "text"`);
      if (c.gain != null) { o.gain = +Math.max(0, Math.min(4, Number.isFinite(+c.gain) ? +c.gain : 1)).toFixed(3); if (o.gain === 1) delete o.gain; }
      if (c.mute) o.mute = true; else delete o.mute;
      if (c.fx != null) { const f = cleanFx(c.fx); if (f && k[0] === 'V') o.fx = f; else delete o.fx; }
      if (c.link != null) { if (typeof c.link !== 'string') throw bad(`${w}: link must be a clip id`); links.push([w, c.link]); }
      if (c.tr != null && typeof c.tr !== 'string') throw bad(`${w}: tr must be a transition name`);
      return o;
    });
  }
  for (const [w, l] of links) if (!ids.has(l)) throw bad(`${w}: linked to "${l}", which is not on the timeline`);
  const out = { ...tl, tracks };
  if (tl.dur != null) out.dur = sec(tl.dur, 'dur');
  return out;
}

// the user's size, place, turn, opacity and fades of a clip; values that change nothing are dropped
const FX = { z: [0.05, 10, 1], z2: [0.05, 10, null], x: [-2, 2, 0], y: [-2, 2, 0], rot: [-360, 360, 0], op: [0, 1, 1], fin: [0, 10, 0], fout: [0, 10, 0] };
function cleanFx(f) {
  const o = {};
  for (const [k, [lo, hi, same]] of Object.entries(FX)) { const n = f[k] == null ? NaN : +f[k]; if (Number.isFinite(n) && n !== same) o[k] = +Math.max(lo, Math.min(hi, n)).toFixed(4); }
  if (o.z2 === (o.z ?? 1)) delete o.z2; if (f.flip) o.flip = true;
  return Object.keys(o).length ? o : null;
}

export const pageCopy = tl => '// GENERATED from timeline.json (edit that one)\nwindow.VH_TIMELINE = ' + JSON.stringify(tl, null, 1) + ';\n';

// the timeline as it is on disk, in 8 characters: a save made from an older one is refused, so neither the user nor the
// agent overwrites what the other just changed
const revOf = p => sha(JSON.stringify(readJson(path.join(p.path, FILE))));
export function read(p) {
  const tl = readJson(path.join(p.path, FILE));
  if (!tl) return null;
  const sources = {};
  for (const [k, s] of Object.entries(tl.sources || {})) {
    const f = sourcePath(p.path, String(s.file || ''));
    sources[k] = { name: s.name || k, dur: +s.dur || 0, path: f, exists: fs.existsSync(f), words: wordsOf(p.path, s.words) };
  }
  const cf = captionFile(p, tl);
  return { timeline: tl, rev: revOf(p), sources, captions: cf ? readJson(cf) : null, build: builds.get(p.path) || null, canBuild: !!buildCmd(p) };
}

// captions: "captions.words" names a file in the film: phrases of [word, second in the recording, accent?]
function captionFile(p, tl) { const w = tl?.captions?.words; return typeof w === 'string' && /\.json$/.test(w) ? sourcePath(p.path, w) : null; }
export function cleanCaptions(caps) {
  if (!Array.isArray(caps) || caps.length > 5000) throw bad('captions must be a list of phrases');
  return caps.map((ph, i) => {
    if (!Array.isArray(ph) || !ph.length) throw bad(`phrase ${i + 1} is empty`);
    return ph.map((w, j) => {
      const word = String(Array.isArray(w) ? w[0] : '').trim(), t = Array.isArray(w) ? +w[1] : NaN;
      if (!word || word.length > 200) throw bad(`phrase ${i + 1}, word ${j + 1}: empty or too long`);
      if (!Number.isFinite(t) || t < 0) throw bad(`phrase ${i + 1}, word ${j + 1}: bad time`);
      return w[2] ? [word, t, 1] : [word, t];
    });
  });
}
// the user's spelling fixes: written to the captions file, then the sound build remakes the film's captions from it
export function saveCaptions(p, body) {
  const tl = readJson(path.join(p.path, FILE)), f = captionFile(p, tl);
  if (!f) throw bad('This film has no captions file in its timeline (captions.words).', 404);
  const caps = cleanCaptions(body?.captions);
  if (fs.existsSync(f)) { const hist = path.join(p.path, '.videohub', 'timeline-history'); fs.mkdirSync(hist, { recursive: true }); fs.copyFileSync(f, path.join(hist, 'captions-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json')); }
  fs.writeFileSync(f, JSON.stringify(caps));
  return { ok: true, build: startBuild(p) };
}

// text, speed and fx are drawn by the film's copy of vhtimeline.js: an older copy as Edit Hub shipped it is replaced (the old
// one goes to history); a copy somebody changed is left alone and the save says so
const HELPER = 'vhtimeline.js', OLD_HELPERS = new Set(['c8a7fb25']), HELPER_VERSION = 2;
const sha = s => crypto.createHash('sha1').update(s.replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);
function needHelper(p, tl, hist) {
  if (!Object.values(tl.tracks).some(l => Array.isArray(l) && l.some(c => c.text != null || c.fx || c.speed))) return;
  const f = path.join(p.path, HELPER); let cur; try { cur = fs.readFileSync(f, 'utf8'); } catch { throw bad('This film does not load vhtimeline.js, so it cannot show added text, zoom or speed.'); }
  if (+(/VERSION = (\d+)/.exec(cur)?.[1] || 1) >= HELPER_VERSION) return;
  if (!OLD_HELPERS.has(sha(cur))) throw bad('This film has its own version of vhtimeline.js, which cannot show added text, zoom or speed. Ask the agent to add it.');
  fs.writeFileSync(path.join(hist, HELPER + '.old'), cur);
  fs.writeFileSync(f, fs.readFileSync(path.join(HUB_DIR, 'engine-hooks', HELPER)));   // not a copy: that keeps the old date, and the open preview would not reload
}

// the previous file goes to history first; then both copies are written
export function save(p, body) {
  const f = path.join(p.path, FILE);
  if (!fs.existsSync(f)) throw bad('This film has no timeline.json yet.', 404);
  if (body?.rev && body.rev !== revOf(p)) return { stale: true };
  const tl = clean(body?.timeline, p.path);
  const hist = path.join(p.path, '.videohub', 'timeline-history');
  fs.mkdirSync(hist, { recursive: true });
  needHelper(p, tl, hist);
  fs.copyFileSync(f, path.join(hist, new Date().toISOString().replace(/[:.]/g, '-') + '.json'));
  const old = fs.readdirSync(hist).filter(x => x.endsWith('.json')).sort();
  for (const x of old.slice(0, Math.max(0, old.length - KEEP))) fs.rmSync(path.join(hist, x));
  writeJson(f, tl);
  // renders and the live preview take the length from project.json render.env.DUR: keep it equal to the timeline's
  const mf = path.join(p.path, '.videohub', 'project.json'), meta = readJson(mf);
  if (tl.dur != null && meta?.render?.env?.DUR != null && +meta.render.env.DUR !== tl.dur) { meta.render.env.DUR = String(tl.dur); writeJson(mf, meta); }
  fs.writeFileSync(path.join(p.path, PAGE_FILE), pageCopy(tl));
  return { ok: true, rev: revOf(p), build: body?.build === false ? builds.get(p.path) || null : startBuild(p) };
}

// the sound build: only a known interpreter running a script inside the film folder (no shell, no other programs)
const RUNNERS = new Set(['python', 'python3', 'py', 'node']);
export function buildCmd(p) {
  const b = readMeta(path.join(p.path, '.videohub', 'project.json'), {})?.sound?.build;
  if (!Array.isArray(b) || b.length < 2 || !b.every(x => typeof x === 'string')) return null;
  const [cmd, script, ...rest] = b;
  if (!RUNNERS.has(cmd) || !/\.(py|js|mjs)$/.test(script) || path.isAbsolute(script) || script.split(/[\\/]/).includes('..')) return null;
  if (!fs.existsSync(path.join(p.path, script))) return null;
  return [cmd, [script, ...rest]];
}
const builds = new Map();   // film folder → { state: running|done|failed, at, error, again }
// After the film's own build (or without one), Edit Hub puts the user's volumes, added sounds and noise reduction back
// on the new mix: the film's script writes it without them.
export function startBuild(p, runner = run, platform = process.platform) {
  const cmd = buildCmd(p), sound = needsSound(p); if (!cmd && !sound) return null;
  if (cmd && cmd[0] !== 'node' && platform !== 'win32') cmd[0] = python();   // macOS and Linux often have no `python`
  const cur = builds.get(p.path);
  if (cur?.state === 'running') { cur.again = true; return cur; }   // one at a time; the newest timeline is built after it
  const b = { state: 'running', at: Date.now(), error: null, again: false };
  builds.set(p.path, b);
  b.done = (cmd ? runner(cmd[0], cmd[1], { cwd: p.path, timeout: 5 * 60000 }) : Promise.resolve({ code: 0 })).then(async r => {
    if (r.code === 0 && needsSound(p)) try { await applySound(p); } catch (e) { r = { code: 1, stderr: e.message }; }
    b.state = r.code === 0 ? 'done' : 'failed'; b.error = r.code === 0 ? null : (r.stderr || r.stdout).trim().split('\n').slice(-6).join('\n'); b.at = Date.now();
    if (b.again) return startBuild(p, runner, platform).done;
  });
  return b;
}

// resolves when no sound build of this film is running
export const settled = p => builds.get(p.path)?.state === 'running' ? builds.get(p.path).done : Promise.resolve();

export function routes(route, readBody, project) {
  const proj = id => { const p = project(id); if (!p) throw bad('Project not found', 404); return p; };
  const view = b => b && { state: b.state, at: b.at, error: b.error };
  route('GET', '/api/project/:id/timeline', (req, url, { id }) => { const r = read(proj(id)); return r ? { ...r, build: view(r.build) } : { none: true }; });
  // a wrong word in a recording's transcript, fixed by hand (timeline or rough cut)
  route('POST', '/api/project/:id/words', async (req, url, { id }) => {
    const p = proj(id), b = await readBody(req), f = [FILE, 'roughcut.json'].map(n => path.join(p.path, n)).find(x => readJson(x)?.sources?.[b.src]);
    if (!f) throw bad(`unknown source "${b.src}"`, 404);
    return saveWord(p.path, f, b);
  });
  route('POST', '/api/project/:id/timeline/captions', async (req, url, { id }) => { const r = saveCaptions(proj(id), await readBody(req)); return { ...r, build: view(r.build) }; });
  route('POST', '/api/project/:id/timeline', async (req, url, { id }) => { const r = save(proj(id), await readBody(req)); return { ...r, build: view(r.build) }; });
}
