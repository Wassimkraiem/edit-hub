// The film's timeline: draws every clip on every video track from timeline.js (window.VH_TIMELINE, the same data as
// timeline.json), so the film's code holds what things look like and the timeline holds where they sit.
// A plain script (no import, no fetch): film pages also open from disk. Copy it next to the film's index.html and load
//   <script src="timeline.js"></script> <script src="vhtimeline.js"></script> <script src="film.js"></script>
// The film registers, then draws:
//   VH.source('cam', (g, s, clip, t) => …)      a recording on V1: s = second in the recording, t = second in the clip
//   VH.anim('end-card', { len: 5.8 }, (g, t, clip) => …)   an animation: t = its own local time (clip.in + T - clip.at)
//   VH.transition('glass', (g, A, B, k) => …)    a cut's move: A/B = canvases of both sides, k = 0..1 across it
//   window.renderOut = T => VH.draw(T)          (then the film adds what goes over everything, e.g. captions)
// Text clips ({ text, x, y, size, color, box, move } on a V track, added by the user in Edit Hub) are drawn by this file over
// everything the film draws, whatever its renderOut does: assign window.renderOut after this script (as above).
// A clip may carry the user's own changes, made in Edit Hub: speed (recordings on V tracks), fx { z, z2, x, y, rot, op, flip,
// fin, fout } (size, size at its end, place, turn, opacity, fades). This file applies them round the film's callback.
// Each callback gets the context to draw on; it must draw from its arguments only (pure, any order).
(function () {
  'use strict';
  const TL = window.VH_TIMELINE;
  if (!TL || !TL.tracks) throw new Error('vhtimeline: load timeline.js before vhtimeline.js');
  const SRC = {}, ANIM = {}, KIND = {};
  const vTracks = () => Object.keys(TL.tracks).filter(k => /^V\d+$/.test(k)).sort((a, b) => a.slice(1) - b.slice(1));
  const len = c => c.len != null ? c.len : c.out - c.in;
  // the clip of one track that plays at T (when two overlap, the one that starts later wins)
  function clipAt(track, T) {
    let hit = null;
    for (const c of TL.tracks[track] || []) if (c.text == null && c.at <= T && T < c.at + len(c) && (!hit || c.at >= hit.at)) hit = c;
    return hit;
  }
  // every video clip at T, bottom track first; a "full" clip hides the tracks under it
  function stack(T) {
    let out = [];
    for (const k of vTracks()) { const c = clipAt(k, T); if (c) out = c.full ? [c] : out.concat(c); }
    return out;
  }
  let LF;
  // the user's size / place / fades: the clip is drawn on its own canvas, then put on the picture
  function drawClip(g, c, T) {
    const f = c.fx; if (!f) return drawRaw(g, c, T);
    const t = T - c.at, L = len(c), W = TL.w, H = TL.h, z0 = f.z || 1, z = z0 + ((f.z2 || z0) - z0) * Math.min(1, t / L);
    const cv = LF || (LF = mk()), q = cv.getContext('2d'); q.setTransform(1, 0, 0, 1, 0, 0); q.filter = 'none'; q.globalAlpha = 1; q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, W, H);
    drawRaw(q, c, T);
    g.save(); g.globalAlpha = (f.op == null ? 1 : f.op) * Math.min(1, f.fin ? t / f.fin : 1, f.fout ? (L - t) / f.fout : 1);
    g.translate(W * (.5 + (f.x || 0)), H * (.5 + (f.y || 0))); g.rotate((f.rot || 0) * Math.PI / 180); g.scale(f.flip ? -z : z, z);
    g.drawImage(cv, -W / 2, -H / 2); g.restore();
  }
  function drawRaw(g, c, T) {
    const t = T - c.at;
    if (c.src) { const f = SRC[c.src]; if (!f) throw new Error('vhtimeline: no VH.source for ' + c.src); f(g, c.in + t * (c.speed || 1), c, t); }
    else { const a = ANIM[c.anim]; if (!a) throw new Error('vhtimeline: no VH.anim for ' + c.anim); a.fn(g, (c.in || 0) + t, c); }
  }
  function scene(g, T) {
    const s = stack(T);
    if (!s.length) { g.fillStyle = '#000'; g.fillRect(0, 0, TL.w, TL.h); }
    for (const c of s) drawClip(g, c, T);
  }
  // a clip with "tr" starts with that move, centred on its cut
  function transitionAt(T) {
    for (const k of vTracks()) for (const c of TL.tracks[k]) {
      const tr = c.tr && KIND[c.tr]; if (!tr) continue;
      if (Math.abs(T - c.at) < tr.len / 2) return [c.at, tr];
    }
    return null;
  }
  let LA, LB;
  function layer(cv, T) {
    const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.globalAlpha = 1; g.clearRect(0, 0, TL.w, TL.h);
    scene(g, T); return cv;
  }
  const mk = () => { const c = document.createElement('canvas'); c.width = TL.w; c.height = TL.h; return c; };
  // ---- text clips: centred on x, y (parts of the frame), size = part of its height, wrapped at 92 % of the width
  function drawTexts(T) {
    const on = vTracks().flatMap(k => TL.tracks[k]).filter(c => c.text != null && c.at <= T && T < c.at + len(c)); if (!on.length) return;
    const cv = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0], g = cv && cv.getContext('2d'); if (!g) return;
    const W = cv.width, H = cv.height;
    for (const c of on) {
      const px = c.size * H, t = T - c.at, left = c.at + len(c) - T;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.globalCompositeOperation = 'source-over';
      // how it comes in and goes out: fade (default), pop, slide, or none; a quarter of a second at each end
      const u = c.move === 'none' ? 1 : Math.min(1, t / .25, left / .25), e = 1 - (1 - u) ** 3;
      g.globalAlpha = Math.max(.01, e);
      if (c.move === 'pop') { const k = .6 + .4 * e; g.translate(c.x * W, c.y * H); g.scale(k, k); g.translate(-c.x * W, -c.y * H); }
      if (c.move === 'slide') g.translate(0, (1 - e) * px * 1.5);
      g.font = `700 ${px}px "Segoe UI", system-ui, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.direction = /[\u0590-\u08ff]/.test(c.text) ? 'rtl' : 'ltr';
      const lines = [];
      for (const para of c.text.split('\n')) { let l = ''; for (const w of para.split(/\s+/)) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > W * .92) { lines.push(l); l = w; } else l = n; } lines.push(l); }
      const lh = px * 1.25, x = c.x * W, y0 = c.y * H - lh * (lines.length - 1) / 2;
      if (c.box) { const w = Math.max(...lines.map(l => g.measureText(l).width)) + px, h = lh * lines.length + px * .4; g.fillStyle = 'rgba(0,0,0,.72)'; g.beginPath(); g.roundRect(x - w / 2, c.y * H - h / 2, w, h, px * .35); g.fill(); }
      else { g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = px * .22; g.shadowOffsetY = px * .05; }
      g.fillStyle = c.color || '#fff'; lines.forEach((l, i) => g.fillText(l, x, y0 + i * lh)); g.restore();
    }
  }
  const VERSION = 2;   // Edit Hub replaces an older untouched copy in a film when the timeline needs a newer one
  let filmOut;   // the film's own renderOut; what everybody calls draws the text over it
  if (typeof document !== 'undefined') Object.defineProperty(window, 'renderOut', { configurable: true, enumerable: true, get: () => filmOut && (filmOut.vh ||= Object.assign(function (T) { const r = filmOut(T); drawTexts(T); return r; })), set: f => { filmOut = f; } });
  window.VH = {
    version: VERSION, timeline: TL, clipAt, stack, scene,
    // seconds the film lasts: timeline "dur", else the end of its last clip
    get dur() { return TL.dur != null ? TL.dur : Math.max(0, ...Object.values(TL.tracks).filter(Array.isArray).flat().map(c => c.at + len(c))); },
    clips: track => TL.tracks[track] || [],
    // what the film registered (the Editor's bin): { sources: [names], anims: { name: len }, transitions: [names] }
    names: () => ({ sources: Object.keys(SRC), anims: Object.fromEntries(Object.entries(ANIM).map(([k, a]) => [k, a.len])), transitions: Object.keys(KIND) }),
    source(name, fn) { SRC[name] = fn; },
    anim(name, opt, fn) { ANIM[name] = { len: (opt && opt.len) || null, fn }; },
    transition(kind, fn, length = .5) { KIND[kind] = { fn, len: length }; },
    // draw second T on the main context g
    draw(T, g) {
      const tr = transitionAt(T);
      if (!tr) return scene(g, T);
      const [c, { fn, len: L }] = tr;
      LA = LA || mk(); LB = LB || mk();
      // each side is the frame just before / just after the cut, held still while the move plays
      fn(g, layer(LA, Math.min(T, c - .034)), layer(LB, Math.max(T, c + .001)), Math.max(0, Math.min(1, (T - (c - L / 2)) / ((c + L / 2) - (c - L / 2)))));
    },
  };
})();
