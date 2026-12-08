// Brand posts: the live preview page of a style and the local PNG render (one browser at a time, no hub needed).
import fs from 'node:fs';
import path from 'node:path';
import { isInside, readJson, writeJson, now } from './util.js';
import { findBrowser } from './platform.js';
import { crews } from './crew.js';
import { FORMATS, readStyle } from './posts-styles.js';
import { brandOf } from './posts-brand.js';
import { readPost, postsRoot } from './posts.js';

const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
export const idOf = dir => path.basename(dir);
const fileIn = (root, rel) => { const f = path.join(root, rel); return isInside(f, root) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null; };

// a file a style page may load: inside its own folder, or the crew's brand folder (as "brand/...")
export function previewFile(crewDir, styleId, rel) {
  rel = String(rel ?? '');
  if (!ID.test(String(styleId)) || path.isAbsolute(rel) || rel.includes('\0') || rel.split(/[\\/]/).includes('..')) return null;
  if (/^brand[\\/]/.test(rel)) return fileIn(path.join(crewDir, 'brand'), rel.slice(6));
  return fileIn(path.join(crewDir, 'post-styles', styleId), rel || 'index.html');
}

// values for the page: the post's, else the style's defaults; carousel values are "<pageId>.<slot>" and the page gets its own
function windowPost(crewDir, st, { postDir, format, page } = {}) {
  const p = postDir ? readPost(postDir) : null, pg = st.pages ? (st.pages.find(x => x.id === page) || st.pages[0]) : null;
  const slots = {};
  for (const [k, s] of Object.entries(pg ? pg.slots : st.slots)) {
    const key = pg ? `${pg.id}.${k}` : k, v = p ? p.values?.[key] : s.default;
    slots[k] = s.kind === 'image' ? (v && String(v) === path.basename(String(v)) && postDir && fileIn(postDir, String(v)) ? 'photo/' + encodeURIComponent(v) + '?post=' + encodeURIComponent(postDir) : '') : String(v ?? '');
  }
  return { brand: brandOf(crewDir), slots, format: format || p?.format || st.formats[0], page: pg?.id };
}
// postReady is defined here: the render waits for __postReady
const inject = post => `<script>window.post=${JSON.stringify(post).replace(/</g, '\\u003c')};window.postReady=()=>{window.__postReady=true};</script>`;
export function pageHtml(crewDir, styleId, opts) {
  const st = readStyle(path.join(crewDir, 'post-styles', styleId)), html = fs.readFileSync(path.join(st.dir, 'index.html'), 'utf8'), tag = inject(windowPost(crewDir, st, opts));
  const m = html.match(/<head[^>]*>/i) || html.match(/<html[^>]*>/i) || html.match(/<!doctype[^>]*>/i);   // first in the page, never before the doctype
  return m ? html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length) : tag + html;
}

// one answer for a URL below the style: {code, type, body}; the hub route and the render both use it
export function serve(crewDir, styleId, rel, opts = {}) {
  try {
    rel = String(rel ?? '');
    if (rel === '' || rel === 'index.html') return { code: 200, type: TYPES['.html'], body: pageHtml(crewDir, styleId, opts) };
    const f = /^photo\//.test(rel) && opts.postDir ? fileIn(opts.postDir, rel.slice(6)) : previewFile(crewDir, styleId, rel);
    return f ? { code: 200, type: TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(f) } : { code: 404, type: 'text/plain', body: 'Not found' };
  } catch (e) { return { code: e.code >= 400 && e.code < 600 ? e.code : 500, type: 'text/plain', body: String(e.message || e) }; }
}

// live reload: a change inside the style folder tells open previews
const watchers = new Map();
export function watchStyle(crewDir, styleId, onChange) {
  const dir = path.join(crewDir, 'post-styles', styleId);
  if (watchers.has(dir) || !fs.existsSync(dir)) return;
  let t; try { watchers.set(dir, fs.watch(dir, { recursive: true, persistent: false }, () => { clearTimeout(t); t = setTimeout(() => onChange({ style: styleId }), 150); })); } catch { }
}

let chain = Promise.resolve();
const queued = fn => { const r = chain.then(fn); chain = r.catch(() => { }); return r; };
const postDirOf = d => { const r = path.resolve(String(d || '')); if (!r.startsWith(path.resolve(postsRoot()) + path.sep)) throw bad('Not a post folder.'); return r; };

// dirs: document.dir of each PNG's page ("rtl" for Arabic)
export const renderPost = (postDir, { formats, pages, timeout = 15000 } = {}) => queued(async () => {
  const post = readPost(postDir), crewDir = path.resolve(post.crew), st = readStyle(path.join(crewDir, 'post-styles', post.style));
  const fmts = (formats?.length ? formats : st.formats).map(f => { if (!st.formats.includes(f) || !FORMATS[f]) throw bad(`The style "${st.id}" has no ${f} format.`); return f; });
  const pgs = st.pages ? st.pages.map(p => p.id).filter(id => !pages?.length || pages.includes(id)) : [null];
  const exe = findBrowser().path; if (!exe) throw bad('No browser found to draw the post with (Edge or Chrome).');
  const { default: puppeteer } = await import('puppeteer-core');
  const files = [], dirs = [], browser = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--force-device-scale-factor=1', '--hide-scrollbars'] });
  try {
    for (const format of fmts) for (const page of pgs) {
      const [width, height] = FORMATS[format], tab = await browser.newPage();
      await tab.setViewport({ width, height, deviceScaleFactor: 1 });
      await tab.setRequestInterception(true);   // a fake origin answered from disk: no hub, no network
      tab.on('request', r => {
        try {   // a malformed URL (a bare %) must not become an unhandled rejection that kills the hub
          const u = new URL(r.url());
          if (u.origin !== 'http://post.test') return r.abort();
          const a = serve(crewDir, st.id, decodeURIComponent(u.pathname.slice(1)), { postDir, format, page });
          r.respond({ status: a.code, contentType: a.type, body: a.body });
        } catch { r.respond({ status: 404, contentType: 'text/plain', body: 'Not found' }).catch(() => { }); }
      });
      await tab.goto('http://post.test/index.html', { waitUntil: 'load' });
      try { await tab.waitForFunction('window.__postReady===true', { timeout }); }
      catch (e) { throw e.name === 'TimeoutError' ? bad('the style never said it was ready (postReady)') : e; }
      const file = path.join(postDir, format.replace(':', 'x') + (page ? '-' + page : '') + '.png');
      fs.writeFileSync(file, await tab.screenshot({ type: 'png' }));
      files.push(file); dirs.push(await tab.evaluate('document.documentElement.dir'));
      await tab.close();
    }
  } finally { await browser.close().catch(() => { }); }
  const p = readJson(path.join(postDir, 'post.json'), {}), at = now();
  p.renders = [...(p.renders || []).filter(r => !files.includes(r.file)), ...files.map(file => ({ file, at }))];
  writeJson(path.join(postDir, 'post.json'), p);
  return { files, dirs };
});

export function routes(route, readBody, onChange = () => { }) {
  route('GET', '/posts-live/:crew/:style/(?<rest>.*)', (req, url, g, res) => {
    const c = crews().find(x => idOf(x.dir) === g.crew); if (!c) throw bad('No such crew.', 404);
    if (!ID.test(g.style)) throw bad('No such style.', 404);
    const q = url.searchParams, opts = { format: q.get('format') || undefined, page: q.get('page') || undefined };
    if (q.get('post')) opts.postDir = postDirOf(q.get('post'));
    const rel = decodeURIComponent(g.rest), a = serve(path.resolve(c.dir), g.style, rel, opts);
    if (a.code === 200 && !rel) watchStyle(path.resolve(c.dir), g.style, ev => onChange('posts-live-changed', ev));
    res.writeHead(a.code, { 'Content-Type': a.type, 'Cache-Control': 'no-store' }); res.end(a.body);
  });
  route('POST', '/api/posts/render', async req => {
    const { dirs = [], formats, pages } = await readBody(req), results = [];
    for (const d of Array.isArray(dirs) ? dirs : []) {
      try { results.push({ dir: d, ...await renderPost(postDirOf(d), { formats, pages }) }); } catch (e) { results.push({ dir: d, error: e.message }); }
    }
    onChange('posts', { rendered: results.map(r => r.dir) });
    return { results };
  });
}
