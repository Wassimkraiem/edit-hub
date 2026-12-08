import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cleanCut, lengthOf, wordsOf, read, save, approve, sourcePath } from './roughcut.js';

const dir = path.resolve('.test-tmp', 'roughcut-film');
const sources = { cam: { dur: 100 }, scr: { dur: 20 } };

test('cleanCut keeps valid pieces, rounds them and drops unknown keys', () => {
  const c = cleanCut({ v1: [{ src: 'cam', in: 1.23456, out: 2, x: 1 }], v2: [{ src: 'scr', in: 0, out: 5, at: 1 }] }, sources);
  assert.deepEqual(c, { v1: [{ src: 'cam', in: 1.235, out: 2 }], v2: [{ src: 'scr', in: 0, out: 5, at: 1 }] });
  assert.equal(lengthOf(c), 6);   // V2 ends at 1 + 5 = 6, past V1's 0.765 s
});

test('cleanCut refuses unknown sources, reversed pieces, pieces past the end and V2 without "at"', () => {
  assert.throws(() => cleanCut({ v1: [{ src: 'nope', in: 0, out: 1 }] }, sources), /unknown source/);
  assert.throws(() => cleanCut({ v1: [{ src: 'cam', in: 3, out: 2 }] }, sources), /after in/);
  assert.throws(() => cleanCut({ v1: [{ src: 'scr', in: 0, out: 30 }] }, sources), /past the end/);
  assert.throws(() => cleanCut({ v2: [{ src: 'scr', in: 0, out: 1 }] }, sources), /at/);
  assert.throws(() => cleanCut({ v1: [{ src: 'cam', in: -1, out: 1 }] }, sources), /≥ 0/);
});

test('a relative source may not leave the film folder', () => {
  assert.throws(() => sourcePath(dir, '../../secret.mp4'), /leaves the film folder/);
});

test('words come from a transcript file ({t,s,e}) or an inline list; bad files give none', () => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'raw', 'w.json'), JSON.stringify({ words: [{ t: ' hi ', s: 1, e: 1.4 }] }));
  assert.deepEqual(wordsOf(dir, 'raw/w.json'), [[1, 1.4, 'hi']]);
  assert.deepEqual(wordsOf(dir, [[0, 1, 'a']]), [[0, 1, 'a']]);
  assert.deepEqual(wordsOf(dir, 'raw/missing.json'), []);
});

test('save keeps the agent cut, sets review; approve marks it approved; an edit after approval re-opens review', () => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'raw', 'cam.mp4'), '');
  const claude = { v1: [{ src: 'cam', in: 0, out: 5 }], v2: [] };
  fs.writeFileSync(path.join(dir, 'roughcut.json'), JSON.stringify({ sources: { cam: { file: 'raw/cam.mp4', dur: 100 } }, claude, ...claude }));
  const p = { path: dir };
  assert.equal(read(p).status, 'review');
  assert.equal(read(p).sources.cam.exists, true);
  assert.equal(save(p, { v1: [{ src: 'cam', in: 1, out: 4 }] }).length, 3);
  assert.deepEqual(read(p).claude, claude);
  approve(p, {});
  assert.equal(read(p).status, 'approved');
  save(p, { v1: [{ src: 'cam', in: 1, out: 3 }] });
  assert.equal(read(p).status, 'review');
  assert.throws(() => approve(p, { v1: [] }), /empty/);
  assert.equal(read({ path: path.join(dir, 'raw') }), null);
});
