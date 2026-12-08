// Post styles: a folder with style.json (formats, slots, pages) and index.html (the page that is shot as a PNG).
import fs from 'node:fs';
import path from 'node:path';
import { HUB_DIR, readJson } from './util.js';

export const FORMATS = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920] };
export const STARTERS_DIR = path.join(HUB_DIR, 'templates', 'post-styles');

const bad = m => Object.assign(new Error('bad style: ' + m), { code: 400 });
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function checkSlots(slots, where) {
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) throw bad(`${where}slots must be an object`);
  for (const [k, s] of Object.entries(slots)) {
    if (!s || !['image', 'text'].includes(s.kind)) throw bad(`${where}slot "${k}" has kind "${s?.kind}" (image or text)`);
    if (s.max !== undefined && !(Number.isInteger(s.max) && s.max >= 1 && s.max <= 500)) throw bad(`${where}slot "${k}" max must be 1-500`);
  }
  return slots;
}

export function readStyle(folder) {
  const j = readJson(path.join(folder, 'style.json'), null);
  if (!j || typeof j !== 'object') throw bad('style.json is missing or not JSON');
  const id = path.basename(folder);
  if (!ID.test(id) || j.id !== id) throw bad(`id "${j.id}" must be kebab-case and equal the folder name "${id}"`);
  if (!Array.isArray(j.formats) || !j.formats.length) throw bad('formats must be a non-empty list');
  for (const f of j.formats) if (!Object.hasOwn(FORMATS, f)) throw bad(`format "${f}" is not one of ${Object.keys(FORMATS).join(', ')}`);
  const slots = checkSlots(j.slots ?? {}, '');
  let pages;
  if (j.pages !== undefined) {
    if (!Array.isArray(j.pages) || !j.pages.length) throw bad('pages must be a non-empty list');
    pages = j.pages.map(p => ({ id: String(p?.id || ''), label: String(p?.label || p?.id || ''), slots: checkSlots(p?.slots ?? {}, `page "${p?.id}" `) }));
    if (pages.some(p => !ID.test(p.id)) || new Set(pages.map(p => p.id)).size !== pages.length) throw bad('page ids must be unique kebab-case');
  }
  if (!pages && !Object.keys(slots).length) throw bad('a style needs slots or pages');
  if (!fs.existsSync(path.join(folder, 'index.html'))) throw bad('index.html is missing');
  return { id, name: String(j.name || id), desc: String(j.desc || ''), formats: j.formats, slots, ...(pages ? { pages } : {}), dir: folder };
}

export function listStyles(crewDir) {
  const root = path.join(crewDir, 'post-styles');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => {
    const dir = path.join(root, e.name);
    try { return readStyle(dir); } catch (err) { return { id: e.name, name: e.name, dir, error: err.message }; }
  });
}

export function newStyle(crewDir, { id, from } = {}) {
  if (!ID.test(String(id))) throw bad('the id must be kebab-case, like summer-sale');
  if (!ID.test(String(from))) throw bad('"from" must be a style id');
  const src = [path.join(STARTERS_DIR, from), path.join(crewDir, 'post-styles', from)].find(d => fs.existsSync(path.join(d, 'style.json')));
  if (!src) throw bad(`no style "${from}" to copy`);
  const dest = path.join(crewDir, 'post-styles', id);
  if (fs.existsSync(dest)) throw Object.assign(new Error(`The style "${id}" already exists.`), { code: 400 });
  fs.cpSync(src, dest, { recursive: true });
  const f = path.join(dest, 'style.json');
  fs.writeFileSync(f, JSON.stringify({ ...readJson(f, {}), id }, null, 2));
  return readStyle(dest);
}
