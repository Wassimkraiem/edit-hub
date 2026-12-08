import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FORMATS, STARTERS_DIR, readStyle, listStyles, newStyle } from './posts-styles.js';

const fresh = name => { const d = path.resolve('.test-tmp', name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };
const mk = (name, style) => { const d = path.join(fresh('posts-styles-x'), name); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'style.json'), JSON.stringify(style)); return d; };
const ok = { id: 'a-b', name: 'A', formats: ['1:1'], slots: { t: { label: 'T', kind: 'text', max: 10 } } };

test('readStyle rejects format "2:3"', () => assert.throws(() => readStyle(mk('a-b', { ...ok, formats: ['2:3'] })), /bad style: .*2:3/));
test('readStyle rejects slot kind "video"', () => assert.throws(() => readStyle(mk('a-b', { ...ok, slots: { v: { label: 'V', kind: 'video' } } })), /bad style: .*video/));

test('each shipped starter passes readStyle and its index.html calls postReady', () => {
  const ids = fs.readdirSync(STARTERS_DIR, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  assert.deepEqual(ids.sort(), ['info-carousel', 'product-hero', 'product-story']);
  for (const id of ids) {
    const s = readStyle(path.join(STARTERS_DIR, id));
    assert.equal(s.id, id);
    assert.ok(s.formats.every(f => FORMATS[f]));
    assert.match(fs.readFileSync(path.join(STARTERS_DIR, id, 'index.html'), 'utf8'), /window\.postReady\?\.\(\)/);
  }
});

test('newStyle copies product-hero to post-styles/summer-sale and refuses it twice', () => {
  const crew = fresh('posts-styles-crew');
  const s = newStyle(crew, { id: 'summer-sale', from: 'product-hero' });
  assert.equal(s.id, 'summer-sale');
  assert.ok(fs.existsSync(path.join(crew, 'post-styles', 'summer-sale', 'index.html')));
  assert.throws(() => newStyle(crew, { id: 'summer-sale', from: 'product-hero' }), /already/);
  assert.deepEqual(listStyles(crew).map(x => x.id), ['summer-sale']);
});

test('listStyles lists an invalid style with error', () => {
  const crew = fresh('posts-styles-crew');
  fs.mkdirSync(path.join(crew, 'post-styles', 'broken'), { recursive: true });
  assert.match(listStyles(crew)[0].error, /bad style/);
});

test('info-carousel has at least 3 pages', () => assert.ok(readStyle(path.join(STARTERS_DIR, 'info-carousel')).pages.length >= 3));

test('the shared boilerplate block is identical in all three starters', () => {
  const block = id => fs.readFileSync(path.join(STARTERS_DIR, id, 'index.html'), 'utf8').match(/\/\/ BEGIN shared block[\s\S]*?\/\/ END shared block/)?.[0];
  const hero = block('product-hero');
  assert.ok(hero);
  for (const id of ['product-story', 'info-carousel']) assert.equal(block(id), hero, id);
});

test('a brand font keeps the Arabic-capable fallback stack', () => assert.match(fs.readFileSync(path.join(STARTERS_DIR, 'product-hero', 'index.html'), 'utf8'), /\$\{F\.heading\.family\}", \$\{STACK\}/));
