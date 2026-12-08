import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { previewFile, renderPost, serve, idOf } from './posts-render.js';
import { createPosts, setValues, postsRoot } from './posts.js';
import { newStyle } from './posts-styles.js';
import { findBrowser } from './platform.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const hasBrowser = !!findBrowser().path;
const D = path.resolve('.test-tmp', 'posts-render');
// a crew (one crews() returns) with a brand, optionally a logo, and copies of the starters
function crew(logo = true) {
  fs.rmSync(D, { recursive: true, force: true }); fs.rmSync(path.join(postsRoot(), 'render-co'), { recursive: true, force: true });
  const d = path.join(D, 'render-crew'); fs.mkdirSync(path.join(d, 'brand'), { recursive: true });
  fs.writeFileSync(path.join(d, 'brand', 'brand.json'), JSON.stringify({ name: 'Render Co', colors: { background: '#112233', text: '#ffffff', accent: '#ff6600' }, fonts: { heading: { family: 'Missing Font', file: 'nope.woff2' } }, ...(logo ? { logo: { main: 'logo.png' } } : {}) }));
  if (logo) fs.writeFileSync(path.join(d, 'brand', 'logo.png'), PNG);
  process.env.VIDEOHUB_CREW_DIR = d;
  newStyle(d, { id: 'hero', from: 'product-hero' }); newStyle(d, { id: 'deck', from: 'info-carousel' });
  return d;
}
const post = (d, style, extra) => { const [p] = createPosts(d, { style, photos: [{ name: 'shoe.png', dataBase64: PNG.toString('base64') }], ...extra }); return p; };
const size = f => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('previewFile refuses ../ and a path outside the style', () => {
  const d = crew();
  assert.ok(previewFile(d, 'hero', 'index.html'));
  assert.ok(previewFile(d, 'hero', 'brand/logo.png'));
  for (const rel of ['../deck/index.html', '../../brand/brand.json', 'brand/../../x', path.resolve(d, 'CLAUDE.md'), 'brand/fonts/../../brand.json', '..\\deck\\index.html']) assert.equal(previewFile(d, 'hero', rel), null, rel);
  assert.equal(previewFile(d, '../hero', 'index.html'), null);
  assert.equal(idOf(d), 'render-crew');
});

test('the preview page gets window.post first and serves a photo from the post folder only', () => {
  const d = crew(), p = post(d, 'hero'), a = serve(d, 'hero', '', { postDir: p.dir });
  assert.equal(a.code, 200);
  assert.ok(a.body.indexOf('window.post=') < a.body.indexOf('</head>'));
  assert.match(a.body, /"photo":"photo\/photo\.png\?post=[^"]+"/);
  assert.equal(serve(d, 'hero', 'photo/photo.png', { postDir: p.dir }).code, 200);
  assert.equal(serve(d, 'hero', 'photo/../post.json', { postDir: p.dir }).code, 404);
  assert.equal(serve(d, 'hero', 'photo/photo.png', {}).code, 404);
});

test('renderPost on product-hero 1:1 writes 1x1.png of 1080x1080', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'hero'), r = await renderPost(p.dir, { formats: ['1:1'] });
  assert.deepEqual(r.files, [path.join(p.dir, '1x1.png')]);
  assert.deepEqual(size(r.files[0]), [1080, 1080]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(p.dir, 'post.json'), 'utf8')).renders.length, 1);
});

test('renderPost without formats draws every format the style supports', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'hero'), r = await renderPost(p.dir);
  assert.deepEqual(r.files.map(f => path.basename(f)), ['1x1.png', '4x5.png']);
  assert.deepEqual(size(r.files[1]), [1080, 1350]);
});

test('a style asking for a URL with a bare % still renders and the hub survives', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'hero'), f = path.join(d, 'post-styles', 'hero', 'index.html');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('</body>', '<img src="50%off.png" alt=""></body>'));
  const r = await renderPost(p.dir, { formats: ['1:1'] });
  assert.ok(fs.existsSync(r.files[0]));
});

test('info-carousel renders one PNG per page', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'deck'), r = await renderPost(p.dir);
  assert.deepEqual(r.files.map(f => path.basename(f)), ['4x5-cover.png', '4x5-point-1.png', '4x5-point-2.png', '4x5-point-3.png', '4x5-end.png']);
  assert.deepEqual(size(r.files[0]), [1080, 1350]);
});

test('Arabic title renders right-to-left', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'hero');
  setValues(p.dir, { title: 'حرفة تونسية' });
  const r = await renderPost(p.dir, { formats: ['1:1'] });
  assert.ok(fs.existsSync(r.files[0]));
  assert.deepEqual(r.dirs, ['rtl']);
});

test('a style without logo (and a missing font file) still renders', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(false), r = await renderPost(post(d, 'hero').dir, { formats: ['1:1'] });
  assert.deepEqual(r.dirs, ['ltr']);
  assert.ok(fs.existsSync(r.files[0]));
});

test('a page that never calls postReady fails with "the style never said it was ready (postReady)"', async t => {
  if (!hasBrowser) return t.skip('no native browser');
  const d = crew(), p = post(d, 'hero');
  fs.writeFileSync(path.join(d, 'post-styles', 'hero', 'index.html'), '<!doctype html><html><head></head><body>x<script>window.postReady=()=>{}</script></body></html>');
  await assert.rejects(renderPost(p.dir, { timeout: 1500 }), /the style never said it was ready \(postReady\)/);
  fs.writeFileSync(path.join(d, 'post-styles', 'hero', 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  await assert.rejects(renderPost(p.dir, { timeout: 1500 }), /never said it was ready/);   // the queue still works after a failure
});
