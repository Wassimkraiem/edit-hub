import test from 'node:test';
import assert from 'node:assert/strict';
import { end, splitClip, removeClips, trimClip, setSpeed, clipLen, freeTrack, cutPoints, packLanes, removeRange, settle } from './timeline-edit.js';

test('a cut splits a recording at film time, keeping its source times; the second half loses the transition', () => {
  const c = { id: 'c1', src: 'cam', in: 10, out: 20, at: 5, tr: 'glass' }, n = splitClip(c, 8, 'c2');
  assert.deepEqual(c, { id: 'c1', src: 'cam', in: 10, out: 13, at: 5, tr: 'glass' });
  assert.deepEqual(n, { id: 'c2', src: 'cam', in: 13, out: 20, at: 8 });
  assert.equal(splitClip(c, 5.01, 'x'), null);   // too close to an edge
});

test('a cut splits an animation into two that play on from where the first stopped', () => {
  const k = { id: 'k1', anim: 'card', at: 2, len: 4, in: 1 }, n = splitClip(k, 3, 'k2');
  assert.deepEqual([k.len, n.at, n.len, n.in], [1, 3, 3, 2]);
  assert.equal(clipLen(n), 3);
});

test('ripple delete closes the gap on every track; lift leaves it; links to removed clips go', () => {
  const tl = () => ({ tracks: { V1: [{ id: 'c1', src: 'cam', in: 0, out: 2, at: 0 }, { id: 'c2', src: 'cam', in: 2, out: 4, at: 2, link: 'a2' }, { id: 'c3', src: 'cam', in: 4, out: 6, at: 4 }],
    V2: [{ id: 'k1', anim: 'card', at: 1, len: 2 }, { id: 'k2', anim: 'end', at: 5, len: 1 }], A1: [{ id: 'a2', src: 'cam', in: 2, out: 4, at: 2, link: 'c2' }, { id: 'a3', src: 'cam', in: 4, out: 6, at: 4 }], T1: 'auto' } });
  const r = tl(); removeClips(r, new Set(['c2', 'a2']), true);   // the page removes a linked pair together
  assert.deepEqual(r.tracks.V1.map(c => [c.id, c.at]), [['c1', 0], ['c3', 2]]);
  assert.deepEqual(r.tracks.V2.map(c => [c.id, c.at]), [['k1', 1], ['k2', 3]]);   // k1 started before the gap: stays
  assert.deepEqual(r.tracks.A1.map(c => [c.id, c.at]), [['a3', 2]]);
  const l = tl(); removeClips(l, new Set(['c2']), false);
  assert.deepEqual(l.tracks.V1.map(c => c.at), [0, 4]); assert.equal(l.tracks.A1[0].link, undefined); assert.equal(l.tracks.T1, 'auto');
});

test('speed: same piece of the recording, shorter clip; a cut and a trim keep the picture continuous', () => {
  const c = { id: 'a', src: 'cam', in: 10, out: 14, at: 1 }; setSpeed(c, 2);
  assert.deepEqual([c.in, c.out, c.speed, clipLen(c)], [10, 12, 2, 2]);
  const n = splitClip(c, 2, 'b');   // 1 s in = 2 s of the recording
  assert.deepEqual([c.out, n.in, n.out, n.at], [11, 12, 13, 2]);
  const o = { ...n }; trimClip(n, o, 'l', -0.5); assert.deepEqual([n.at, n.in, n.out], [1.5, 11, 12.5]);
  trimClip(n, o, 'r', 9, { srcDur: 15 }); assert.equal(n.out, 13.5);   // 3 s of recording left = 1.5 s at 2x
  setSpeed(c, 1); assert.deepEqual([c.out, 'speed' in c], [12, false]);
});

test('a cut inside a slow zoom keeps its size at the cut; each fade stays at its own end', () => {
  const c = { id: 'a', src: 'cam', in: 0, out: 4, at: 0, fx: { z: 1, z2: 2, fin: .5, fout: .5 } }, n = splitClip(c, 1, 'b');
  assert.deepEqual(c.fx, { z: 1, z2: 1.25, fin: .5 }); assert.deepEqual(n.fx, { z: 1.25, z2: 2, fout: .5 });
});

test('text goes on a free track on top; its left edge can be pulled back freely', () => {
  const tl = { tracks: { V1: [{ id: 'a', src: 'c', in: 0, out: 9, at: 0 }], V3: [{ id: 'k', anim: 'x', at: 2, len: 2 }], T1: 'auto' } };
  assert.equal(freeTrack(tl, 1, 2), 'V4'); assert.equal(freeTrack(tl, 5, 1), 'V2'); assert.equal(freeTrack(tl, 20, 1), 'V2');
  const t = { id: 't', text: 'hi', at: 3, len: 2 }; trimClip(t, { ...t }, 'l', -1); assert.deepEqual([t.at, t.len, t.in], [2, 3, undefined]);
  assert.deepEqual(cutPoints(tl), [0, 2, 4, 9]);
});

test('closing a gap moves the added sounds too; sounds that overlap get their own lanes', () => {
  const tl = { tracks: { V1: [{ id: 'a', src: 'c', in: 0, out: 2, at: 0 }, { id: 'b', src: 'c', in: 5, out: 7, at: 2 }] } }, s = [{ t: 1 }, { t: 3 }];
  removeClips(tl, new Set(['a']), true, s); assert.deepEqual([tl.tracks.V1[0].at, s[0].t, s[1].t], [0, 1, 1]);
  assert.deepEqual(packLanes([{ id: 1, t: 2 }, { id: 2, t: 0 }, { id: 3, t: 1 }], () => 1.5).map(([c, l]) => [c.id, l]), [[2, 0], [3, 1], [1, 0]]);
});

test('a range is cut out of every track and the gap closes; face and voice halves stay linked', () => {
  let i = 0; const tl = { tracks: { V1: [{ id: 'f', src: 'c', in: 0, out: 10, at: 0, link: 'v' }], V2: [{ id: 'k', anim: 'x', at: 4.5, len: 1 }, { id: 'm', anim: 'y', at: 8, len: 1 }], A1: [{ id: 'v', src: 'c', in: 0, out: 10, at: 0, link: 'f' }], T1: 'auto' } };
  removeRange(tl, 4, 6, () => 'n' + ++i);
  const [f, f2] = tl.tracks.V1, [v, v2] = tl.tracks.A1;
  assert.deepEqual([f.out, f2.at, f2.in, f2.out], [4, 4, 6, 10]); assert.deepEqual([v.out, v2.at, v2.in], [4, 4, 6]);
  assert.deepEqual([f.link, v.link, f2.link, v2.link], ['v', 'f', v2.id, f2.id]);
  assert.deepEqual(tl.tracks.V2, [{ id: 'm', anim: 'y', at: 6, len: 1 }]);
});

test('a clip stretched or moved over others: they are cut back on the voice track, nothing plays twice', () => {
  const rec = (id, a, b, at) => ({ id, src: 'c', in: a, out: b, at }), run = (l, id, k = 'A1') => { const tl = { tracks: { [k]: l } }; let i = 0; settle(tl, new Set([id]), () => 'n' + ++i); return Object.fromEntries(Object.entries(tl.tracks).map(([k, l]) => [k, l.map(c => [c.id, c.at, +end(c).toFixed(3), c.in])])); };
  assert.deepEqual(run([rec('a', 0, 5, 0), rec('b', 10, 14, 4)], 'a').A1, [['a', 0, 5, 0], ['b', 5, 8, 11]]);     // end pulled over the next one
  assert.deepEqual(run([rec('a', 0, 5, 0), rec('b', 10, 14, 4)], 'b').A1, [['a', 0, 4, 0], ['b', 4, 8, 10]]);     // start pulled over the one before
  assert.deepEqual(run([rec('a', 0, 9, 0), rec('b', 20, 22, 3)], 'b').A1, [['a', 0, 3, 0], ['b', 3, 5, 20], ['n1', 5, 9, 5]]);   // dropped in the middle
  assert.deepEqual(run([rec('a', 0, 1, 3), rec('b', 20, 25, 2)], 'b').A1, [['b', 2, 7, 20]]);                       // covered whole
  assert.deepEqual(run([{ id: 'k', anim: 'x', at: 0, len: 4 }, { id: 't', text: 'hi', at: 2, len: 2 }], 't', 'V2'), { V2: [['k', 0, 4, undefined]], V3: [['t', 2, 4, undefined]] });
});
