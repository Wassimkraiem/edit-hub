// styles/: each starter makes a film Edit Hub accepts, and nothing private is shipped with it
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clean } from '../server/timeline.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), styles = path.join(root, 'styles');
const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

test('styles hold no private path, name, phone number or footage', () => {
  for (const f of walk(styles)) {
    const rel = path.relative(root, f);
    assert.ok(!/\.(mp4|mov|jpe?g|pyc)$/i.test(f), rel);
    if (!/\.(md|js|py|json|html|txt)$/.test(f)) continue;
    const s = fs.readFileSync(f, 'utf8').replace(/ d="[^"]*"/g, '');   // without drawing coordinates
    assert.doesNotMatch(s, /wassi|kraiem|[a-z]:[\\/](users|videohub)/i, rel);
    if (!/OFL|LICENSE/.test(f)) assert.doesNotMatch(s, /\b\d{2} ?\d{3} ?\d{3}\b/, rel);
  }
});

test('every style is in the list, with its guide', () => {
  const list = fs.readFileSync(path.join(styles, 'README.md'), 'utf8');
  for (const e of fs.readdirSync(styles, { withFileTypes: true }).filter(e => e.isDirectory())) {
    assert.ok(fs.existsSync(path.join(styles, e.name, 'STYLE.md')), e.name);
    assert.ok(list.includes(`\`${e.name}\``), e.name + ' is not in styles/README.md');
  }
});

const PY = process.platform === 'win32' ? 'python' : 'python3';
const tools = run(PY, ['-c', 'import numpy']).status === 0 && run('ffmpeg', ['-version']).status === 0;
test('mum2mum-glass: recording → film → approved cut → timeline', { skip: !tools && 'needs python with numpy, and ffmpeg' }, () => {
  const tmp = path.join(root, '.test-tmp', 'styles'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const clip = path.join(tmp, 'clip.mp4'), film = path.join(tmp, 'film'), words = path.join(tmp, 'words.json'), py = path.join(styles, 'mum2mum-glass', 'new.py');
  assert.equal(run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=8:r=30', '-f', 'lavfi', '-i', 'sine=d=8', '-c:a', 'aac', clip]).status, 0);
  fs.writeFileSync(words, JSON.stringify({ words: Array.from({ length: 15 }, (_, i) => ({ t: 'كلمة', s: i * 0.5, e: i * 0.5 + 0.4 })) }));
  let r = run(PY, [py, film, clip, words]); assert.equal(r.status, 0, r.stderr);
  assert.notEqual(run(PY, [py, film, clip, words]).status, 0, 'an existing folder is refused');
  r = run(PY, ['make_timeline.py'], film); assert.match(r.stderr, /not approved/);
  const rc = json(path.join(film, 'roughcut.json'));
  rc.v1 = [{ src: 'cam', in: 0, out: 5 }, { src: 'cam', in: 5.5, out: 5.9 }, { src: 'cam', in: 6, out: 7.6 }]; rc.status = 'approved';
  fs.writeFileSync(path.join(film, 'roughcut.json'), JSON.stringify(rc));
  r = run(PY, ['make_timeline.py'], film); assert.equal(r.status, 0, r.stderr);
  const tl = clean(json(path.join(film, 'timeline.json')), film), { V1, V2, A1 } = tl.tracks;
  assert.deepEqual(V1.map(c => [c.in, c.out, c.at]), A1.map(c => [c.in, c.out, c.at]));
  V1.forEach((c, i) => { assert.equal(c.link, A1[i].id); if (i) assert.ok(Math.abs(c.at - (V1[i - 1].at + V1[i - 1].out - V1[i - 1].in)) < 0.002); });
  const moves = V1.filter(c => c.tr); assert.ok(moves.length); moves.slice(1).forEach((c, i) => assert.ok(c.at - moves[i].at >= 1.8));
  assert.deepEqual(V2.map(c => [c.anim, c.at]), [['finale', 7]], 'an empty brand has no contact card');
  assert.equal(json(path.join(film, '.videohub', 'project.json')).render.env.DUR, '9.92');
  for (const f of ['timeline.js', 'captions.js', 'brand.js', 'frames.js', 'audio/mix.wav', 'render.js', 'vhtimeline.js', 'package.json']) assert.ok(fs.existsSync(path.join(film, f)), f);
  assert.match(run(PY, ['make_timeline.py'], film).stderr, /already there/);
  // the contact card over the last words: no shot change shows through it
  fs.rmSync(path.join(film, 'timeline.json')); fs.writeFileSync(path.join(film, 'brand.json'), JSON.stringify({ name: 'x', phone: 'y', contactAt: 2 }));
  rc.v1 = [{ src: 'cam', in: 0, out: 2.5 }, { src: 'cam', in: 5, out: 7.6 }]; fs.writeFileSync(path.join(film, 'roughcut.json'), JSON.stringify(rc));
  r = run(PY, ['make_timeline.py'], film); assert.equal(r.status, 0, r.stderr);
  const t2 = json(path.join(film, 'timeline.json')).tracks; assert.equal(t2.V2[0].at, 2); assert.ok(t2.V1.filter(c => c.at > 1).every(c => !c.tr));
});

test('mum2mum-glass: an iPhone HDR recording gets normal colours with any ffmpeg', { skip: !tools && 'needs python with numpy, and ffmpeg' }, () => {
  const tmp = path.join(root, '.test-tmp', 'styles-hdr'), film = path.join(tmp, 'film'), clip = path.join(tmp, 'hdr.mkv'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  // HLG mid grey; ffmpeg's own zscale + tonemap gives 182 to 185 for it
  assert.equal(run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=0x808080:s=360x640:d=2:r=30', '-pix_fmt', 'yuv420p10le', '-vf', 'setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc', '-c:v', 'ffv1', '-color_trc', 'arib-std-b67', '-color_primaries', 'bt2020', '-colorspace', 'bt2020nc', clip]).status, 0);
  let r = run(PY, [path.join(styles, 'mum2mum-glass', 'new.py'), film, clip]); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /HDR: True/);
  const { filter } = json(path.join(film, 'footage.json')); assert.doesNotMatch(filter, /zscale/);
  r = run(PY, ['-c', "import make_frames; make_frames.make({'sources': {'cam': {'file': 'raw/hdr.mkv', 'dur': 2}}, 'tracks': {'V1': [{'src': 'cam', 'in': 0, 'out': 1}]}})"], film); assert.equal(r.status, 0, r.stderr);
  const px = spawnSync('ffmpeg', ['-v', 'error', '-i', 'frames/00001.jpg', '-vf', 'scale=1:1,format=rgb24', '-f', 'rawvideo', '-'], { cwd: film }).stdout;
  assert.ok([...px].every(v => Math.abs(v - 184) <= 3), [...px].join());
});

test('the other starters: a film with everything it needs, nothing outside its folder', { skip: !tools && 'needs python' }, () => {
  const tmp = path.join(root, '.test-tmp', 'styles-new'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  for (const s of ['blue-canvas', 'design-canvas', 'morph']) {
    const film = path.join(tmp, s), py = path.join(styles, 'new.py'), r = run(PY, [py, s, film]);
    assert.equal(r.status, 0, r.stderr); assert.notEqual(run(PY, [py, s, film]).status, 0, 'an existing folder is refused');
    const page = ['comp.html', 'index.html'].find(f => fs.existsSync(path.join(film, f))), render = fs.readFileSync(path.join(film, 'render.js'), 'utf8');
    assert.ok(render.includes(`'${page}'`) && render.includes('VW = 1080, VH = 1920'), s);
    for (const [, u] of fs.readFileSync(path.join(film, page), 'utf8').matchAll(/(?:src=["']|url\()([^"')]+)/g)) assert.ok(!/^https?:/.test(u) && fs.existsSync(path.join(film, u)), `${s}: ${u}`);
    assert.equal(json(path.join(film, '.videohub', 'project.json')).title, s); assert.ok(!fs.existsSync(path.join(film, 'project.json')));
    for (const f of walk(film)) assert.ok(!/DUBAI|profile/i.test(f), f);
  }
});

test('an update carries the styles', () => {
  assert.match(fs.readFileSync(path.join(root, 'scripts', 'install.mjs'), 'utf8'), /const ITEMS = \[[^\]]*'styles'/);
});
