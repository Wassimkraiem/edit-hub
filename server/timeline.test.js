import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { clean, read, save, buildCmd, startBuild, KEEP, saveCaptions } from './timeline.js';
import { saveWord } from './roughcut.js';

const dir = path.resolve('.test-tmp', 'timeline-film');
const base = () => ({ v: 1, fps: 30, w: 8, h: 8, dur: 10, captions: { words: 'c.json' },
  sources: { cam: { file: 'raw/cam.mp4', dur: 20 } },
  tracks: { V1: [{ id: 'c1', src: 'cam', in: 0, out: 5.12345, at: 0, link: 'a1' }], V2: [{ id: 'k1', anim: 'card', at: 2, len: 1 }],
    A1: [{ id: 'a1', src: 'cam', in: 0, out: 5, at: 0, link: 'c1' }], T1: 'auto' } });
function film(meta) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, '.videohub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(base()));
  fs.writeFileSync(path.join(dir, 'make_audio.py'), '');
  if (meta) fs.writeFileSync(path.join(dir, '.videohub', 'project.json'), JSON.stringify(meta));
  return { path: dir };
}

test('clean rounds times, keeps other keys and refuses broken clips', () => {
  const c = clean(base(), dir);
  assert.equal(c.tracks.V1[0].out, 5.123); assert.equal(c.tracks.V2[0].in, 0); assert.equal(c.tracks.T1, 'auto'); assert.deepEqual(c.captions, { words: 'c.json' });
  const bad = f => { const t = base(); f(t); return () => clean(t, dir); };
  assert.throws(bad(t => t.tracks.V1[0].src = 'nope'), /unknown source/);
  assert.throws(bad(t => t.tracks.V1[0].out = 30), /past the end/);
  assert.throws(bad(t => t.tracks.A1[0].id = 'c1'), /used twice/);
  assert.throws(bad(t => t.tracks.A1[0].link = 'zz'), /not on the timeline/);
  assert.throws(bad(t => t.tracks.A1.push({ id: 'k9', anim: 'card', at: 0, len: 1 })), /audio track/);
  assert.throws(bad(t => t.tracks.V2[0].len = 0), /len must be > 0/);
  assert.throws(bad(t => t.tracks.X1 = []), /unknown track/);
  assert.throws(bad(t => t.sources.cam.file = '../../x.mp4'), /leaves the film folder/);
});

test('save writes both copies, keeps the old file in history (at most KEEP) and builds nothing without sound.build', () => {
  const p = film();
  const t = base(); t.tracks.V2[0].at = 4;
  for (let i = 0; i < KEEP + 3; i++) assert.equal(save(p, { timeline: t }).build, null);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8')).tracks.V2[0].at, 4);
  assert.match(fs.readFileSync(path.join(dir, 'timeline.js'), 'utf8'), /^\/\/ GENERATED[\s\S]*window\.VH_TIMELINE = \{[\s\S]*"at": 4/);
  assert.equal(fs.readdirSync(path.join(dir, '.videohub', 'timeline-history')).length, KEEP);
  assert.equal(read(p).sources.cam.exists, false);
  assert.throws(() => save({ path: path.join(dir, 'nope') }, { timeline: t }), /no timeline/);
});

test('a save keeps project.json render.env.DUR equal to the timeline dur', () => {
  const p = film({ title: 'x', render: { env: { DUR: '10', K: '1' } } }), t = base(); t.dur = 7.5;
  save(p, { timeline: t });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.videohub', 'project.json'), 'utf8')), { title: 'x', render: { env: { DUR: '7.5', K: '1' } } });
});

test('sound.build runs only a known interpreter on a script inside the film', () => {
  for (const b of [['bash', 'x.py'], ['python', '../x.py'], ['python', 'C:/x.py'], ['python', 'missing.py'], ['python', 'make_audio.py; rm'], 'python make_audio.py'])
    assert.equal(buildCmd(film({ sound: { build: b } })), null, JSON.stringify(b));
  assert.deepEqual(buildCmd(film({ sound: { build: ['python', 'make_audio.py'] } })), ['python', ['make_audio.py']]);
});

test('builds run one at a time; a save during a build queues one more', async () => {
  const p = film({ sound: { build: ['python', 'make_audio.py'] } }), calls = [];
  let release; const runner = (cmd, args, opts) => { calls.push([cmd, args, opts.cwd]); return new Promise(r => { release = () => r({ code: calls.length === 1 ? 0 : 1, stdout: '', stderr: 'boom' }); }); };
  const b = startBuild(p, runner); startBuild(p, runner); startBuild(p, runner);
  assert.equal(calls.length, 1); assert.deepEqual(calls[0], ['python', ['make_audio.py'], dir]);
  release(); await new Promise(r => setTimeout(r, 0));
  assert.equal(calls.length, 2); release(); await b.done;
  assert.equal(read(p).build.state, 'failed'); assert.equal(read(p).build.error, 'boom');
});

test('on a Mac the sound build runs with the Python the hub uses, not a missing `python`', () => {
  const p = film({ sound: { build: ['python', 'make_audio.py'] } }), calls = [], old = process.env.VIDEOHUB_PYTHON;
  process.env.VIDEOHUB_PYTHON = 'python3';
  try { startBuild({ ...p, path: p.path + path.sep }, cmd => { calls.push(cmd); return new Promise(() => { }); }, 'darwin'); }
  finally { if (old === undefined) delete process.env.VIDEOHUB_PYTHON; else process.env.VIDEOHUB_PYTHON = old; }
  assert.deepEqual(calls, ['python3']);
});

test('captions: read with the timeline, saved after a check, the old file kept in history', () => {
  const p = film(); fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify([[['hi', 1], ['you', 1.5, 1]]]));
  assert.deepEqual(read(p).captions, [[['hi', 1], ['you', 1.5, 1]]]);
  saveCaptions(p, { captions: [[[' Hello ', 1], ['you', 1.5, 1]]] });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'c.json'), 'utf8')), [[['Hello', 1], ['you', 1.5, 1]]]);
  assert.ok(fs.readdirSync(path.join(dir, '.videohub', 'timeline-history')).some(f => f.startsWith('captions-')));
  assert.throws(() => saveCaptions(p, { captions: [[['', 1]]] }), /empty/);
  assert.throws(() => saveCaptions(p, { captions: [[['x', -1]]] }), /bad time/);
  assert.throws(() => saveCaptions(p, { captions: 'x' }), /list of phrases/);
});

test('text, volume, speed and fx are checked and kept small', () => {
  const t = base(); t.tracks.V3 = [{ id: 't1', text: 'Hi', at: 1, len: 2, x: 9, color: 'red' }];
  Object.assign(t.tracks.A1[0], { gain: 9, mute: 1 }); Object.assign(t.tracks.V1[0], { gain: 1, speed: 2, fx: { z: 1, z2: 1, x: 5, op: 1, bad: 3 } });
  const c = clean(t, dir).tracks;
  assert.deepEqual(c.V3[0], { id: 't1', text: 'Hi', at: 1, len: 2, x: 1, y: .3, size: .045, color: '#ffffff', box: false });
  assert.equal(c.A1[0].gain, 4); assert.equal(c.A1[0].mute, true); assert.ok(!('gain' in c.V1[0]));
  assert.equal(c.V1[0].speed, 2); assert.deepEqual(c.V1[0].fx, { x: 2 });
  t.tracks.V1[0].speed = 5; assert.throws(() => clean(t, dir), /past the end/);   // 5 s at 5x needs 25 s of a 20 s recording
  t.tracks.V1[0].speed = 1; t.tracks.A1[0].speed = 2; assert.throws(() => clean(t, dir), /picture only/);
  assert.throws(() => { const b = base(); b.tracks.A1.push({ id: 'x', text: 'no', at: 0, len: 1 }); clean(b, dir); }, /audio track/);
});

test('a film with the old untouched helper gets the new one when it needs it; a changed helper is left alone', () => {
  const p = film(), f = path.join(dir, 'vhtimeline.js'), t = base(); t.tracks.V1[0].fx = { z: 1.2 };
  assert.throws(() => save(p, { timeline: t }), /does not load vhtimeline/);
  fs.writeFileSync(f, '// my own'); assert.throws(() => save(p, { timeline: t }), /own version/); assert.equal(fs.readFileSync(f, 'utf8'), '// my own');
  fs.writeFileSync(f, 'const VERSION = 2; // mine'); save(p, { timeline: t }); assert.match(fs.readFileSync(f, 'utf8'), /mine/);
});

test('a wrong word is fixed in the transcript file it came from', () => {
  film(); const w = path.join(dir, 'w.json'), h = path.join(dir, 'timeline.json'), t = base(); t.sources.cam.words = 'w.json';
  fs.writeFileSync(h, JSON.stringify(t)); fs.writeFileSync(w, JSON.stringify({ words: [{ start: 1, end: 1.5, word: 'helo' }] }));
  saveWord(dir, h, { src: 'cam', s: 1, e: 1.5, text: ' hello ' });
  assert.deepEqual(JSON.parse(fs.readFileSync(w, 'utf8')).words[0], { start: 1, end: 1.5, word: 'hello' });
  assert.throws(() => saveWord(dir, h, { src: 'cam', s: 3, e: 4, text: 'x' }), /not in the transcript/);
});

test('a save made from an older timeline is refused, so nobody overwrites the other', () => {
  const p = film(), a = read(p).rev, tl = read(p).timeline;
  const r = save(p, { timeline: tl, rev: a, build: false }); assert.equal(r.ok, true);
  tl.tracks.V1[0].out -= 0.1; const b = save(p, { timeline: tl, rev: r.rev, build: false }); assert.notEqual(b.rev, r.rev);
  assert.deepEqual(save(p, { timeline: tl, rev: r.rev, build: false }), { stale: true });
  assert.equal(save(p, { timeline: tl, build: false }).ok, true);   // no rev: as before
});
