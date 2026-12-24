// The browser loads every page through app.js: one import of a file or name that is gone blanks the whole UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const UI = path.resolve('ui'), read = f => fs.readFileSync(f, 'utf8');
const files = fs.readdirSync(UI, { recursive: true }).map(f => path.join(UI, f)).filter(f => /\.js$/.test(f) && !/\.test\.js$/.test(f));
const exported = s => new Set([...s.matchAll(/export\s+(?:async\s+)?(?:const|let|function\*?|class)\s+([\w$]+)/g)].map(m => m[1])
  .concat([...s.matchAll(/export\s*\{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(x => x.trim().split(/\s+as\s+/).at(-1)))));

test('every import in the UI finds its file and its names, and every module is used', () => {
  const used = new Set([path.join(UI, 'app.js')]);
  for (const f of files) for (const [, names, from] of read(f).matchAll(/^import\s*(?:\{([^}]*)\}\s*from\s*)?'([^']+)'/gm)) {
    const target = path.resolve(path.dirname(f), from), where = path.relative(UI, f) + ' → ' + from;
    assert.ok(from.startsWith('.') && fs.existsSync(target), where); used.add(target);
    const has = exported(read(target));
    for (const n of (names || '').split(',').map(x => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(has.has(n), `${where}: ${n}`);
  }
  assert.deepEqual(files.filter(f => !used.has(f)).map(f => path.relative(UI, f)), []);
});

test('index.html links only files that exist', () => {
  for (const [, f] of read(path.join(UI, 'index.html')).matchAll(/(?:href|src)="\/([\w./-]+)"/g)) assert.ok(fs.existsSync(path.join(UI, f)), f);
});
