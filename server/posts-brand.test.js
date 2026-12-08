import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { brandOf, saveBrand, saveBrandFile } from './posts-brand.js';
import * as onboarding from './onboarding.js';

const fresh = name => { const d = path.resolve('.test-tmp', name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };

test('brandOf on an empty crew lists logo, colors, fonts as missing', () => {
  assert.deepEqual(brandOf(fresh('posts-brand-crew')).missing, ['logo', 'colors', 'fonts']);
});

test('saveBrand rejects bad colours and logo names with a slash', () => {
  const d = fresh('posts-brand-crew');
  assert.throws(() => saveBrand(d, { colors: { background: '#12345' } }), /colour must be #rrggbb/);
  assert.throws(() => saveBrand(d, { logo: { main: '../logo.png' } }), /plain file name/);
});

test('saveBrand drops a saved logo or font whose file is gone, but still rejects a missing file named in the request', () => {
  const d = fresh('posts-brand-crew');
  saveBrandFile(d, { kind: 'logo', name: 'logo.png', dataBase64: Buffer.from('x').toString('base64') });
  fs.rmSync(path.join(d, 'brand', 'logo.png'));
  assert.equal(saveBrand(d, { name: 'x' }).logo.main, undefined);
  assert.throws(() => saveBrand(d, { logo: { main: 'gone.png' } }), /upload it first/);
});

test('saveBrandFile writes brand/logo.png and brandOf then has logo.main', () => {
  const d = fresh('posts-brand-crew');
  assert.deepEqual(saveBrandFile(d, { kind: 'logo', name: 'logo.png', dataBase64: Buffer.from('x').toString('base64') }), { file: 'logo.png' });
  assert.ok(fs.existsSync(path.join(d, 'brand', 'logo.png')));
  assert.equal(brandOf(d).logo.main, 'logo.png');
  assert.throws(() => saveBrandFile(d, { kind: 'logo', name: 'a.exe', dataBase64: 'eA==' }), /png/);
});

test('onboarding finish writes brand.json with the chosen colors and fonts', () => {
  const d = fresh('posts-brand-crew');
  onboarding.finish({ brand: { name: 'Nour Cooks' }, style: { colors: ['#112233', '#ffffff', '#ff6600'], heading: 'Cairo', body: 'DM Sans' } }, d, () => ({}));
  const b = brandOf(d);
  assert.equal(b.colors.background, '#112233'); assert.equal(b.colors.text, '#ffffff'); assert.equal(b.colors.accent, '#ff6600');
  assert.equal(b.fonts.heading.family, 'Cairo'); assert.equal(b.name, 'Nour Cooks');
});
