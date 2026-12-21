// vhtimeline.js in a fake page: which clips draw at T, at what local time, and how transitions pick their two sides.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('./vhtimeline.js', import.meta.url), 'utf8');
function load(tracks, extra = {}) {
  const canvas = () => ({ width: 0, height: 0, getContext: () => ctx('layer') });
  const ctx = name => ({ name, fills: [], setTransform() {}, clearRect() {}, fillRect(...a) { this.fills.push(a); } });
  const window = { VH_TIMELINE: { v: 1, w: 8, h: 8, tracks, ...extra } };
  vm.runInNewContext(code, { window, document: { createElement: canvas } });
  return { VH: window.VH, main: ctx('main') };
}

test('draws V1 then V2 with clip-local times; a full clip hides the tracks under it', () => {
  const { VH, main } = load({
    V1: [{ id: 'c1', src: 'cam', in: 5, out: 15, at: 0 }],
    V2: [{ id: 'k1', anim: 'card', at: 2, len: 3, in: .5 }, { id: 'k2', anim: 'end', at: 6, len: 2, full: true }],
    A1: [{ id: 'a1', src: 'cam', in: 5, out: 15, at: 0 }],
  });
  const log = [];
  VH.source('cam', (g, s, clip, t) => log.push(['cam', s, t]));
  VH.anim('card', {}, (g, t) => log.push(['card', t]));
  VH.anim('end', {}, (g, t) => log.push(['end', t]));
  VH.draw(3, main); assert.deepEqual(log.splice(0), [['cam', 8, 3], ['card', 1.5]]);
  VH.draw(5.5, main); assert.deepEqual(log.splice(0), [['cam', 10.5, 5.5]]);       // card ended at 5
  VH.draw(7, main); assert.deepEqual(log.splice(0), [['end', 1]]);                  // full: no face under it
  assert.deepEqual(JSON.parse(JSON.stringify(VH.names())), { sources: ['cam'], anims: { card: null, end: null }, transitions: [] });
  assert.equal(VH.dur, 10);                                                       // end of the last clip
});

test('overlapping clips on one track: the later start wins; a gap draws black', () => {
  const { VH, main } = load({ V1: [{ id: 'x', src: 'cam', in: 0, out: 4, at: 0 }, { id: 'y', src: 'cam', in: 10, out: 12, at: 3 }] }, { dur: 9 });
  const seen = [];
  VH.source('cam', (g, s, clip) => seen.push(clip.id));
  VH.draw(3.5, main); assert.deepEqual(seen, ['y']);
  VH.draw(6, main); assert.deepEqual(main.fills, [[0, 0, 8, 8]]);
  assert.equal(VH.dur, 9);
});

test('a clip with "tr" plays its move across the cut, with the frame before and after the cut as the two sides', () => {
  const { VH, main } = load({ V1: [{ id: 'a', src: 'cam', in: 0, out: 2, at: 0 }, { id: 'b', src: 'cam', in: 10, out: 12, at: 2, tr: 'wipe' }] });
  const drawn = [], moves = [];
  VH.source('cam', (g, s) => drawn.push(+s.toFixed(3)));
  VH.transition('wipe', (g, A, B, k) => moves.push([g.name, k]));
  VH.draw(2.1, main);
  assert.deepEqual(drawn, [1.966, 10.1]);   // side A held just before the cut, side B plays on
  assert.equal(moves[0][0], 'main'); assert.ok(Math.abs(moves[0][1] - .7) < 1e-9);
  drawn.length = 0; VH.draw(1, main); assert.deepEqual(drawn, [1]);   // outside the move: one plain draw
});

test('an animation or source the film never registered fails loudly', () => {
  const { VH, main } = load({ V2: [{ id: 'k', anim: 'nope', at: 0, len: 1 }] });
  assert.throws(() => VH.draw(.5, main), /no VH.anim for nope/);
  assert.throws(() => load(undefined), /load timeline.js before vhtimeline.js/);
});

test('speed runs through the recording faster; fx draws the clip on its own canvas and places it', () => {
  const { VH, main } = load({ V1: [{ id: 'a', src: 'cam', in: 10, out: 14, at: 0, speed: 2, fx: { z: 1, z2: 2, x: .25, fin: 1, op: .5 } }] });
  const seen = [], put = [];
  for (const k of ['save', 'restore', 'translate', 'rotate', 'scale', 'drawImage']) main[k] = (...a) => put.push([k, ...a.filter(x => typeof x === 'number'), ...(k === 'drawImage' ? [main.globalAlpha] : [])]);
  VH.source('cam', (g, s) => seen.push([g.name, s]));
  VH.draw(.5, main);
  assert.deepEqual(seen, [['layer', 11]]);
  assert.deepEqual(put.filter(p => p[0] !== 'save' && p[0] !== 'restore'), [['translate', 6, 4], ['rotate', 0], ['scale', 1.125, 1.125], ['drawImage', -4, -4, .25]]);
});

test('added text is drawn after whatever renderOut the film sets, and never reaches the film as a clip', () => {
  const words = [], page = {}, g = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? () => ({ width: 1 }) : k === 'fillText' ? t => words.push(t) : () => { }, set: (o, k, v) => (o[k] = v, true) });
  const cv = { width: 100, height: 200, getContext: () => g };
  const window = { VH_TIMELINE: { w: 8, h: 8, tracks: { V1: [], V2: [{ id: 't', text: 'Hello\nyou', x: .5, y: .5, size: .05, at: 1, len: 2 }] } } };
  vm.runInNewContext(code, { window, document: { createElement: () => cv, querySelectorAll: () => [cv] } });
  assert.equal(window.renderOut, undefined);
  window.renderOut = T => { page.T = T; return 7; };
  assert.equal(window.renderOut(2), 7); assert.equal(page.T, 2); assert.deepEqual(words, ['Hello', 'you']);
  words.length = 0; window.renderOut(5); assert.deepEqual(words, []);
  assert.equal(window.renderOut, window.renderOut);   // the same function every time
  assert.equal(window.VH.clipAt('V2', 2), null);
});
