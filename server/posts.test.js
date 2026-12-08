import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { routes, createPosts, listPosts, readPost, setValues, addNote, notesOf, updateNote, removePost, postsRoot, cutout } from './posts.js';

const fresh = name => { const d = path.resolve('.test-tmp', name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };
const photo = (name = 'My Shoe.jpg') => ({ name, dataBase64: Buffer.from('x').toString('base64') });
// a crew with a brand name and one text+image style
function crew() {
  fs.rmSync(path.join(postsRoot(), 'acme-co'), { recursive: true, force: true });
  const d = fresh('posts-crew'), s = path.join(d, 'post-styles', 'plain');
  fs.mkdirSync(path.join(d, 'brand'), { recursive: true }); fs.mkdirSync(s, { recursive: true });
  fs.writeFileSync(path.join(d, 'brand', 'brand.json'), JSON.stringify({ name: 'Acme Co' }));
  fs.writeFileSync(path.join(s, 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(s, 'style.json'), JSON.stringify({ id: 'plain', formats: ['1:1'], slots: { photo: { label: 'Photo', kind: 'image' }, title: { label: 'Title', kind: 'text', max: 40, default: 'Hello' } } }));
  process.env.VIDEOHUB_CREW_DIR = d;   // makes it one of crews()
  return d;
}
const day = (d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))(new Date());

test('createPosts makes one folder per photo under posts/<brand>/<date>-<slug>', () => {
  const d = crew(), [p] = createPosts(d, { style: 'plain', photos: [photo()] });
  assert.equal(path.dirname(p.dir), path.join(postsRoot(), 'acme-co'));
  assert.equal(path.basename(p.dir), `${day}-my-shoe`);
  assert.ok(fs.existsSync(path.join(p.dir, 'photo.jpg')));
  assert.deepEqual([p.values.photo, p.values.title, p.format], ['photo.jpg', 'Hello', '1:1']);
  assert.equal(listPosts(d).length, 1);
});

test('a second photo with the same name gets -2', () => {
  const d = crew();
  fs.rmSync(path.join(postsRoot(), 'acme-co'), { recursive: true, force: true });
  const ps = createPosts(d, { style: 'plain', photos: [photo(), photo()] });
  assert.deepEqual(ps.map(p => path.basename(p.dir)), [`${day}-my-shoe`, `${day}-my-shoe-2`]);
});

test('a .heic photo is refused with "Use a PNG, JPG or WEBP photo up to 25 MB."', () => {
  assert.throws(() => createPosts(crew(), { style: 'plain', photos: [photo('a.heic')] }), /Use a PNG, JPG or WEBP photo up to 25 MB\./);
});

test('setValues cuts a 60-character title to the slot max 40 at a word boundary', () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo('t.png')] });
  const long = 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll';
  const r = setValues(p.dir, { title: long });
  assert.equal(r.values.title, 'aaaa bbbb cccc dddd eeee ffff gggg hhhh');
  assert.equal(readPost(p.dir).values.title, r.values.title);
});

test('setValues ignores keys the style has no slot for', () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo('u.png')] });
  assert.equal(setValues(p.dir, { nope: 'x', title: 'Hi' }).values.nope, undefined);
});

test('a note on a style is stored in its notes.json and updateNote marks it fixed', () => {
  const s = path.join(crew(), 'post-styles', 'plain'), t = { style: s };
  const n = addNote(t, { x: 0.5, y: 0.25, text: 'bigger logo' });
  assert.ok(fs.existsSync(path.join(s, 'notes.json')));
  assert.equal(updateNote(t, n.id, { status: 'fixed', reply: 'done' }).status, 'fixed');
  assert.deepEqual(notesOf(t).map(x => [x.text, x.status, x.reply]), [['bigger logo', 'fixed', 'done']]);
});

test('removePost moves the folder to Trash, never rmSync', async () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo('r.png')] });
  let got;
  await removePost(p.dir, { recycle: async items => { got = items; return items.map(i => ({ path: i.path, ok: true })); } });
  assert.deepEqual(got, [{ path: p.dir }]);
  assert.ok(fs.existsSync(p.dir));
});

test('a dir outside the crews is rejected by every route; image slots take only a file of the post', async () => {
  const d = crew(), h = {}; routes((m, u, fn) => { h[m + u] = fn; }, async r => r.body);
  const out = fresh('posts-outside');
  await assert.rejects(async () => h['POST/api/posts/styles']({ body: { dir: out, id: 'x', from: 'plain' } }), /No such crew folder/);
  await assert.rejects(async () => h['POST/api/posts/notes']({ body: { dir: out, style: 'plain', text: 'a' } }), /No such crew folder/);
  await assert.rejects(async () => h['POST/api/posts/notes']({ body: { dir: d, style: '..', text: 'a' } }), /style id/);
  assert.equal((await h['POST/api/posts/notes']({ body: { dir: d, style: 'plain', text: 'ok' } })).text, 'ok');
  const [p] = createPosts(d, { style: 'plain', photos: [photo('Shoe.JPG')] });
  assert.equal(path.basename(p.dir), `${day}-shoe`);
  assert.throws(() => setValues(p.dir, { photo: '../../x' }), /not a file in the post folder/);
  assert.equal(setValues(p.dir, { constructor: 'x' }).values.constructor, Object.prototype.constructor);
});

test('cutout calls the tool with the photo and the output path and switches the photo slot', async () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo()] }), calls = [];
  const exec = async (cmd, args) => { calls.push(args); fs.writeFileSync(args.at(-1), 'png'); return { code: 0, stdout: '', stderr: '' }; };
  const r = await cutout(p.dir, { exec });
  assert.deepEqual(r, { file: 'photo-cut.png' });
  assert.deepEqual(calls[0].slice(-2), [path.join(p.dir, 'photo.jpg'), path.join(p.dir, 'photo-cut.png')]);
  assert.equal(readPost(p.dir).values.photo, 'photo-cut.png');
  assert.ok(fs.existsSync(path.join(p.dir, 'photo.jpg')), 'the original stays');
  await cutout(p.dir, { exec });   // again: still cuts the original, not the cut-out
  assert.equal(calls[1].at(-2), path.join(p.dir, 'photo.jpg'));
});

test('cutout without the tool installed says "Install background removal in Crew > Requirements"', async () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo()] });
  for (const bad of [{ code: 1, stderr: "ModuleNotFoundError: No module named 'rembg'" }, { code: 'ENOENT', stderr: '' }])
    await assert.rejects(cutout(p.dir, { exec: async () => ({ stdout: '', ...bad }) }), /Install background removal in Crew > Requirements/);
  assert.equal(readPost(p.dir).values.photo, 'photo.jpg');
});

test('the post folder date is the local date', () => {
  const [p] = createPosts(crew(), { style: 'plain', photos: [photo()] }), d = new Date();
  assert.ok(path.basename(p.dir).startsWith([d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')));
});

test('cutout on a style without a photo slot says so', async () => {
  const d = crew(), [p] = createPosts(d, { style: 'plain', photos: [photo()] });
  fs.writeFileSync(path.join(d, 'post-styles', 'plain', 'style.json'), JSON.stringify({ id: 'plain', formats: ['1:1'], slots: { title: { kind: 'text', max: 40 } } }));
  await assert.rejects(cutout(p.dir, { exec: async () => { throw new Error('must not run'); } }), /This style has no photo slot\./);
});

test('routes that change a post tell the open pages', async () => {
  const d = crew(), h = {}, seen = []; routes((m, u, fn) => { h[m + u] = fn; }, async r => r.body, (t, x) => seen.push(t));
  const [p] = createPosts(d, { style: 'plain', photos: [photo()] });
  await h['PUT/api/posts/values']({ body: { post: p.dir, values: { title: 'a' } } });
  await h['POST/api/posts/notes']({ body: { post: p.dir, text: 'n' } });
  await h['PUT/api/posts/note']({ body: { post: p.dir, id: 1, status: 'fixed' } });
  assert.deepEqual(seen, ['posts', 'posts', 'posts']);
});
