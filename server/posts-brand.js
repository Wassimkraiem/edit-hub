// Brand values for brand posts: <crew>/brand/brand.json (colours, fonts, logo, handle...) plus the logo and font files beside it.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './util.js';
import { crews } from './crew.js';

const bad = m => Object.assign(new Error(m), { code: 400 });
const txt = (v, max) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const HEX = /^#[0-9a-f]{6}$/i, MAX = 10 * 1024 * 1024;
const EXT = { logo: ['.png', '.jpg', '.jpeg', '.webp', '.svg'], font: ['.woff2', '.woff', '.ttf', '.otf'] };
const brandDir = dir => path.join(dir, 'brand');

export function brandOf(dir) {
  const j = readJson(path.join(brandDir(dir), 'brand.json'), {}) || {}, c = j.colors || {}, f = j.fonts || {}, l = j.logo || {};
  const font = x => ({ family: txt(x?.family, 80), ...(x?.file ? { file: String(x.file) } : {}) });
  const b = {
    name: txt(j.name, 80),
    colors: { background: c.background || '', text: c.text || '', accent: c.accent || '', highlight: c.highlight || '', extra: Array.isArray(c.extra) ? c.extra : [] },
    fonts: { heading: font(f.heading), body: font(f.body) },
    logo: { ...(l.main ? { main: String(l.main) } : {}), ...(l.light ? { light: String(l.light) } : {}) },
    handle: txt(j.handle, 60), website: txt(j.website, 120), cta: txt(j.cta, 120), missing: [],
  };
  if (!b.logo.main && !b.logo.light) b.missing.push('logo');
  if (!b.colors.background && !b.colors.text && !b.colors.accent) b.missing.push('colors');
  if (!b.fonts.heading.family && !b.fonts.body.family) b.missing.push('fonts');
  return b;
}

// soft = a name saved earlier (not in this request): a file that is gone is dropped, not an error
const plain = (n, where, dir, soft) => {
  if (!n) return undefined;
  if (n !== path.basename(String(n)) || /[\/]/.test(n)) throw bad(`"${n}" must be a plain file name.`);
  if (!fs.existsSync(path.join(dir, where, n))) { if (soft) return undefined; throw bad(`"${n}" is not in the brand folder; upload it first.`); }
  return n;
};
const color = v => { if (!v) return ''; if (!HEX.test(v)) throw bad(`A colour must be #rrggbb: ${v}`); return v; };

// a partial body is fine: what it leaves out keeps its saved value
export function saveBrand(dir, body = {}) {
  const cur = brandOf(dir), c = { ...cur.colors, ...body.colors }, f = body.fonts || {}, l = { ...cur.logo, ...body.logo };
  const font = (x, old) => { const o = { ...old, ...x }; return { family: txt(o.family, 80), ...(plain(o.file, 'brand/fonts', dir, !x?.file) ? { file: o.file } : {}) }; };
  const out = {
    name: txt(body.name ?? cur.name, 80),
    colors: { background: color(c.background), text: color(c.text), accent: color(c.accent), highlight: color(c.highlight), extra: (c.extra || []).map(color).filter(Boolean).slice(0, 6) },
    fonts: { heading: font(f.heading, cur.fonts.heading), body: font(f.body, cur.fonts.body) },
    logo: { ...(plain(l.main, 'brand', dir, !body.logo?.main) ? { main: l.main } : {}), ...(plain(l.light, 'brand', dir, !body.logo?.light) ? { light: l.light } : {}) },
    handle: txt(body.handle ?? cur.handle, 60), website: txt(body.website ?? cur.website, 120), cta: txt(body.cta ?? cur.cta, 120),
  };
  fs.mkdirSync(brandDir(dir), { recursive: true });
  fs.writeFileSync(path.join(brandDir(dir), 'brand.json'), JSON.stringify(out, null, 2) + '\n');
  return brandOf(dir);
}

export function saveBrandFile(dir, { kind, name, dataBase64 } = {}) {
  const font = kind === 'font';
  if (!font && kind !== 'logo' && kind !== 'logo-light') throw bad('kind must be logo, logo-light or font.');
  const ext = path.extname(String(name || '')).toLowerCase(), ok = EXT[font ? 'font' : 'logo'];
  if (!ok.includes(ext) || String(name) !== path.basename(String(name))) throw bad(`Use a plain file name ending in ${ok.map(e => e.slice(1)).join(', ')}.`);
  const data = Buffer.from(String(dataBase64 || ''), 'base64');
  if (!data.length) throw bad('The file is empty.');
  if (data.length > MAX) throw bad('The file is over 10 MB.');
  const where = font ? path.join(brandDir(dir), 'fonts') : brandDir(dir);
  fs.mkdirSync(where, { recursive: true });
  fs.writeFileSync(path.join(where, name), data);
  if (!font) saveBrand(dir, { logo: { [kind === 'logo' ? 'main' : 'light']: name } });   // a logo upload also becomes the brand's logo
  return { file: name };
}

// a crew folder from the browser must be one of the known crews: nothing else may get brand/, post-styles/ or notes written into it
export const crewDirOf = d => { const r = typeof d === 'string' && d ? path.resolve(d) : '', c = crews().find(x => path.resolve(x.dir).toLowerCase() === r.toLowerCase()); if (!c) throw bad('No such crew folder.'); return path.resolve(c.dir); };
export function routes(route, readBody) {
  route('GET', '/api/posts/brand', (req, url) => brandOf(crewDirOf(url.searchParams.get('dir'))));
  route('PUT', '/api/posts/brand', async req => { const b = await readBody(req); return saveBrand(crewDirOf(b.dir), b); });
  route('POST', '/api/posts/brand/file', async req => { const b = await readBody(req); return saveBrandFile(crewDirOf(b.dir), b); });
}
