// Per-shot sound levels set in the scene editor (tweaks.json "sound") put into the film's mix, the file the live
// preview plays and renders mux:
//   studio  3D studio scene: the engine builds its mix itself (node make.mjs <scene> --audio reads tweaks.json)
//   stems   a mix with music.wav + sfx.wav beside it (spotlight-shorts score): rebuilt from the untouched mix + stems
//   voice   a mix with only vo.wav beside it: the voice is found in the mix (fitVoice), the rest is music + effects
//   all     any other WAV mix: one overall level per shot
// Also built in here: the volume / mute of each voice clip (timeline.json A tracks, clipLevels) and the voice noise
// reduction (tweaks.json "noise": 1 light, 2 strong).
// The untouched mix is kept as <mix>.vhorig.wav. When the film's own score writes a new mix (newer than VideoHub's
// last write), that new one becomes the untouched mix. No sound entries left = the untouched mix is put back.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readWav, writeWav, remix, stemScale, replaceFile, clipsOf, mixClips, mixKey } from './vhsound.mjs';
import { TOOLS, isInside, run } from './util.js';
import { audioOf, quietFile } from './live.js';
import { readJson, writeJson } from './util.js';
import { readTweaksStrict } from './tweaks.js';

const vh = (p) => path.join(p.path, '.videohub');
export function soundInfo(p) {
  if (p.studio) {
    // stale: the engine's last mix was built with other levels / clips than tweaks.json has now (its .vh key, make.mjs)
    const target = path.join(p.outDir, 'audio.wav');
    let stale = false;
    try { const tw = readTweaksStrict(path.join(p.path, 'tweaks.json')); stale = fs.existsSync(target) && (fs.existsSync(target + '.vh') ? fs.readFileSync(target + '.vh', 'utf8') : '[]') !== mixKey(tw.sound || [], clipsOf(tw)); } catch { }
    return { mode: 'studio', channels: ['music', 'sfx', 'vo', 'all'], target, stale };
  }
  const target = audioOf(p, readJson(path.join(vh(p), 'project.json'), {}));
  if (!target || !/\.wav$/i.test(target)) return { mode: 'none', channels: [], reason: target ? 'the film audio is not a WAV file' : 'the film has no audio file' };
  // stems next to the mix: spotlight music/sfx.wav, paper-hands st_bed/st_sfx.wav
  const dir = path.dirname(target), pick = (...n) => n.map((x) => path.join(dir, x)).find((f) => fs.existsSync(f)) || path.join(dir, n[0]);
  const music = pick('music.wav', 'st_bed.wav'), sfx = pick('sfx.wav', 'st_sfx.wav');
  const stems = fs.existsSync(music) && fs.existsSync(sfx), vo = path.join(dir, 'vo.wav');
  if (!stems && fs.existsSync(vo)) return { mode: 'voice', channels: ['vo', 'music', 'all'], target, vo };
  return { mode: stems ? 'stems' : 'all', channels: stems ? ['music', 'sfx', 'vo', 'all'] : ['all'], target, music, sfx };
}

// volume / mute of the voice clips as level ranges over film time ("duck:" ranges multiply with the other levels)
export function clipLevels(tl) {
  return Object.entries(tl?.tracks || {}).filter(([k, l]) => /^A\d+$/.test(k) && Array.isArray(l)).flatMap(([, l]) => l)
    .filter((c) => c.mute || (c.gain != null && Math.abs(c.gain - 1) > 1e-3))
    .map((c) => ({ shot: 'duck:clip ' + c.id, t0: c.at, t1: c.at + c.out - c.in, vo: c.mute ? 0 : c.gain, fade: 0.015 }));
}
const levelsOf = (p, tw) => [...(tw.sound || []), ...clipLevels(readJson(path.join(p.path, 'timeline.json')))].filter((e) => e && +e.t1 > +e.t0);
// does this film have levels, added sounds or noise reduction (or had some, so the untouched mix must come back)?
export function needsSound(p) {
  if (p.studio || soundInfo(p).mode === 'none') return false;
  let tw; try { tw = readTweaksStrict(path.join(p.path, 'tweaks.json')); } catch { return false; }
  return !!(levelsOf(p, tw).length || clipsOf(tw).length || tw.noise || fs.existsSync(path.join(vh(p), 'sound.json')));
}

// where signal b sits in a: { lag (samples, b later when > 0), k (gain), corr } from b's loudest second and a half
export function fitVoice(a, b, sr, max = 0.05) {
  const L = Math.round(max * sr), W = Math.min(Math.round(1.5 * sr), b.length), n = Math.min(a.length, b.length);
  let at = 0, best = -1;
  for (let o = 0; o + W <= n; o += W >> 1) { let e = 0; for (let i = o; i < o + W; i += 16) e += b[i] * b[i]; if (e > best) { best = e; at = o; } }
  let lag = 0, top = -Infinity;
  for (let l = -L; l <= L; l++) { let s = 0; for (let i = at; i < at + W; i += 3) s += (a[i + l] || 0) * b[i]; if (s > top) { top = s; lag = l; } }
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i += 3) { const x = a[i + lag] || 0; ab += x * b[i]; aa += x * x; bb += b[i] * b[i]; }
  return { lag, k: bb ? ab / bb : 0, corr: aa && bb ? ab / Math.sqrt(aa * bb) : 0 };
}
// the mix without its voice, as the "music" of a two-part mix; null when vo.wav is not the voice of this mix
function voiceSplit(P, voFile) {
  const V = readWav(voFile); if (V.sr !== P.sr) return null;
  const fit = fitVoice(P.ch[0], V.ch[0], P.sr); if (fit.corr < 0.5) return null;
  const rest = P.ch.map((p, c) => { const v = V.ch[Math.min(c, V.ch.length - 1)]; return p.map((x, i) => x - fit.k * (v[i - fit.lag] || 0)); });
  return { music: { sr: P.sr, ch: rest }, sfx: { sr: P.sr, ch: rest.map((c) => new Float32Array(c.length)) }, scale: 1 };
}
// ffmpeg's noise reduction on raw channels; the filter answers late, so its output is moved back to where it was
const NOISE = { 1: 'afftdn=nr=10:nf=-45:tn=1', 2: 'afftdn=nr=24:nf=-38:tn=1' };
export async function denoise(ch, sr, level) {
  const nc = ch.length, n = ch[0].length, pad = Math.round(0.1 * sr), raw = new Float32Array((n + pad) * nc);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) raw[i * nc + c] = ch[c][i];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-noise-')), a = path.join(dir, 'a.f32'), b = path.join(dir, 'b.f32'), fmt = ['-f', 'f32le', '-ar', String(sr), '-ac', String(nc)];
  try {
    fs.writeFileSync(a, Buffer.from(raw.buffer));
    const r = await run(TOOLS.ffmpeg, ['-v', 'error', '-y', ...fmt, '-i', a, '-af', NOISE[level], ...fmt, b], { timeout: 10 * 60000 });
    if (r.code !== 0) throw new Error('noise reduction failed: ' + String(r.stderr).slice(0, 200));
    const buf = fs.readFileSync(b), out = new Float32Array(buf.buffer, buf.byteOffset, buf.length >> 2);
    const res = ch.map((_, c) => { const o = new Float32Array(n + pad); for (let i = 0; i < o.length; i++) o[i] = out[i * nc + c] || 0; return o; });
    const { lag } = fitVoice(res[0], ch[0], sr, 0.09);
    return res.map((o) => o.slice(Math.max(0, lag), Math.max(0, lag) + n));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// the line that says what went wrong (a Node crash ends with its version line, which said nothing)
export function errLine(err, code) {
  const L = String(err || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^at /.test(l) && !/^Node\.js v/.test(l));
  return L.find((l) => /(Error|error|hata)\b/.test(l)) || L.pop() || 'code ' + code;
}
// one build per film at a time; a call while one runs gets the next build (made once, after the running one), so a
// change saved during a build is always built once more and every caller waits for the build that has its change
const busy = new Map(), again = new Map();
export function applySound(p) {
  const cur = busy.get(p.id);
  if (cur) {
    let nx = again.get(p.id);
    if (!nx) { nx = cur.catch(() => { }).then(() => { again.delete(p.id); return startSound(p); }); again.set(p.id, nx); }
    return nx;
  }
  return startSound(p);
}
function startSound(p) {
  const job = (async () => {
    // the stems / all build is synchronous: start it on the next turn, so calls arriving together join this one
    await new Promise((r) => setImmediate(r));
    const info = soundInfo(p), t0 = Date.now();
    if (info.mode === 'none') throw Object.assign(new Error(info.reason), { code: 400 });
    if (info.mode === 'studio') {
      // the engine's own audio build reads the levels (engine/audio/vhsound.mjs); one at a time, hidden
      await new Promise((ok, no) => {
        const c = spawn(process.execPath, ['make.mjs', path.basename(p.path), '--audio'], { cwd: p.studio, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        let err = ''; c.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
        c.on('error', no); c.on('exit', (code) => code === 0 ? ok() : no(new Error('could not build audio: ' + errLine(err, code))));
      });
      return { ok: true, mode: 'studio', ms: Date.now() - t0, note: 'the engine rebuilt the audio' };
    }
    const orig = info.target.replace(/\.wav$/i, '.vhorig.wav'), recF = path.join(vh(p), 'sound.json'), rec = readJson(recF, {});
    quietFile(info.target, 30000);   // the preview must not reload for our own write
    const st = fs.statSync(info.target);
    if (!fs.existsSync(orig) || !rec.written || Math.abs(st.mtimeMs - rec.written) > 1500) fs.copyFileSync(info.target, orig);   // first time, or the score made a new mix
    // strict: a half-written or broken file must not read as 'no levels' (that would put the untouched mix back)
    let tw; try { tw = readTweaksStrict(path.join(p.path, 'tweaks.json')); } catch (e) { throw Object.assign(new Error('could not read tweaks.json'), { code: 409 }); }
    const entries = levelsOf(p, tw), clips = clipsOf(tw), noise = NOISE[tw.noise] ? tw.noise : 0;
    let note = 'original audio restored', warning;
    if (!entries.length && !clips.length && !noise) { const tmp = info.target + '.vhtmp'; fs.copyFileSync(orig, tmp); replaceFile(tmp, info.target); }
    else {
      const P = readWav(orig);
      let stems = info.mode === 'stems' ? { music: readWav(info.music), sfx: readWav(info.sfx) } : info.mode === 'voice' ? voiceSplit(P, info.vo) : null;
      if (stems && (stems.music.sr !== P.sr || stems.sfx.sr !== P.sr)) stems = null;
      if (!stems && info.mode !== 'all') warning = 'The voice could not be separated from the rest of this film\'s sound: only the whole sound changed.';
      const pk = stems ? stems.scale ?? stemScale(P, stems) : 1;
      if (noise) {   // on the voice alone when it can be separated, else on the whole sound
        const part = (s, c, i) => s.ch[Math.min(c, s.ch.length - 1)][i] || 0;
        const v = stems ? P.ch.map((x, c) => x.map((y, i) => y - pk * (part(stems.music, c, i) + part(stems.sfx, c, i)))) : P.ch;
        const q = await denoise(v, P.sr, noise);
        P.ch = P.ch.map((x, c) => x.map((y, i) => y - v[c][i] + q[c][i]));
      }
      let mix = { sr: P.sr, ch: P.ch.map((c) => new Float32Array(c)), bits: P.bits };
      if (entries.length) { const r = remix(P, stems, entries, stems ? pk : null); mix = r.mix; note = r.note; } else note = 'original audio';
      // added clips (vhaudio/…) on top, after the levels
      const n = clips.length ? mixClips(mix, clips, (src) => { const f = path.join(p.path, src); return isInside(f, p.path) ? f : null; }, TOOLS.ffmpeg) : 0;
      if (n) note += ` + ${n} added sounds`;
      writeWav(info.target, mix);
    }
    fs.mkdirSync(vh(p), { recursive: true });
    writeJson(recF, { written: fs.statSync(info.target).mtimeMs, orig: path.basename(orig), entries: entries.length, clips: clips.length, at: new Date().toISOString() });
    return { ok: true, mode: info.mode, ms: Date.now() - t0, note, ...(warning ? { warning } : {}) };
  })();
  busy.set(p.id, job);
  const done = () => { if (busy.get(p.id) === job) busy.delete(p.id); };
  job.then(done, done);
  return job;
}

// settled(p): resolves when the film's own sound build is over (it writes the mix this one starts from)
export function routes(route, project, settled = async () => { }) {
  const need = (id) => { const p = project(id); if (!p) throw Object.assign(new Error('Project not found'), { code: 404 }); return p; };
  route('GET', '/api/project/:id/sound-info', (req, url, { id }) => { const { target, music, sfx, vo, ...r } = soundInfo(need(id)); return r; });
  route('POST', '/api/project/:id/sound-apply', async (req, url, { id }) => { const p = need(id); await settled(p); return applySound(p); });
}
