// Pure edits on a timeline (timeline.json shape, docs/PROJECT-CONTRACT.md §5.5) for the Edit page. No DOM here.
// A recording clip lasts out − in on the timeline; with "speed" it shows speed × as much of the recording.
export const MIN = 0.1;
export const isRec = c => c.src != null;
export const speedOf = c => c.speed || 1;
export const clipLen = c => isRec(c) ? c.out - c.in : c.len;
export const end = c => c.at + clipLen(c);
const r3 = x => +x.toFixed(3);

// cut clip c at film time t: c keeps the part before, a new clip (id) the rest; returns the new clip or null
export function splitClip(c, t, id) {
  if (!(t > c.at + 0.04 && t < end(c) - 0.04)) return null;
  const d = t - c.at, L = clipLen(c), n = { ...c, id, at: t, in: (c.in || 0) + d * speedOf(c) };
  if (isRec(c)) { if (c.speed) n.out = n.in + L - d; c.out = c.in + d; } else { n.len = c.len - d; c.len = d; }
  delete n.tr;   // a cut inside a clip is a straight cut
  if (c.fx) {   // the slow zoom goes on over the cut; a fade stays at its own end
    const a = { ...c.fx }, b = { ...c.fx }, z = a.z ?? 1;
    if (a.z2 != null) a.z2 = b.z = z + (a.z2 - z) * d / L;
    delete a.fout; delete b.fin; c.fx = a; n.fx = b;
  }
  return n;
}
// move one edge of c by d seconds, as far as the recording (srcDur) or the animation (animLen) goes; o = c as it was
export function trimClip(c, o, edge, d, { srcDur = Infinity, animLen = Infinity } = {}) {
  const L = clipLen(o), k = speedOf(o), a = o.in || 0;
  if (edge === 'l') {
    d = Math.min(Math.max(d, o.text != null ? -Infinity : -a / k, -o.at), L - MIN);
    c.at = o.at + d; if (o.text == null) c.in = a + d * k;
    if (isRec(c)) c.out = c.in + L - d; else c.len = L - d;
  } else {
    const max = isRec(o) ? (srcDur - a) / k : Math.max(animLen - a, L), n = Math.min(Math.max(L + d, MIN), max);
    if (isRec(c)) c.out = a + n; else c.len = n;
  }
}
// play the same piece of the recording faster or slower: the clip gets shorter or longer
export function setSpeed(c, v) { const real = clipLen(c) * speedOf(c); if (v === 1) delete c.speed; else c.speed = v; c.out = r3(c.in + real / v); }

// remove clips by id; ripple: every clip that starts at/after a removed range moves earlier by its length
// (extra: other things on the film's time, e.g. added sounds [{ t }], move with it)
export function removeClips(tl, ids, ripple, extra = []) {
  const gone = [];
  for (const k of Object.keys(tl.tracks)) if (Array.isArray(tl.tracks[k])) tl.tracks[k] = tl.tracks[k].filter(c => !(ids.has(c.id) && gone.push(c)));
  for (const k of Object.keys(tl.tracks)) if (Array.isArray(tl.tracks[k])) for (const c of tl.tracks[k]) if (c.link && ids.has(c.link)) delete c.link;
  if (!ripple) return;
  const ranges = gone.map(c => [c.at, end(c)]).sort((a, b) => a[0] - b[0]), merged = [];
  for (const r of ranges) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1] + 1e-6) l[1] = Math.max(l[1], r[1]); else merged.push([...r]); }
  for (const [a, b] of merged.reverse()) {
    for (const k of Object.keys(tl.tracks)) if (Array.isArray(tl.tracks[k]))
      for (const c of tl.tracks[k]) if (c.at >= b - 1e-6) c.at = r3(c.at - (b - a));
    for (const x of extra) if (x.t >= b - 1e-6) x.t = r3(x.t - (b - a));
  }
}
// the V track for something put on top at [at, at + len): the one above every clip it would cover, never under V2
export function freeTrack(tl, at, len) {
  let n = 1;
  for (const [k, l] of Object.entries(tl.tracks)) if (/^V\d+$/.test(k) && Array.isArray(l) && l.some(c => c.at < at + len - 1e-6 && end(c) > at + 1e-6)) n = Math.max(n, +k.slice(1));
  return 'V' + (n + 1);
}
// every time a clip starts or ends, in order (↑ ↓ jump between them)
export const cutPoints = tl => [...new Set([0, ...Object.values(tl.tracks).filter(Array.isArray).flat().flatMap(c => [r3(c.at), r3(end(c))])])].sort((a, b) => a - b);
// lanes for added sounds that overlap: [[clip, lane]…], lenOf(clip) = seconds it lasts
export function packLanes(clips, lenOf) {
  const ends = [];
  return [...clips].sort((a, b) => a.t - b.t).map(c => { let i = ends.findIndex(e => e <= c.t + 1e-6); if (i < 0) i = ends.length; ends[i] = c.t + lenOf(c); return [c, i]; });
}
// cut [a, b) out of every track and close the gap; a linked pair cut in two is linked half to half
export function removeRange(tl, a, b, newId, extra = []) {
  for (const t of [a, b]) {
    const made = {};
    for (const l of Object.values(tl.tracks)) if (Array.isArray(l)) for (const c of [...l]) { const n = splitClip(c, t, newId(c, Object.values(made))); if (n) { l.splice(l.indexOf(c) + 1, 0, n); made[c.id] = n.id; } }
    for (const l of Object.values(tl.tracks)) if (Array.isArray(l)) for (const c of l) if (Object.values(made).includes(c.id) && c.link) { if (made[c.link]) c.link = made[c.link]; else delete c.link; }
  }
  const ids = new Set(Object.values(tl.tracks).filter(Array.isArray).flat().filter(c => c.at >= a - 0.05 && end(c) <= b + 0.05).map(c => c.id));
  removeClips(tl, ids, false);
  for (const l of Object.values(tl.tracks)) if (Array.isArray(l)) for (const c of l) if (c.at >= b - 0.05) c.at = r3(Math.max(a, c.at - (b - a)));
  for (const x of extra) if (x.t >= b) x.t = r3(x.t - (b - a));
}
// after clips (ids) were moved, stretched or added: nothing plays twice on one track. On V1 and the voice tracks the clip
// that was moved wins and the one under it is cut back; on the tracks above, the moved clip goes to a free track.
export function settle(tl, ids, newId) {
  const cut = [];
  for (const k of Object.keys(tl.tracks)) {
    const l = tl.tracks[k]; if (!Array.isArray(l)) continue;
    for (const m of l.filter(c => ids.has(c.id))) {
      const hit = l.filter(c => !ids.has(c.id) && c.at < end(m) - 1e-3 && end(c) > m.at + 1e-3); if (!hit.length) continue;
      if (k[0] === 'V' && k !== 'V1') { l.splice(l.indexOf(m), 1); (tl.tracks[freeTrack(tl, m.at, clipLen(m))] ||= []).push(m); continue; }
      for (const c of hit) {
        if (end(c) > end(m) + MIN) {   // something is left after it
          const right = c.at < m.at - MIN ? { ...c, id: newId(c), fx: c.fx && { ...c.fx } } : c; if (right !== c) { delete right.link; delete right.tr; if (!right.fx) delete right.fx; l.push(right); }
          trimClip(right, { ...right }, 'l', end(m) - right.at);
        } else if (c.at >= m.at - MIN) { l.splice(l.indexOf(c), 1); cut.push(c.id); continue; }
        if (c.at < m.at - MIN) trimClip(c, { ...c }, 'r', m.at - end(c));
      }
    }
    l.sort((a, b) => a.at - b.at);
  }
  for (const l of Object.values(tl.tracks)) if (Array.isArray(l)) for (const c of l) if (cut.includes(c.link)) delete c.link;
}
