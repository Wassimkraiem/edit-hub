// Brand posts page: brand form, post styles, photos to posts, text slots, live preview with notes, PNG render.
// Server side: server/posts*.js. The preview is the style's own page (/posts-live/...), scaled to fit; nothing here renders by itself.
import { h, api, toast, onHubEvent } from './app.js';
import { sendToDirector } from './agent.js';

const SIZE = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920] };
const STARTERS = ['product-hero', 'product-story', 'info-carousel'];
const COLORS = [['background', 'Background'], ['text', 'Text'], ['accent', 'Accent'], ['highlight', 'Highlight']];
const slug = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const sepOf = d => String(d).includes('\\') ? '\\' : '/';   // the folder's own separator (a Windows path or a Unix one)
const base = p => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop();
const b64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Could not read ' + f.name)); r.readAsDataURL(f); });
const slotList = st => [...Object.entries(st.slots || {}).map(([k, s]) => [k, s]), ...(st.pages || []).flatMap(p => Object.entries(p.slots).map(([k, s]) => [`${p.id}.${k}`, { ...s, label: `${p.label}: ${s.label || k}` }]))];

export async function postsPage(page, crewArg, styleArg = '') {
  page.classList.add('po');
  const crews = (await api('/api/crews').catch(() => [])).filter(c => !c.head);
  if (!crews.length) { page.append(h('div', { class: 'empty' }, 'No crew folder yet. Make a crew on the Crew page, then come back to make brand posts.')); return; }
  const crew = crews.find(c => base(c.dir) === crewArg) || crews.find(c => c.active) || crews[0], crewId = base(crew.dir);
  const raw = new URLSearchParams(location.hash.split('?')[1] || '');
  const S = { brand: null, styles: [], posts: [], style: null, post: null, format: null, pageId: null, notes: [], noteOn: 'post', pending: null, picked: new Set(), cut: false, nonce: Date.now() };
  const sty = () => S.styles.find(s => s.id === S.style);
  const post = () => S.posts.find(p => p.dir === S.post);
  const mine = () => S.posts.filter(p => p.style === S.style);
  const live = (rel = '', q = {}) => `/posts-live/${encodeURIComponent(crewId)}/${encodeURIComponent(S.style)}/${rel}?${new URLSearchParams(q)}`;
  const go = (style, extra = '') => { location.hash = `#/posts/${encodeURIComponent(crewId)}${style ? '/' + encodeURIComponent(style) : ''}${extra}`; };

  const head = h('div', { class: 'row po-head' }, h('h1', {}, 'Posts'),
    h('select', { 'aria-label': 'Brand', onchange: e => { location.hash = '#/posts/' + encodeURIComponent(e.target.value); } }, crews.map(c => h('option', { value: base(c.dir), selected: c === crew }, c.name))));
  const brandEl = h('section', { class: 'panel po-brand' }), stylesEl = h('section', { class: 'po-styles' });
  const leftEl = h('div', { class: 'po-left' }), rightEl = h('div', { class: 'po-right' });
  page.append(head, brandEl, stylesEl, h('div', { class: 'po-cols' }, leftEl, rightEl));

  async function load(keep) {
    [S.brand, S.styles, S.posts] = await Promise.all([api('/api/posts/brand?dir=' + encodeURIComponent(crew.dir)), api('/api/posts/styles?dir=' + encodeURIComponent(crew.dir)), api('/api/posts?dir=' + encodeURIComponent(crew.dir))]);
    const ok = S.styles.filter(s => !s.error);
    if (!keep || !sty()) S.style = (ok.find(s => s.id === styleArg.split('?')[0]) || ok[0])?.id || null;
    if (!mine().some(p => p.dir === S.post)) S.post = (mine().find(p => p.dir === raw.get('post')) || mine()[0])?.dir || null;
    const st = sty(), fmts = st?.formats || [];
    if (!fmts.includes(S.format)) S.format = fmts.includes(raw.get('format')) ? raw.get('format') : post()?.format && fmts.includes(post().format) ? post().format : fmts[0] || null;
    if (!st?.pages?.some(p => p.id === S.pageId)) S.pageId = st?.pages ? (st.pages.find(p => p.id === raw.get('page')) || st.pages[0]).id : null;
    for (const d of [...S.picked]) if (!S.posts.some(p => p.dir === d)) S.picked.delete(d);
  }
  const loadNotes = async () => {
    const t = S.noteOn === 'post' && S.post ? 'post=' + encodeURIComponent(S.post) : S.style ? `dir=${encodeURIComponent(crew.dir)}&style=${encodeURIComponent(S.style)}` : null;
    S.notes = t ? await api('/api/posts/notes?' + t).catch(() => []) : [];
  };
  const noteBody = () => S.noteOn === 'post' && S.post ? { post: S.post } : { dir: crew.dir, style: S.style };

  // ---- brand: the form opens by itself while the brand is missing something
  function drawBrand() {
    const b = S.brand, f = {};
    const field = (label, el, hint) => h('label', { class: 'po-f' }, h('span', {}, label), el, hint ? h('small', { class: 'dim' }, hint) : null);
    const txt = (k, v, ph) => (f[k] = h('input', { type: 'text', value: v || '', placeholder: ph || '' }));
    const file = k => (f[k] = h('input', { type: 'file', accept: k.startsWith('font') ? '.woff2,.woff,.ttf,.otf' : '.png,.jpg,.jpeg,.webp,.svg' }));
    const save = async e => {
      e.target.disabled = true;
      try {
        for (const [k, kind] of [['logo', 'logo'], ['logoLight', 'logo-light'], ['fontHeading', 'font'], ['fontBody', 'font']]) {
          const x = f[k].files[0]; if (x) await api('/api/posts/brand/file', { method: 'POST', body: { dir: crew.dir, kind, name: x.name, dataBase64: await b64(x) } });
        }
        const fonts = {}; for (const [k, key] of [['fontHeading', 'heading'], ['fontBody', 'body']]) fonts[key] = { family: f[key + 'Family'].value, ...(f[k].files[0] ? { file: f[k].files[0].name } : {}) };
        S.brand = await api('/api/posts/brand', { method: 'PUT', body: { dir: crew.dir, name: f.name.value, handle: f.handle.value, colors: Object.fromEntries(COLORS.map(([k]) => [k, f['c' + k].value.trim()])), fonts } });
        toast('Brand saved'); drawBrand(); drawAll();
      } catch (er) { toast(er.message, true); } finally { e.target.disabled = false; }
    };
    const miss = b.missing.map(m => ({ logo: 'No logo in the brand yet: posts render without one until you add it.', colors: 'No brand colours yet.', fonts: 'No brand fonts yet.' }[m]));
    brandEl.replaceChildren(h('details', { open: miss.length > 0 },
      h('summary', {}, h('strong', {}, 'Brand'), ' ', h('span', { class: 'sub' }, b.name || base(crew.dir))),
      miss.map(m => h('p', { class: 'po-warn' }, m)),
      h('div', { class: 'po-form' },
        field('Brand name', txt('name', b.name)), field('Handle', txt('handle', b.handle, '@yourbrand')),
        ...COLORS.map(([k, l]) => field(l + ' colour', txt('c' + k, b.colors[k], '#rrggbb'))),
        field('Heading font', txt('headingFamily', b.fonts.heading.family, 'Family name'), b.fonts.heading.file), field('', file('fontHeading')),
        field('Body font', txt('bodyFamily', b.fonts.body.family, 'Family name'), b.fonts.body.file), field('', file('fontBody')),
        field('Logo', file('logo'), b.logo.main), field('Light logo (for dark backgrounds)', file('logoLight'), b.logo.light)),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', onclick: save }, 'Save brand'))));
  }

  // ---- styles
  function drawStyles() {
    const name = h('input', { type: 'text', placeholder: 'Style name, e.g. Summer sale' }), look = h('textarea', { rows: 3, placeholder: 'What should it look like? (mood, layout, what goes where)' });
    const from = h('select', {}, [...STARTERS, ...S.styles.filter(s => !s.error && !STARTERS.includes(s.id)).map(s => s.id)].map(id => h('option', { value: id }, id)));
    const form = h('div', { class: 'panel po-new', hidden: true }, h('div', { class: 'po-form' }, h('label', { class: 'po-f' }, h('span', {}, 'Name'), name), h('label', { class: 'po-f' }, h('span', {}, 'Start from'), from)), look,
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', onclick: async e => {
        const id = slug(name.value); if (!id) return toast('Give the style a name.', true);
        e.target.disabled = true;
        try {
          const st = await api('/api/posts/styles', { method: 'POST', body: { dir: crew.dir, id, from: from.value } });
          const msg = `[Edit Hub new post style] Make the post style "${id}" for crew "${crewId}".\nCrew folder: ${crew.dir}\nStyle folder: ${st.dir} (a copy of the starter "${from.value}": edit style.json and index.html there)\nThe contract (slots, brand files, postReady, right-to-left): templates/post-styles/README.md in the Edit Hub folder.\nBrand: ${crew.dir}${sepOf(crew.dir)}brand${sepOf(crew.dir)}brand.json and the logo and fonts beside it${S.brand.missing.length ? ` (still missing: ${S.brand.missing.join(', ')})` : ''}.\nWhat it should look like: ${look.value.trim() || '(no words; use the brand and the starter\'s idea)'}\nWhen it is ready, open it with hub_post_live (crew "${crewId}", style "${id}"), then wait for my notes. Do not render.`;
          await sendToDirector(msg).then(toast, er => toast('The style was made, but the Director could not take the message: ' + er.message, true));
          go(id);
        } catch (er) { toast(er.message, true); } finally { e.target.disabled = false; }
      } }, 'Create and ask the agent'), h('span', { class: 'sub' }, 'Copies the starter, then the agent shapes it.')));
    stylesEl.replaceChildren(...[h('div', { class: 'row' }, h('h2', {}, 'Styles'),
      S.styles.map(s => h('button', { type: 'button', class: 'po-chip' + (s.id === S.style ? ' on' : ''), title: s.error || s.desc || '', disabled: !!s.error, onclick: () => go(s.id) }, s.id, s.error ? ' (broken)' : '')),
      h('button', { type: 'button', onclick: () => { form.hidden = !form.hidden; } }, '+ New post style')), form,
      !S.styles.length ? h('p', { class: 'sub' }, 'No post style yet. Make one from a starter: the agent will adapt it to your brand.') : null].filter(Boolean));
  }

  // ---- photos and rows
  async function addPhotos(files) {
    const ok = [...files].filter(f => { const good = /\.(png|jpe?g|webp)$/i.test(f.name) && f.size <= 25 * 1024 * 1024; if (!good) toast(`${f.name}: use png, jpg, jpeg or webp up to 25 MB.`, true); return good; });
    if (!ok.length || !S.style) return;
    const made = [];   // one request per photo: a body of many photos would pass the hub's 50 MB limit
    for (const f of ok) {
      try { made.push(...await api('/api/posts', { method: 'POST', body: { dir: crew.dir, style: S.style, format: S.format, photos: [{ name: f.name, dataBase64: await b64(f) }] } })); }
      catch (e) { toast(`${f.name}: ${e.message}`, true); }
    }
    if (!made.length) return;
    try { await load(true); S.post = made[0].dir; await loadNotes(); drawAll(); toast(`${made.length} post${made.length > 1 ? 's' : ''} added`); } catch (e) { toast(e.message, true); }
  }
  function drawLeft() {
    const st = sty(); leftEl.replaceChildren();
    if (!st) return;
    const pick = h('input', { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp', hidden: true, onchange: e => { addPhotos(e.target.files); e.target.value = ''; } });
    const drop = h('div', { class: 'po-drop', tabindex: 0, role: 'button', 'aria-label': 'Add photos', onclick: () => pick.click(),
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') pick.click(); },
      ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: e => { e.preventDefault(); drop.classList.remove('over'); addPhotos(e.dataTransfer.files); } }, 'Drop product photos here, or click to choose (several at once). One post per photo.', pick);
    const ask = h('input', { type: 'text', dir: 'auto', placeholder: 'Tell the agent what to write (price, tone, language)', 'aria-label': 'Note for the agent' });
    const rows = mine(), sel = rows.filter(p => S.picked.has(p.dir)), target = sel.length ? sel : rows;
    leftEl.append(...[h('h2', {}, `Posts in "${st.name}"`), drop,
      rows.length ? h('div', { class: 'row po-bar' },
        h('button', { class: 'primary', type: 'button', disabled: !sel.length, onclick: renderSel }, `Render selected (${sel.length})`),
        h('button', { type: 'button', onclick: () => { for (const p of rows) S.picked.add(p.dir); drawLeft(); } }, 'Select all'),
        h('button', { class: 'ghost', type: 'button', disabled: !sel.length, onclick: () => { S.picked.clear(); drawLeft(); } }, 'None')) : h('p', { class: 'sub' }, 'No posts yet.'),
      rows.map(rowEl),
      rows.length ? h('div', { class: 'row po-ask' }, ask, h('button', { type: 'button', onclick: async () => {
        const slots = slotList(st).filter(([, s]) => s.kind === 'text').map(([k, s]) => `- ${k}${s.label ? ' (' + s.label + ')' : ''}${s.max ? ', max ' + s.max + ' characters' : ''}`).join('\n');
        try { toast(await sendToDirector(`[Edit Hub post text] Write the text for these posts (style "${st.id}", crew "${crewId}"). Fill them with hub_post_fill; keep to the maximum lengths; do not render.\nSlots:\n${slots}\nPosts:\n${target.map(p => '- ' + p.dir).join('\n')}\nMy note: ${ask.value.trim() || '(none: look at each photo and write it in the brand\'s voice)'}`)); } catch (e) { toast(e.message, true); }
      } }, `Ask the agent to fill ${sel.length ? 'the selected' : 'all'}`)) : null].flat(Infinity).filter(Boolean));
  }
  function rowEl(p) {
    const st = sty(), img = Object.entries(st.slots || {}).find(([, s]) => s.kind === 'image')?.[0] || 'photo';
    const photo = p.values?.[img], fields = slotList(st).filter(([, s]) => s.kind === 'text');
    const save = async (k, inp, cnt) => {
      if (inp.value === (p.values?.[k] ?? '')) return;
      try { const r = await api('/api/posts/values', { method: 'PUT', body: { post: p.dir, values: { [k]: inp.value } } }); p.values = r.values; if (inp.value !== r.values[k]) inp.value = r.values[k]; cnt.textContent = `${inp.value.length}/${inp.dataset.max}`; if (p.dir === S.post) reloadPreview(); }
      catch (e) { toast(e.message, true); }
    };
    const el = h('div', { class: 'po-row' + (p.dir === S.post ? ' on' : '') },
      h('div', { class: 'po-rowhead' },
        h('input', { type: 'checkbox', checked: S.picked.has(p.dir), 'aria-label': 'Select ' + base(p.dir), onchange: e => { e.target.checked ? S.picked.add(p.dir) : S.picked.delete(p.dir); drawLeft(); } }),
        photo ? h('img', { class: 'po-thumb', alt: '', src: live('photo/' + encodeURIComponent(photo), { post: p.dir }) }) : null,
        h('button', { type: 'button', class: 'ghost po-name', title: p.dir, onclick: async () => { S.post = p.dir; if (st.formats.includes(p.format)) S.format = p.format; await loadNotes(); drawAll(); } }, base(p.dir)),
        h('span', { class: 'spacer' }),
        S.cut ? h('button', { type: 'button', class: 'ghost', title: 'Cut the product out of its background (runs on this computer; the original photo stays)', onclick: async e => {
          e.target.disabled = true; toast('Removing the background…');
          try { await api('/api/posts/cutout', { method: 'POST', body: { post: p.dir } }); await load(true); drawAll(); toast('Background removed'); } catch (er) { toast(er.message, true); e.target.disabled = false; }
        } }, 'Remove background') : null,
        h('button', { type: 'button', class: 'ghost', title: 'Open this post\'s folder', onclick: () => api('/api/open', { method: 'POST', body: { path: p.dir, how: 'folder' } }).catch(e => toast(e.message, true)) }, 'Show in folder'),
        h('button', { type: 'button', class: 'ghost danger', onclick: async () => {
          if (!confirm(`Move "${base(p.dir)}" and its pictures to the Trash?`)) return;
          try { await api('/api/posts/remove', { method: 'POST', body: { post: p.dir } }); await load(true); await loadNotes(); drawAll(); toast('Moved to the Trash'); } catch (e) { toast(e.message, true); }
        } }, 'Remove')),
      fields.map(([k, s]) => {
        const max = s.max || 500, cnt = h('span', { class: 'po-count' }, `${(p.values?.[k] ?? '').length}/${max}`);
        const inp = h(max > 60 ? 'textarea' : 'input', { type: max > 60 ? null : 'text', rows: 2, dir: 'auto', 'data-max': max, value: p.values?.[k] ?? '', 'aria-label': s.label || k });
        let t; inp.addEventListener('input', () => { cnt.textContent = `${inp.value.length}/${max}`; cnt.classList.toggle('over', inp.value.length > max); clearTimeout(t); t = setTimeout(() => save(k, inp, cnt), 600); });
        inp.addEventListener('blur', () => { clearTimeout(t); save(k, inp, cnt); });
        if (inp.tagName === 'INPUT') inp.value = p.values?.[k] ?? '';
        return h('label', { class: 'po-f' }, h('span', {}, s.label || k, cnt), inp);
      }),
      (p.renders || []).length ? h('div', { class: 'po-renders' }, p.renders.map(r => h('a', { href: live('photo/' + encodeURIComponent(base(r.file)), { post: p.dir, t: r.at }), target: '_blank', rel: 'noopener', title: base(r.file) },
        h('img', { alt: base(r.file), src: live('photo/' + encodeURIComponent(base(r.file)), { post: p.dir, t: r.at }) })))) : null);
    return el;
  }
  async function renderSel(e) {
    e.target.disabled = true; toast('Rendering…');
    try {
      const { results } = await api('/api/posts/render', { method: 'POST', body: { dirs: [...S.picked] } });
      for (const r of results) r.error ? toast(`${base(r.dir)}: ${r.error}`, true) : toast(`${base(r.dir)}: ${(r.files || []).map(base).join(', ')}`);
      await load(true); drawLeft();
    } catch (er) { toast(er.message, true); drawLeft(); }
  }

  // ---- preview and notes
  let frame = null;
  const reloadPreview = () => { if (frame?.isConnected) frame.src = frame.src; };
  function drawRight() {
    const st = sty(), p = post(); rightEl.replaceChildren();
    if (!st) return;
    const [W, H] = SIZE[S.format] || SIZE['1:1'], avail = Math.min(rightEl.clientWidth || 520, 560), sc = Math.min(avail / W, (innerHeight * 0.7) / H);
    const q = { format: S.format, ...(p ? { post: p.dir } : {}), ...(S.pageId ? { page: S.pageId } : {}) };
    frame = h('iframe', { class: 'po-frame', title: 'Post preview', src: live('', q), style: { width: W + 'px', height: H + 'px', transform: `scale(${sc})` } });
    const dots = S.notes.filter(n => !n.page || n.page === S.pageId).map(n => h('span', { class: 'po-dot ' + String(n.status), title: n.text, style: { left: n.x * 100 + '%', top: n.y * 100 + '%' } }, n.id));
    const stage = h('div', { class: 'po-stage', style: { width: W * sc + 'px', height: H * sc + 'px' } }, frame,
      h('div', { class: 'po-click', title: 'Click to leave a note here', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); S.pending = { x: +((e.clientX - r.left) / r.width).toFixed(3), y: +((e.clientY - r.top) / r.height).toFixed(3) }; drawRight(); } }),
      ...dots, S.pending ? h('span', { class: 'po-dot new', style: { left: S.pending.x * 100 + '%', top: S.pending.y * 100 + '%' } }, '+') : null);
    const tabs = h('div', { class: 'row' }, st.formats.map(f => h('button', { type: 'button', class: 'po-chip' + (f === S.format ? ' on' : ''), onclick: () => { S.format = f; S.pending = null; drawRight(); } }, f)),
      st.pages ? [h('span', { class: 'spacer' }), st.pages.map(g => h('button', { type: 'button', class: 'po-chip' + (g.id === S.pageId ? ' on' : ''), onclick: () => { S.pageId = g.id; S.pending = null; drawRight(); } }, g.label))] : null);
    const open = S.notes.filter(n => n.status === 'open' || n.status === 'reopened');
    const text = h('textarea', { rows: 2, dir: 'auto', placeholder: 'What should change here?', 'aria-label': 'Note text' });
    const composer = S.pending ? h('div', { class: 'po-compose' }, text, h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!text.value.trim()) return;
        try { await api('/api/posts/notes', { method: 'POST', body: { ...noteBody(), ...S.pending, text: text.value, page: S.pageId } }); S.pending = null; await loadNotes(); drawRight(); } catch (e) { toast(e.message, true); }
      } }, 'Add note'), h('button', { type: 'button', onclick: () => { S.pending = null; drawRight(); } }, 'Cancel'))) : h('p', { class: 'sub' }, 'Click the picture to leave a note on that spot.');
    const where = h('select', { 'aria-label': 'Notes on', onchange: async e => { S.noteOn = e.target.value; S.pending = null; await loadNotes(); drawRight(); } },
      h('option', { value: 'post', selected: S.noteOn === 'post', disabled: !p }, 'Notes on this post'), h('option', { value: 'style', selected: S.noteOn === 'style' || !p }, `Notes on the style "${st.name}"`));
    const target = S.noteOn === 'post' && p ? `the post ${p.dir}` : `the style "${st.id}"`;
    const scene = h('input', { type: 'text', dir: 'auto', placeholder: 'Describe the scene or image you want', 'aria-label': 'Scene description' });
    const lastPng = p?.renders?.[p.renders.length - 1]?.file;
    const ai = async (msg, need) => { if (need) return toast(need, true); try { toast(await sendToDirector(msg)); } catch (e) { toast(e.message, true); } };
    rightEl.append(h('h2', {}, 'Preview'), tabs, stage, composer,
      h('div', { class: 'row' }, where, h('span', { class: 'spacer' }), h('button', { class: 'primary', type: 'button', disabled: !open.length, onclick: () => ai(
        `[Edit Hub post notes] ${open.length} note${open.length > 1 ? 's' : ''} on ${target} (crew "${crewId}", style "${st.id}").\nRead them with hub_post_notes (crew "${crewId}", style "${st.id}"${S.noteOn === 'post' && p ? `, post "${p.dir}"` : ''}), fix the style code (the open preview reloads itself), then hub_post_note_update each one (fixed + a short reply). Do not render unless I ask.\n${open.map(n => `#${n.id}${n.page ? ' page ' + n.page : ''} at ${Math.round(n.x * 100)}%/${Math.round(n.y * 100)}%: ${n.text}`).join('\n')}`) }, `Send to agent (${open.length})`)),
      h('ul', { class: 'po-notes' }, S.notes.map(n => h('li', {}, h('span', { class: 'pill ' + n.status }, n.status), ' ', h('strong', {}, '#' + n.id), n.page ? ` (${n.page})` : '', ' ', h('span', { dir: 'auto' }, n.text), n.reply ? h('div', { class: 'sub' }, 'Agent: ' + n.reply) : null))),
      h('h2', {}, 'AI picture'), scene,
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => ai(`[Edit Hub post scene] Make one picture for the post style "${st.id}" (crew "${crewId}") with the image tool I have connected: ${scene.value.trim()}\nSave it in the style's assets/ folder (${st.dir}${sepOf(st.dir)}assets), use it in the template, then open it with hub_post_live and wait for my notes. Do not render.`, scene.value.trim() ? '' : 'Describe the scene first.') }, 'AI scene for this style'),
        h('button', { type: 'button', onclick: () => ai(`[Edit Hub post image] Make a full AI image for this post as a Thumbnail Studio variant, with the rendered post as the reference picture: ${lastPng}\nPost: ${p?.dir}. Use hub_thumb_brief, then hub_thumb_variant. What I want: ${scene.value.trim() || '(keep the layout and brand, make it more striking)'}`, !p ? 'Pick a post first.' : !lastPng ? 'Render this post first: the picture is the reference.' : '') }, 'Full AI image')));
  }

  const drawAll = () => { drawBrand(); drawStyles(); drawLeft(); drawRight(); };
  await load(false); await loadNotes(); drawAll();
  api('/api/requirements').then(r => { S.cut = !!r.items.find(i => i.id === 'cutout')?.ok; if (S.cut && page.isConnected) drawLeft(); }).catch(() => { });   // slow check: the button appears when it answers
  const offLive = onHubEvent('posts-live-changed', d => { if (!d || d.style === S.style) reloadPreview(); });
  // a change from elsewhere (the agent, another window): rows, notes and preview reload; the brand form (maybe half edited) stays
  const typing = () => page.contains(document.activeElement) && document.activeElement.matches('input, textarea');
  const refresh = async () => {
    if (typing()) { document.activeElement.addEventListener('blur', refresh, { once: true }); return; }
    try { await load(true); await loadNotes(); drawStyles(); drawLeft(); drawRight(); } catch { }
  };
  const offPosts = onHubEvent('posts', refresh);
  return () => { offLive(); offPosts(); };
}
