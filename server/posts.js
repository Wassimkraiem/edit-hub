// Brand posts: one folder per post under <baseDir>/posts/<brand>/<date>-<photo>, with post.json (style, slot values, notes, renders).
import fs from 'node:fs';
import path from 'node:path';
import { baseDir } from './config.js';
import { readStyle, listStyles, newStyle } from './posts-styles.js';
import { brandOf, crewDirOf } from './posts-brand.js';
import { recyclePaths } from './janitor.js';
import { NOTE_STATUSES } from './legacy.js';
import { readJson, writeJson, now, run } from './util.js';
import { python } from './requirements.js';

const bad = m => Object.assign(new Error(m), { code: 400 });
const EXTS = ['.png', '.jpg', '.jpeg', '.webp'], MAX_PHOTO = 25 * 1024 * 1024;
const slug = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const postFile = dir => path.join(dir, 'post.json');
export const postsRoot = () => path.join(baseDir(), 'posts');

export const readPost = dir => { const p = readJson(postFile(dir), null); if (!p) throw bad('No such post.'); return { ...p, dir }; };
const savePost = (dir, p) => { const { dir: _, ...rest } = p; writeJson(postFile(dir), rest); return { ...rest, dir }; };

export function createPosts(crewDir, { style, photos, format } = {}) {
  const st = readStyleOf(crewDir, style), fmt = format || st.formats[0];
  if (!st.formats.includes(fmt)) throw bad(`The style "${st.id}" has no ${fmt} format.`);
  if (!Array.isArray(photos) || !photos.length) throw bad('Add at least one photo.');
  const files = photos.map(ph => {
    const ext = path.extname(String(ph?.name || '')).toLowerCase(), data = Buffer.from(String(ph?.dataBase64 || ''), 'base64');
    if (!EXTS.includes(ext) || !data.length || data.length > MAX_PHOTO) throw bad('Use a PNG, JPG or WEBP photo up to 25 MB.');
    return { ext, data, base: slug(path.basename(String(ph.name), path.extname(String(ph.name)))) || 'photo' };
  });
  const brand = brandOf(crewDir), root = path.join(postsRoot(), slug(brand.name) || slug(path.basename(crewDir).replace(/-crew$/, '')) || 'brand');
  const imageSlot = firstImage(st), d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');   // local date
  return files.map(f => {
    let dir = path.join(root, `${day}-${f.base}`);
    for (let i = 2; fs.existsSync(dir); i++) dir = path.join(root, `${day}-${f.base}-${i}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'photo' + f.ext), f.data);
    const values = Object.fromEntries(Object.entries(st.slots).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, s.default]));
    for (const pg of st.pages || []) for (const [k, s] of Object.entries(pg.slots)) if (s.default !== undefined) values[`${pg.id}.${k}`] = s.default;
    values[imageSlot] = 'photo' + f.ext;
    return savePost(dir, { v: 1, crew: path.resolve(crewDir), style: st.id, format: fmt, values, page: null, notes: [], renders: [], created: now() });
  });
}

const firstImage = (st, strict) => Object.keys(st.slots).find(k => st.slots[k].kind === 'image') || (strict ? null : 'photo');
const readStyleOf = (crewDir, id) => {
  const dir = path.join(crewDir, 'post-styles', String(id));
  if (!fs.existsSync(path.join(dir, 'style.json'))) throw bad(`The crew has no style "${id}"; create it from a starter first.`);
  return readStyle(dir);
};

export function listPosts(crewDir) {
  const root = postsRoot(), crew = path.resolve(crewDir);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).flatMap(b =>
    fs.readdirSync(path.join(root, b.name), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(root, b.name, e.name))
  ).map(d => { const p = readJson(postFile(d), null); return p && path.resolve(p.crew) === crew ? { ...p, dir: d } : null; })
    .filter(Boolean).sort((a, b) => String(b.created).localeCompare(String(a.created)));
}

// slot of a value key: "title", or "point-1.heading" for a carousel page
const own = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined;
const slotOf = (st, key) => { const [pg, k] = key.includes('.') ? key.split('.') : [null, key]; return pg ? own(st.pages?.find(p => p.id === pg)?.slots, k) : own(st.slots, k); };
function cut(text, max) {
  const t = String(text ?? '');
  if (!max || t.length <= max) return t;
  const head = t.slice(0, max), i = head.lastIndexOf(' ');
  return (/\s/.test(t[max]) || i < 1 ? head : head.slice(0, i)).trimEnd();
}

export function setValues(dir, values = {}) {
  const p = readPost(dir), st = readStyleOf(p.crew, p.style);
  for (const [k, v] of Object.entries(values)) {
    const s = slotOf(st, k); if (!s) continue;
    if (s.kind === 'image') {
      const f = String(v ?? '');
      if (f !== path.basename(f) || !fs.existsSync(path.join(dir, f)) || !fs.statSync(path.join(dir, f)).isFile()) throw bad(`"${f}" is not a file in the post folder.`);
      p.values[k] = f;
    } else p.values[k] = cut(v, s.max);
  }
  return savePost(dir, p);
}

// optional background removal with rembg (pip, local; its model downloads on first use): the original stays, photo-cut.png becomes the photo
export async function cutout(dir, { exec = run } = {}) {
  const post = readPost(dir), slot = firstImage(readStyleOf(post.crew, post.style), true);
  if (!slot) throw bad('This style has no photo slot.');
  const src = fs.readdirSync(dir).find(f => /^photo\.(png|jpe?g|webp)$/i.test(f));
  if (!src) throw bad('This post has no original photo to cut out.');
  const r = await exec(python(), ['-c', 'from rembg.cli import main; main()', 'i', path.join(dir, src), path.join(dir, 'photo-cut.png')], { timeout: 5 * 60 * 1000 });
  if (r.code === 'ENOENT' || /No module named/.test(r.stderr)) throw bad('Install background removal in Crew > Requirements');
  if (r.code) throw new Error('Background removal failed: ' + (r.stderr.trim().split('\n').pop() || 'exit ' + r.code).slice(0, 300));
  setValues(dir, { [slot]: 'photo-cut.png' });
  return { file: 'photo-cut.png' };
}

// notes: the same shape as film notes, but on a point of the picture (x, y as 0-1) and, in a carousel, a page
const notesTarget = t => t.post ? { get: () => readPost(t.post).notes || [], put: n => { const p = readPost(t.post); p.notes = n; savePost(t.post, p); } }
  : t.style ? { get: () => readJson(path.join(t.style, 'notes.json'), []), put: n => writeJson(path.join(t.style, 'notes.json'), n) } : (() => { throw bad('Give a post or a style.'); })();
export const notesOf = t => notesTarget(t).get();
export function addNote(t, { x, y, text, page } = {}) {
  const tg = notesTarget(t), notes = tg.get(), at = now();
  const note = { id: notes.reduce((m, n) => Math.max(m, n.id), 0) + 1, x: +x || 0, y: +y || 0, page: page || null, text: String(text || '').trim(), status: 'open', reply: null, history: [{ at, status: 'open', by: 'user' }], createdAt: at };
  tg.put([...notes, note]); return note;
}
export function updateNote(t, id, { status, reply } = {}) {
  const tg = notesTarget(t), notes = tg.get(), n = notes.find(x => x.id === +id);
  if (!n) throw Object.assign(new Error('Note not found'), { code: 404 });
  if (reply !== undefined) n.reply = reply;
  if (status) {
    if (!NOTE_STATUSES.includes(status)) throw bad(`status must be one of ${NOTE_STATUSES.join(', ')}`);
    if (status !== n.status) { n.status = status; n.history.push({ at: now(), status, by: 'claude', note: reply || undefined }); }
  }
  tg.put(notes); return n;
}

export async function removePost(dir, { recycle = recyclePaths } = {}) {
  readPost(dir);
  const [r] = await recycle([{ path: dir }]);
  if (!r?.ok) throw new Error(r?.error || 'Could not move the post to the Trash.');
  return { ok: true };
}

// a post or style folder from the browser must sit inside the posts folder / a crew's post-styles
const postDir = d => { const r = path.resolve(String(d || '')), root = path.resolve(postsRoot()); if (!r.startsWith(root + path.sep)) throw bad('Not a post folder.'); return r; };
const target = b => { if (b.post) return { post: postDir(b.post) }; if (!/^[a-z0-9-]+$/.test(String(b.style))) throw bad('Give a style id.'); return { style: path.join(crewDirOf(b.dir), 'post-styles', b.style) }; };
export function routes(route, readBody, onChange = () => { }) {
  const told = async r => { const x = await r; onChange('posts', {}); return x; };   // open Posts pages refresh themselves
  route('GET', '/api/posts', (req, url) => listPosts(crewDirOf(url.searchParams.get('dir'))));
  route('POST', '/api/posts', async req => { const b = await readBody(req); return createPosts(crewDirOf(b.dir), b); });
  route('PUT', '/api/posts/values', async req => { const b = await readBody(req); return told(setValues(postDir(b.post), b.values)); });
  route('GET', '/api/posts/notes', (req, url) => { const q = url.searchParams; return notesOf(target({ post: q.get('post'), dir: q.get('dir'), style: q.get('style') })); });
  route('POST', '/api/posts/notes', async req => { const b = await readBody(req); return told(addNote(target(b), b)); });
  route('PUT', '/api/posts/note', async req => { const b = await readBody(req); return told(updateNote(target(b), b.id, b)); });
  route('POST', '/api/posts/cutout', async req => told(cutout(postDir((await readBody(req)).post))));
  route('POST', '/api/posts/remove', async req => told(removePost(postDir((await readBody(req)).post))));
  route('GET', '/api/posts/styles', (req, url) => listStyles(crewDirOf(url.searchParams.get('dir'))));
  route('POST', '/api/posts/styles', async req => { const b = await readBody(req); return newStyle(crewDirOf(b.dir), b); });
}
