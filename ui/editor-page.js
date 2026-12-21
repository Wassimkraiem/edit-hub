// The Edit page (#/editor/<project id>[/<file>]): the one place where a film is watched, fixed by hand and noted.
//   no <file>    the film itself, played from its code; with a timeline.json its clips are edited on tracks, like CapCut
//   <file>       a rendered version (MP4): watch, note, remove or mute a part (each makes a new version)
//   ~cut         the rough cut of the raw recordings, before anything is built (ui/roughcut-page.js)
// Clips go to timeline.json (server/timeline.js), levels, noise and added sounds to tweaks.json (server/tweaks.js,
// sound.js), captions to the film's captions file; Edit Hub then rebuilds the sound. Recordings are never written.
// The pure clip edits are in timeline-edit.js, notes and drawing in editor-notes.js.
import { h, api, toast, confirmBox, onHubEvent, TC } from './app.js';
import { agentName, sendToAgent } from './agent.js';
import { createLiveSource } from './review/live.js';
import { createLibrary } from './review/library.js';
import { createRenderButton } from './review/renderbtn.js';
import { newClip } from './review/soundedit.js';
import { clipLen as soundLen } from './review/tracks.js';
import { createNotes } from './editor-notes.js';
import { handOver } from './handover.js';
import { roughcutPage } from './roughcut-page.js';
import { isRec, speedOf, clipLen, end, splitClip, trimClip, setSpeed, removeClips, removeRange, freeTrack, cutPoints, packLanes, settle } from './timeline-edit.js';

const LEFT = 92, RY = 26, SNAP_PX = 8;
const COLS = ['oklch(62% 0.09 230)', 'oklch(58% 0.12 300)', 'oklch(60% 0.11 160)', 'oklch(62% 0.12 60)', 'oklch(60% 0.12 10)'];
const fmt = t => TC(Math.max(0, t)), hue = s => { let n = 0; for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) % 360; return `oklch(56% 0.13 ${n})`; };
const r3 = x => +x.toFixed(3), pct = x => Math.round(x * 100) + '%';
const TEXTS = [
  ['Title', { text: 'Your title', size: 0.07, y: 0.22, move: 'pop' }], ['Subtitle', { text: 'A line under it', size: 0.035, y: 0.32 }],
  ['Label', { text: 'Label', size: 0.035, y: 0.5, box: true, move: 'slide' }], ['Yellow', { text: 'Look at this', size: 0.055, y: 0.3, color: '#ffd400', move: 'pop' }],
  ['Bottom line', { text: 'Follow for more', size: 0.04, y: 0.82, box: true }], ['Big number', { text: '10x', size: 0.16, y: 0.4, color: '#5aa9ff', move: 'pop' }],
];
const PARTS = { vo: 'Voice', music: 'Music', sfx: 'Sound effects', all: 'Whole sound' };
const isRange = e => String(e.shot).startsWith('duck:range');

export async function editorPage(page, id, file) {
  const none = () => ({ none: true });
  const [proj, first, li, rc] = await Promise.all([api(`/api/project/${id}?lite=1`), api(`/api/project/${id}/timeline`).catch(none), api(`/api/project/${id}/live`).catch(() => ({ ok: false })), api(`/api/project/${id}/roughcut`).catch(none)]);
  const outs = proj.outputs || [], goto = f => { location.hash = `#/editor/${id}` + (f ? '/' + encodeURIComponent(f) : ''); };
  if (file === '~live') file = undefined;
  const strip = document.querySelector('.app').classList; strip.add('app-editor');   // the menu becomes a thin strip
  const out = file && file !== '~cut' ? outs.find(o => o.rel === file) : !li.ok ? outs.find(o => o.rel === proj.latest) || outs[0] : null;
  // nothing built yet: the film is its rough cut
  if (file === '~cut' || (!out && !li.ok && !rc.none)) { const leave = await roughcutPage(page, id, { built: li.ok || outs.length > 0 }); return () => { strip.remove('app-editor'); leave?.(); }; }
  page.style.cssText = 'padding:0;max-width:none';
  if (!out && !li.ok) { page.append(h('div', { class: 'empty' }, `"${proj.title}" has nothing to edit yet. ${li.reason || ''} Ask ${agentName()} to make the rough cut or the film.`)); return () => strip.remove('app-editor'); }

  const live = !out, hasTl = live && !first.none, fps = (live ? first.timeline?.fps || li.fps : out.fps || proj.render?.fps) || 30;
  let alive = true; const offs = [() => strip.remove('app-editor')], listen = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };

  // ---------- what is edited
  const S = first.sources || {}, srcIds = Object.keys(S);
  srcIds.forEach((k, i) => { S[k].col = COLS[i % COLS.length]; S[k].words = (S[k].words || []).map(([s, e, w]) => ({ s: +s, e: +e, w })); });
  let rev = first.rev, tl = first.timeline || { tracks: {} }, caps = first.captions || null, sounds = [], levels = [], noise = 0, info = { mode: 'none', channels: [] };
  let sel = new Set(), part = null, names = { sources: [], anims: {}, transitions: [] };
  const lists = () => Object.entries(tl.tracks).filter(([, l]) => Array.isArray(l));
  const all = () => lists().flatMap(([, l]) => l), byId = cid => all().find(c => c.id === cid), trackOf = c => lists().find(([, l]) => l.includes(c))?.[0];
  const total = () => hasTl ? Math.max(0.1, ...all().map(end)) : live ? li.dur : out.dur || src.duration || 1;
  const newId = (p, also = []) => { const ids = new Set([...all().map(c => c.id), ...also]); let i = 1; while (ids.has(p + i)) i++; return p + i; };
  const splitId = (c, also) => newId(c.id.replace(/\d+$/, '') || 'c', also);
  const partner = c => c?.link ? byId(c.link) : null, sound = cid => sounds.find(s => s.id === cid), sLen = s => soundLen(s, total());
  const sortTracks = () => { for (const [, l] of lists()) l.sort((a, b) => a.at - b.at); };

  // ---------- undo: one list for everything changed by hand. A step is a copy of the whole edit, or a pair of functions
  // (a drawing on a note)
  let past = [], future = [], saved = null;
  const state = () => JSON.stringify({ tl, caps, sounds, levels, noise });
  const snap = () => { past.push(state()); if (past.length > 200) past.shift(); future = []; };
  const pushUndo = (undo, redo) => { past.push({ undo, redo }); future = []; };
  function step(from, to, dir) {
    const s = from.pop(); if (s == null) return;
    if (typeof s === 'object') { to.push(s); s[dir](); return; }
    to.push(state()); ({ tl, caps, sounds, levels, noise } = JSON.parse(s)); sel = new Set([...sel].filter(x => byId(x) || sound(x))); changed();
  }
  const undo = () => step(past, future, 'undo'), redo = () => step(future, past, 'redo');
  // one change made by hand; returning false from fn = nothing happened
  const edit = fn => { const f = future; snap(); if (fn() === false) { past.pop(); future = f; return false; } changed(); return true; };

  // ---------- saving: each part goes to its own place, a moment after the last change
  const statusEl = h('span', { class: 'rc-status', role: 'status' }), timers = {}; let building = first.build?.state === 'running', lastBuild = first.build?.at || 0, busySave = 0, pollTimer = 0;
  const setStatus = t => { statusEl.textContent = t; };
  const unsaved = () => root.classList.toggle('ed-unsaved', busySave > 0 || Object.keys(timers).length > 0);   // app.js does not reload the window meanwhile
  const later = (k, ms, fn) => { clearTimeout(timers[k]); timers[k] = setTimeout(() => { delete timers[k]; fn(); }, ms); unsaved(); };
  const keyOf = () => ({ tl: JSON.stringify(tl), caps: JSON.stringify(caps), snd: JSON.stringify([sounds, levels, noise]) });
  async function saving(fn) { busySave++; unsaved(); try { await fn(); return true; } catch (e) { setStatus('not saved: ' + e.message); toast(e.message, true); return false; } finally { busySave--; unsaved(); } }
  const saveTl = () => saving(async () => { const key = JSON.stringify(tl); const r = await api(`/api/project/${id}/timeline`, { method: 'POST', body: { timeline: tl, rev } }); if (r.stale) return takeTheirs(); rev = r.rev; saved.tl = key; onBuild(r.build); });
  // the agent changed the timeline meanwhile: show that one, with the user's own one step back in Undo
  async function takeTheirs() {
    const r = await api(`/api/project/${id}/timeline`); if (!alive || !r.timeline || r.rev === rev) return;
    snap(); rev = r.rev; tl = r.timeline; caps = r.captions || caps; saved.tl = JSON.stringify(tl); saved.caps = JSON.stringify(caps); sel.clear(); li.dur = total(); preview(); refresh(); setStatus('saved');
    toast(`${agentName()} changed the timeline. Undo brings yours back.`);
  }
  const saveCaps = () => saving(async () => { const key = JSON.stringify(caps); const r = await api(`/api/project/${id}/timeline/captions`, { method: 'POST', body: { captions: caps } }); saved.caps = key; onBuild(r.build); });
  const saveSnd = () => saving(async () => {
    const key = keyOf().snd; await api(`/api/project/${id}/tweaks`, { method: 'PATCH', body: { sound: levels, noise, audio: { clips: sounds } } }); saved.snd = key;
    if (info.mode === 'studio') { applyBtn.hidden = false; setStatus('saved'); return; }   // that engine takes minutes: on a button
    await applySnd();
  });
  async function applySnd() {
    setStatus('updating the sound…'); const r = await api(`/api/project/${id}/sound-apply`, { method: 'POST' });
    if (!alive) return; if (r.warning) toast(r.warning, true); applyBtn.hidden = true; setStatus('saved'); src.reloadAudio();
  }
  function changed() {
    if (hasTl) { for (const c of all()) for (const k of ['at', 'in', 'out', 'len']) if (c[k] != null) c[k] = r3(c[k]); if (tl.dur != null) tl.dur = r3(total()); li.dur = total(); }
    const k = keyOf();
    if (k.tl !== saved.tl) later('tl', 500, saveTl); if (k.caps !== saved.caps) later('caps', 500, saveCaps); if (k.snd !== saved.snd) later('snd', 900, saveSnd);
    if (Object.keys(timers).length) setStatus('saving…');
    preview(); refresh();
  }
  function onBuild(b) {
    if (!alive) return;
    if (!b) { if (!Object.keys(timers).length) setStatus('saved'); return; }
    if (b.state === 'running') { building = true; setStatus('updating the sound…'); clearTimeout(pollTimer); pollTimer = setTimeout(() => api(`/api/project/${id}/timeline`).then(r => onBuild(r.build), () => onBuild(b)), 1000); return; }
    building = false; if (b.state === 'failed') { setStatus('sound not updated'); toast('The sound could not be rebuilt: ' + (b.error || ''), true); } else setStatus('saved');
    if (b.at !== lastBuild) { lastBuild = b.at; src.reloadAudio(); loadPeaks(); }
  }

  // ---------- the player
  const screen = h('div', { class: 'ed-screen' });
  const src = live ? createLiveSource(li, { onStatus: s => { if (s.state === 'error') setStatus('preview: ' + s.error); } }) : h('video', { src: '/media?p=' + encodeURIComponent(out.path), preload: 'auto', playsinline: true });
  screen.append(live ? src.el : src);
  const T = () => src.currentTime || 0, clock = () => `${fmt(T())} / ${fmt(total())}`, isPlaying = () => !src.paused, stop = () => src.pause();
  const seekTo = t => { src.currentTime = Math.max(0, Math.min(total(), t)); tcEl.textContent = clock(); draw(); };
  const toggle = () => { if (isPlaying()) return stop(); if (T() >= total() - 0.05) src.currentTime = 0; src.play()?.catch?.(() => { }); };
  // the film page draws every frame from the timeline we hand it. A page still on the first vhtimeline.js does not know
  // added text: saving replaces that file and the page loads again
  const noText = () => ({ ...tl, tracks: Object.fromEntries(Object.entries(tl.tracks).map(([k, l]) => [k, Array.isArray(l) ? l.filter(c => c.text == null) : l])) });
  function preview() {
    if (!live) return;
    const w = src.win;
    if (hasTl && w?.VH_TIMELINE && w.VH) { const t = w.VH_TIMELINE; for (const k of Object.keys(t)) delete t[k]; Object.assign(t, w.JSON.parse(JSON.stringify(w.VH.version ? tl : noText()))); }
    if (src.paused) src.currentTime = src.currentTime;
  }
  // does the page draw this clip through vhtimeline.js (so size, place and speed work), or by itself? Found by drawing
  // it on a fake canvas: nothing drawn = the film does it on its own
  const drawn = new Map();
  function drawnByHelper(c) {
    const key = c.src ? 'src:' + c.src : 'anim:' + c.anim; if (drawn.has(key)) return drawn.get(key);
    const VH = src.win?.VH; if (!VH?.scene) return true;
    for (const x of all().filter(x => x.src === c.src && x.anim === c.anim && x.text == null)) for (const f of [0.2, 0.5, 0.8]) {
      const t = x.at + clipLen(x) * f, st = VH.stack(t); if (st.length !== 1 || st[0].id !== x.id) continue;
      let n = 0; const any = new Proxy(function () { }, { get: (o, k) => k === Symbol.toPrimitive ? () => 1 : any, apply: () => any });
      const ink = ['drawImage', 'fill', 'stroke', 'fillRect', 'fillText', 'putImageData', 'strokeRect'];
      const g = new Proxy({}, { get: (o, k) => { if (ink.includes(k)) n++; return k in o ? o[k] : any; }, set: (o, k, v) => { o[k] = v; return true; } });
      try { VH.scene(g, t); } catch { n++; }
      drawn.set(key, n > 0); return n > 0;
    }
    return true;
  }

  // ---------- notes (drawing over the picture)
  const tabs = {}, rightBody = h('div', { class: 'ed-rbody' });
  function showTab(k) { for (const [n, t] of Object.entries(tabs)) { t.btn.setAttribute('aria-selected', String(n === k)); t.el.hidden = n !== k; } }
  const notes = createNotes({ id, src, live, file: live ? '~live' : out.rel, fps, cursor: pressPicture, onShow: () => showTab('notes'), onChange: () => draw(), pushUndo });
  screen.append(notes.ov, notes.words);

  // ---------- page
  const tcEl = h('span', { class: 'ed-tc' }), cv = h('canvas', { class: 'rc-tl', tabindex: '0', 'aria-label': 'Timeline' }), g = cv.getContext('2d');
  const B = (label, title, onclick, cls = '') => h('button', { class: cls, title, onclick: e => { const b = e.currentTarget; onclick(e); if (e.detail && document.activeElement === b) b.blur(); } }, label);   // after a mouse click the keys go back to the timeline
  const applyBtn = h('button', { hidden: true, onclick: () => saving(applySnd) }, 'Put the sound in the film');
  const verSel = h('select', { title: 'Which version you are looking at', 'aria-label': 'Version', onchange: e => goto(e.target.value) },
    li.ok ? h('option', { value: '', selected: live }, 'The edit (live)') : null, !rc.none ? h('option', { value: '~cut' }, 'Rough cut') : null,
    ...outs.map(o => h('option', { value: o.rel, selected: o === out }, 'Video: ' + o.rel.split(/[\\/]/).pop())));
  const renderBtn = createRenderButton(proj, { notes: () => notes.notes() }); offs.push(() => renderBtn.destroy?.());
  const noAnims = hasTl && !all().some(c => c.anim), approveBtn = h('button', { class: 'primary', title: `Tell ${agentName()} the cut is right, so it adds the animations and sound effects`, onclick: approve }, 'Cut is good → edit it');
  const playBtn = h('button', { class: 'ed-play', title: 'Play / pause (Space)', 'aria-label': 'Play or pause', onclick: e => { toggle(); e.currentTarget.blur(); } }, '▶');
  let snapOn = true; const snapBtn = B('Snap', 'Clips stick to cuts and to the playhead (S)', () => { snapOn = !snapOn; snapBtn.classList.toggle('on', snapOn); }, 'on');
  const rangeEl = h('span', { class: 'ed-range' });
  const bar = h('div', { class: 'ed-bar', role: 'toolbar', 'aria-label': 'Timeline tools' },
    B('↶ Undo', 'Undo (Ctrl+Z)', undo), B('↷', 'Redo (Ctrl+Y)', redo), h('i'),
    hasTl ? [B('✂ Split', 'Split at the playhead (Ctrl+K)', splitHere), B('⇤ Trim left', 'Remove what is before the playhead in this clip (Q)', () => trimHere('l')), B('Trim right ⇥', 'Remove what is after the playhead in this clip (W)', () => trimHere('r'))] : null,
    live ? [B('🗑 Delete', 'Delete what is selected (Delete)', () => del()), B('🔇 Mute', 'Mute or unmute what is selected (the voice if nothing is)', muteSel), B('⧉ Duplicate', 'Copy what is selected right after it (Ctrl+D)', duplicate), hasTl ? snapBtn : null, h('i')] : null,
    B('[ Start', 'The range starts here (I)', () => markRange('a')), B('End ]', 'The range ends here (O)', () => markRange('b')), rangeEl, h('span', { class: 'sp' }),
    B('−', 'Zoom out', () => zoom(1 / 1.4)), B('Fit', 'See the whole film', () => fit(true)), B('+', 'Zoom in (Ctrl+wheel)', () => zoom(1.4)));
  const wrap = h('div', { class: 'rc-tlwrap' }, cv), root = h('div', { class: 'rc ed' });
  const capBox = h('input', { class: 'ed-capbox', hidden: true, dir: 'auto', spellcheck: false, 'aria-label': 'Caption shown now' }), wordBox = h('input', { class: 'ed-wordbox', hidden: true, dir: 'auto', spellcheck: false, 'aria-label': 'Word' });
  screen.append(capBox); wrap.append(wordBox);
  const stage = h('div', { class: 'ed-stage' }, screen);
  let mediaEl, soundsEl, capsEl, propsEl;
  root.append(
    h('header', {}, h('h1', {}, h('a', { href: `#/p/${id}`, title: 'Files and details: ' + proj.path }, proj.title)), verSel, statusEl, applyBtn, h('span', { class: 'sp' }),
      h('button', { title: 'Go on with this edit in another account, Codex, ChatGPT…', onclick: () => handOver(id) }, 'Continue in another chat'), noAnims ? approveBtn : null, li.ok ? renderBtn.el : null),
    h('div', { class: 'ed-mid' }, leftPanel(), h('div', { class: 'ed-center' }, h('div', { class: 'ed-view' }, notes.strip, stage), h('div', { class: 'ed-transport' }, tcEl, playBtn, B('📝 Note here', 'Write a note about this frame (M)', () => notes.noteOn()))), rightPanel()),
    bar, wrap);
  page.append(root);

  // ---------- left: things to put in the film
  function leftPanel() {
    const made = [], head = h('div', { class: 'ed-tabs', role: 'tablist' }), box = h('div', { class: 'ed-lbody' });
    const tab = (label, el) => { const b = h('button', { role: 'tab', 'aria-selected': String(!made.length), onclick: () => { for (const [x, y] of made) { x.setAttribute('aria-selected', String(x === b)); y.hidden = x !== b; } } }, label); el.hidden = made.length > 0; made.push([b, el]); head.append(b); box.append(el); return el; };
    if (hasTl) {
      mediaEl = tab('Media', h('div', { class: 'ed-media' }));
      tab('Text', h('div', { class: 'ed-texts' }, ...TEXTS.map(([n, t]) => h('button', { title: 'Add at the playhead', onclick: () => addText(t) }, h('b', { style: { color: t.color || 'inherit' } }, n)))));
    }
    if (live) soundsEl = tab('Sounds', h('div', { class: 'ed-lib' }, h('p', { class: 'dim' }, 'Loading…')));
    if (hasTl) capsEl = tab('Captions', h('div', { class: 'ed-caps' }));
    if (!live) tab('This video', h('div', { class: 'ed-help' }, h('p', {}, 'This is a finished video. Watch it and leave notes on it. To remove or mute a part, set Start and End under the picture: a new version is made, this one stays.'), li.ok ? h('button', { class: 'primary', onclick: () => goto('') }, 'Open the edit to change it') : null));
    return h('aside', { class: 'ed-left' }, head, box);
  }
  function fillMedia() {
    if (!mediaEl) return;
    const item = (label, small, col, what) => {
      const add = () => edit(() => dropClip(what, what.anim ? 'V2' : 'V1', T()));
      return h('div', { class: 'rc-media', tabindex: '0', role: 'button', title: 'Drag onto the timeline, or double-click to add at the playhead', onpointerdown: e => dragFromBin(e, what, label), ondblclick: add, onkeydown: e => { if (e.key === 'Enter') add(); } }, h('i', { style: { background: col } }), h('b', {}, label), h('small', {}, small));
    };
    const anims = Object.entries(names.anims);
    mediaEl.replaceChildren(h('h3', {}, 'Recordings'), ...srcIds.map(k => item(S[k].name, `${S[k].dur ? S[k].dur.toFixed(1) + ' s' : ''}${S[k].exists ? '' : ' · file missing'}`, S[k].col, { src: k })),
      h('h3', {}, 'Animations'), ...anims.map(([n, len]) => item(n, len ? len.toFixed(1) + ' s' : '', hue(n), { anim: n })),
      ...(anims.length ? [] : [h('p', { class: 'dim' }, `None yet. ${agentName()} makes them after you say the cut is good.`)]),
      h('button', { onclick: () => notes.noteOn(T(), Math.min(total(), T() + 3), 'New animation here: ') }, `✨ Ask ${agentName()} for a new one`));
  }
  function fillCaps() {
    if (!capsEl || capsEl.contains(document.activeElement)) return;   // never under the user's typing
    if (!caps) { capsEl.replaceChildren(h('p', { class: 'dim' }, 'The words on screen are part of this film\'s own code. Double-click a word on the voice track to fix the transcript, or leave a note here.'), h('button', { onclick: () => notes.noteOn(null, null, 'The caption here should say: ') }, 'Note about this caption')); return; }
    capsEl.replaceChildren(...caps.map((ph, i) => [ph, i, filmTime(ph[0][1])]).sort((a, b) => (a[2] ?? 1e9) - (b[2] ?? 1e9)).map(([ph, i, t]) => {   // in film order; what is cut out comes last
      const go = () => { if (t != null) { stop(); seekTo(t + 0.05); } };
      return h('div', { class: 'ed-cap' + (t == null ? ' cut' : '') }, h('button', { class: 'ghost mono', title: 'Go there', onclick: go }, t == null ? 'cut' : fmt(t).replace(/\.\d+$/, '')),
        h('input', { value: ph.map(w => w[0]).join(' '), dir: 'auto', spellcheck: false, 'aria-label': 'Caption', onfocus: go, onkeydown: e => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }, onblur: e => setCaption(i, e.target.value) }));
    }));
  }

  // ---------- right: what is selected, the whole sound, and the notes
  function rightPanel() {
    const head = h('div', { class: 'ed-tabs', role: 'tablist' }); propsEl = h('div', { class: 'ed-props' });
    const tab = (k, label, el) => { const btn = h('button', { role: 'tab', onclick: () => showTab(k) }, label); tabs[k] = { btn, el }; head.append(btn); rightBody.append(el); };
    if (live) tab('props', 'Settings', propsEl); tab('notes', 'Notes', notes.panel.el); showTab(live ? 'props' : 'notes');
    return h('aside', { class: 'ed-right' }, head, rightBody);
  }
  // a slider for one value: one undo step per drag; the picture follows while it moves
  let sliding = false;
  function slider(label, val, [lo, hi, stepBy, same], show, set, moves = true) {
    const outEl = h('output', {}, show(val)), inp = h('input', { type: 'range', min: lo, max: hi, step: stepBy, value: val, 'aria-label': label });
    const put = v => { if (!sliding) { snap(); sliding = true; } set(v); outEl.textContent = show(v); if (moves) preview(); draw(); };
    const done = v => { put(v); sliding = false; changed(); };
    inp.oninput = () => put(+inp.value); inp.onchange = () => done(+inp.value);
    return h('label', { class: 'ed-sl', title: 'Double-click: back to normal', ondblclick: () => { inp.value = same; done(same); } }, h('span', {}, label), outEl, inp);
  }
  const choice = (label, opts, cur, set) => h('div', { class: 'ed-ch', role: 'group', 'aria-label': label }, h('span', {}, label), h('div', {}, ...opts.map(([v, t]) => h('button', { class: cur === v ? 'on' : '', 'aria-pressed': String(cur === v), onclick: () => set(v) }, t))));
  const check = (label, on, set) => h('label', { class: 'ed-ck' }, h('input', { type: 'checkbox', checked: !!on, onchange: e => set(e.target.checked) }), label);
  const askBtn = (label, c, text) => h('button', { onclick: () => notes.noteOn(c.at, end(c), text) }, label);
  const putIf = (o, k, v, same) => { if (v === same) delete o[k]; else o[k] = v; };

  function clipProps(c) {
    const k = trackOf(c) || 'V1', F = c.fx || {}, kids = [h('h3', {}, c.text != null ? 'Text' : c.anim ? `Animation: ${c.anim}` : `${k[0] === 'A' ? 'Voice' : 'Picture'}: ${S[c.src]?.name || c.src}`)];
    const fx = (key, v, same) => { const f = { ...(c.fx || {}) }; putIf(f, key, v, same); if (Object.keys(f).length) c.fx = f; else delete c.fx; };
    if (c.text != null) {
      let began = false; const ta = h('textarea', { class: 'ed-text', dir: 'auto', rows: 2, 'aria-label': 'Text', value: c.text, onkeydown: e => e.stopPropagation(),
        oninput: () => { if (!ta.value.trim()) return; if (!began) { snap(); began = true; } c.text = ta.value; preview(); draw(); }, onblur: () => { if (began) { began = false; changed(); } } });
      kids.push(ta, slider('Size', c.size, [0.015, 0.25, 0.005, 0.045], pct, v => { c.size = v; }),
        h('div', { class: 'ed-ch' }, h('span', {}, 'Colour'), h('div', {}, ...['#ffffff', '#111111', '#ffd400', '#5aa9ff', '#ff4d4d', '#3ee089'].map(x => h('button', { class: 'ed-col' + (c.color === x ? ' on' : ''), style: { background: x }, 'aria-label': 'Colour ' + x, onclick: () => edit(() => { c.color = x; }) })))),
        choice('Comes in', [['fade', 'Fade'], ['pop', 'Pop'], ['slide', 'Slide'], ['none', 'Cut']], c.move || 'fade', v => edit(() => putIf(c, 'move', v, 'fade'))),
        check('Dark box behind it', c.box, v => edit(() => { c.box = v; })), h('p', { class: 'dim' }, 'Drag the text on the picture to place it.'));
    } else if (k[0] === 'A') {
      if (info.channels.includes('vo')) kids.push(slider('Volume', c.mute ? 0 : c.gain ?? 1, [0, 3, 0.05, 1], pct, v => { putIf(c, 'gain', v, 1); delete c.mute; }, false), check('Mute', c.mute, v => edit(() => putIf(c, 'mute', v, false))));
      else kids.push(h('p', { class: 'dim' }, 'This film\'s voice is mixed with everything else, so one voice clip cannot be turned down by itself.'));
      kids.push(h('p', { class: 'dim' }, 'Double-click a word on the track to fix its spelling.'));
    } else if (!drawnByHelper(c)) {
      kids.push(h('p', { class: 'dim' }, `This film's code draws this clip itself, so ${agentName()} changes its size and speed. You can still cut, trim and move it.`), askBtn(`Ask ${agentName()} to zoom it or speed it up`, c, 'On this clip: '));
    } else {
      kids.push(slider('Size', F.z ?? 1, [0.1, 4, 0.01, 1], pct, v => fx('z', v, 1)), slider('Size at the end (slow zoom)', F.z2 ?? F.z ?? 1, [0.1, 4, 0.01, F.z ?? 1], pct, v => fx('z2', v, F.z ?? 1)),
        slider('Left / right', F.x ?? 0, [-1, 1, 0.01, 0], pct, v => fx('x', v, 0)), slider('Up / down', F.y ?? 0, [-1, 1, 0.01, 0], pct, v => fx('y', v, 0)),
        slider('Turn', F.rot ?? 0, [-180, 180, 1, 0], v => v + '°', v => fx('rot', v, 0)), slider('Opacity', F.op ?? 1, [0, 1, 0.01, 1], pct, v => fx('op', v, 1)),
        slider('Fade in', F.fin ?? 0, [0, 3, 0.1, 0], v => v + ' s', v => fx('fin', v, 0)), slider('Fade out', F.fout ?? 0, [0, 3, 0.1, 0], v => v + ' s', v => fx('fout', v, 0)),
        check('Mirror', F.flip, v => edit(() => fx('flip', v, false))));
      if (c.fx) kids.push(h('button', { onclick: () => edit(() => { delete c.fx; }) }, 'Back to normal'));
      if (isRec(c)) kids.push(...(c.link ? [h('p', { class: 'dim' }, 'Speed: this picture is tied to the voice. Untie them to change the picture only.'), askBtn(`Ask ${agentName()} to speed up both`, c, 'Speed up the picture and the voice here to 1.5x.')]
        : [choice('Speed', [0.5, 1, 1.5, 2, 3, 5].map(v => [v, v + 'x']), speedOf(c), v => edit(() => { setSpeed(c, v); settle(tl, new Set([c.id]), splitId); }))]));
    }
    if (k[0] === 'V' && c.text == null && names.transitions.length) kids.push(choice('Comes in with', [[null, 'Straight cut'], ...names.transitions.map(t => [t, t])], c.tr || null, v => edit(() => putIf(c, 'tr', v, null))));
    if (c.anim) kids.push(check('Covers the whole picture', c.full, v => edit(() => putIf(c, 'full', v, false))), askBtn(`✨ Ask ${agentName()} to change this animation`, c, `Animation "${c.anim}": `));
    if (c.link) kids.push(h('button', { title: 'Ctrl+L', onclick: () => edit(() => unlink(c)) }, 'Untie face and voice'));
    return kids;
  }
  const soundProps = s => [h('h3', {}, (s.kind === 'music' ? 'Music: ' : 'Sound: ') + s.name), slider('Volume', s.mute ? 0 : s.gain ?? 1, [0, 2, 0.05, 1], pct, v => { s.gain = v; s.mute = false; }, false),
    slider('Fade in', s.fin || 0, [0, 5, 0.1, 0], v => v + ' s', v => { s.fin = v; }, false), slider('Fade out', s.fout || 0, [0, 5, 0.1, 0], v => v + ' s', v => { s.fout = v; }, false), check('Mute', s.mute, v => edit(() => { s.mute = v; })), check('Repeat until the end', s.loop, v => edit(() => { s.loop = v; s.len = null; }))];
  // a level of one part of the sound, over the whole film ("*") or over a range ("duck:" ranges multiply with the rest)
  const level = (k, shot) => levels.find(e => e.shot === shot)?.[k] ?? 1;
  function setLevel(k, v, shot, t0, t1) {
    const e = { shot, ...levels.find(x => x.shot === shot), t0: r3(t0), t1: r3(t1) }; putIf(e, k, v, 1);
    levels = levels.filter(x => x.shot !== shot); if (Object.keys(PARTS).some(q => e[q] != null)) levels.push(e); levels.sort((a, b) => a.t0 - b.t0);
  }
  const parts = () => ['vo', 'music', 'sfx'].filter(k => info.channels.includes(k)), partName = k => k === 'music' && info.mode === 'voice' ? 'Music + effects' : PARTS[k];
  const rangeSec = () => { const r = notes.range(); return notes.rangeOk() ? [r3(r.a / fps), r3(Math.min(total(), (r.b + 1) / fps))] : null; }, rangeShot = R => `duck:range ${R[0]}-${R[1]}`;
  function soundMix() {
    if (info.mode === 'none') return [h('p', { class: 'dim' }, 'This film has no sound file Edit Hub can change.')];
    const R = rangeSec(), ks = parts().length ? parts() : ['all'], rows = (title, shot, a, b) => [h('h3', {}, title), ...ks.map(k => slider(partName(k), level(k, shot), [0, 2, 0.05, 1], pct, v => setLevel(k, v, shot, a, b), false))];
    return [...rows('Sound of the whole film', '*', 0, total() + 1), choice('Reduce noise', [[0, 'Off'], [1, 'A little'], [2, 'A lot']], noise, v => edit(() => { noise = v; })),
      ...(R ? rows(`Only from ${fmt(R[0])} to ${fmt(R[1])}`, rangeShot(R), ...R) : [h('p', { class: 'dim' }, 'Set Start and End to change the sound of one part only.')]),
      ...levels.filter(isRange).map(e => h('button', { class: 'ed-lv', title: 'Remove this change', onclick: () => edit(() => { levels = levels.filter(x => x !== e); }) }, `${fmt(e.t0)}–${fmt(e.t1)}: ${Object.keys(PARTS).filter(k => e[k] != null).map(k => `${partName(k)} ${pct(e[k])}`).join(', ')} ✕`))];
  }
  function fillProps() {
    const on = propsEl.contains(document.activeElement) ? document.activeElement : null; if (!live || sliding || on?.matches('textarea')) return;
    const label = on?.getAttribute('aria-label'), one = [...sel][0], c = one && byId(one), s = one && sound(one);
    propsEl.replaceChildren(hasTl || s ? h('section', {}, ...(c ? clipProps(c) : s ? soundProps(s) : [h('p', { class: 'dim' }, 'Click a clip on the timeline to change it.')])) : tracksOffer(), h('section', {}, ...soundMix()));
    if (label) [...propsEl.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
  }
  const tracksOffer = () => h('section', {}, h('p', { class: 'dim' }, 'This film is written without tracks: you can change its sound, add sounds and leave notes. To cut and move its pieces by hand, it needs a timeline.'),
    h('button', { onclick: async e => { e.target.disabled = true; await tell('tracks', `Edit Hub: put "${proj.title}" (${proj.path}) on a timeline so I can cut and move its clips by hand (docs/PROJECT-CONTRACT.md §5.5: timeline.json, vhtimeline.js, project.json sound.build). The film must look and sound the same. No render.`); } }, `Ask ${agentName()} to put it on tracks`));
  async function tell(kind, msg) {
    try { const r = await sendToAgent(id, kind, msg); toast(r.line); if (r.to === 'director') location.hash = '#/crew'; }
    catch (e) { try { await navigator.clipboard.writeText(msg); toast(`It could not be sent (${e.message}). The message is copied: paste it in your chat.`, true); } catch { toast(`Tell ${agentName()}: ${msg}`, true); } }
  }

  // ---------- editing
  function splitAt(c, t) {
    const made = []; for (const x of [c, partner(c)].filter(Boolean)) { const n = splitClip(x, t, splitId(x)); if (!n) continue; const l = tl.tracks[trackOf(x)]; l.splice(l.indexOf(x) + 1, 0, n); made.push([x, n]); }
    if (made.length === 2) { made[0][1].link = made[1][1].id; made[1][1].link = made[0][1].id; } else if (made.length) delete made[0][1].link;
    return made;
  }
  const under = t => all().filter(c => t > c.at + 0.04 && t < end(c) - 0.04);
  // what a tool acts on: the selected clips under the playhead, else the recordings there (a tied pair counts once)
  function targets() { const u = under(T()), s = u.filter(c => sel.has(c.id)), out = []; for (const c of s.length ? s : u.filter(isRec)) if (!out.some(x => x.link === c.id)) out.push(c); return out; }
  const noClip = () => toast('Put the red line inside a clip first.');
  function splitHere() { const l = targets(), t = T(); if (!l.length) return noClip(); edit(() => { for (const c of l) splitAt(c, t); }); }
  function trimHere(side) {
    const t = T(), l = targets(), c = l[0]; if (!c) return noClip();
    const a = side === 'l' ? c.at : t, b = side === 'l' ? t : end(c), others = under(t).some(x => isRec(x) && !l.includes(x) && !l.some(y => y.link === x.id));
    edit(() => { if (isRec(c) && !others) removeRange(tl, a, b, splitId, sounds); else removeClips(tl, new Set(l.flatMap(x => splitAt(x, t).map(m => m[side === 'l' ? 0 : 1].id))), false); });
    if (side === 'l' && isRec(c) && !others) seekTo(a);
  }
  function del(lift) {
    if (!sel.size) return rangeSec() && hasTl ? cutRange() : toast('Click what you want to delete first.');
    edit(() => {
      const ids = new Set(sel); for (const cid of sel) { const p = partner(byId(cid)); if (p) ids.add(p.id); }
      sounds = sounds.filter(s => !ids.has(s.id));
      const rec = all().filter(c => ids.has(c.id) && isRec(c));
      // the gap closes only when no other recording plays there: closing it would pull face and voice apart
      const other = rec.some(x => all().some(c => isRec(c) && !ids.has(c.id) && c.at < end(x) - 0.05 && end(c) > x.at + 0.05));
      if (other && !lift) toast('The gap stays, because the voice or the picture still runs there. To cut everything, set Start and End and press Remove.');
      removeClips(tl, ids, !lift && rec.length > 0 && !other, sounds); sel.clear();
    });
  }
  function cutRange() {
    const R = rangeSec(); if (!R) return; if (!hasTl) return videoCut('remove');
    const back = e => { const t0 = r3(e.t0 - R[1] + R[0]), t1 = r3(e.t1 - R[1] + R[0]); return { ...e, t0, t1, shot: rangeShot([t0, t1]) }; };
    edit(() => { removeRange(tl, R[0], R[1], splitId, sounds); levels = levels.filter(e => !isRange(e) || e.t1 <= R[0] || e.t0 >= R[1]).map(e => isRange(e) && e.t0 >= R[1] ? back(e) : e); sel.clear(); });
    notes.setRange(null, null); seekTo(R[0]); refresh();
  }
  async function videoCut(action) {
    const R = rangeSec(), word = action === 'remove' ? 'Remove' : 'Mute'; if (!await confirmBox(`${word} this part?`, h('p', {}, `${fmt(R[0])} to ${fmt(R[1])}. A new version of the video is made; this one stays.`), word)) return;
    setStatus('making the new version…'); await saving(async () => { const r = await api(`/api/project/${id}/video-cut`, { method: 'POST', body: { file: out.rel, action, start: R[0], end: R[1] } }); toast('New version: ' + r.file); goto(r.file); });
  }
  // the selected clips; else the part of the sound whose row was clicked (the voice if none), in the range if there is one
  function muteSel() {
    const R = rangeSec(), cs = [...sel].map(byId).filter(Boolean).map(c => trackOf(c)[0] === 'A' ? c : partner(c)).filter(Boolean), ss = [...sel].map(sound).filter(Boolean);
    if (cs.length || ss.length) { const on = ![...cs, ...ss].every(c => c.mute); return void edit(() => { for (const c of cs) putIf(c, 'mute', on, false); for (const s of ss) s.mute = on; }); }
    if (info.mode === 'none') return toast('This film has no sound file Edit Hub can change.', true);
    const k = part || (parts().length ? 'vo' : 'all'), shot = R ? rangeShot(R) : '*', on = level(k, shot) !== 0;
    edit(() => setLevel(k, on ? 0 : 1, shot, R ? R[0] : 0, R ? R[1] : total() + 1)); toast(`${partName(k)} ${on ? 'muted' : 'back on'}${R ? ' in the range' : ''}.`);
  }
  function unlink(c) { const p = partner(c); if (p) delete p.link; delete c.link; }
  const copyOf = () => ({ c: [...sel].map(byId).filter(Boolean).map(c => ({ c: structuredClone(c), k: trackOf(c) })), s: [...sel].map(sound).filter(Boolean).map(s => ({ ...s })) });
  let clipboard = null; const copySel = () => { clipboard = copyOf(); };
  function paste(at, items = clipboard) {
    if (!items || !(items.c.length + items.s.length)) return;
    const t0 = Math.min(...items.c.map(x => x.c.at), ...items.s.map(s => s.t)); sel = new Set();
    edit(() => {
      for (const { c, k } of items.c) {
        const n = { ...structuredClone(c), id: splitId(c), at: r3(at + c.at - t0) }; delete n.link;
        const busy = (tl.tracks[k] || []).some(x => x.at < end(n) - 1e-3 && end(x) > n.at + 1e-3); let a = 1; while (tl.tracks['A' + a]?.length) a++;
        (tl.tracks[!busy ? k : k[0] === 'V' ? freeTrack(tl, n.at, clipLen(n)) : 'A' + a] ||= []).push(n); sel.add(n.id);
      }
      for (const s of items.s) { const n = { ...s, id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: r3(at + s.t - t0) }; sounds.push(n); sel.add(n.id); }
      sortTracks();
    });
  }
  function duplicate() { if (!sel.size) return toast('Click a clip first.'); paste(Math.max(...[...sel].map(x => stopOf(any(x)))), copyOf()); }
  function addText(t) {
    const at = r3(T()), c = { id: newId('t'), at, len: 3, x: 0.5, y: 0.3, size: 0.045, color: '#ffffff', box: false, ...t };
    edit(() => { (tl.tracks[freeTrack(tl, at, 3)] ||= []).push(c); sel = new Set([c.id]); }); seekTo(at + 0.4); showTab('props'); const ta = propsEl.querySelector('.ed-text'); ta?.focus(); ta?.select();
  }
  function dropClip(what, k, t) {
    t = r3(Math.max(0, t));
    if (what.anim) {
      if (k[0] !== 'V') { toast('Animations go on the picture tracks.', true); return false; }
      const c = { id: newId('k'), anim: what.anim, at: t, len: names.anims[what.anim] || 3, in: 0 }; (tl.tracks[k === 'V1' ? freeTrack(tl, t, c.len) : k] ||= []).push(c); sel = new Set([c.id]);
    } else {
      const L = Math.min(S[what.src].dur || 5, 10), vid = newId('c'), aid = newId('a', [vid]), rec = { src: what.src, in: 0, out: L, at: t };
      (tl.tracks[k[0] === 'V' ? k : 'V1'] ||= []).push({ id: vid, ...rec, link: aid }); (tl.tracks[k[0] === 'A' ? k : 'A1'] ||= []).push({ id: aid, ...rec, link: vid }); sel = new Set([vid]); settle(tl, new Set([vid, aid]), splitId);
    }
    if (what.anim) settle(tl, sel, splitId); sortTracks();
  }
  async function addSound(x, t = T()) {
    if (info.mode === 'none') return toast('This film has no sound file Edit Hub can change.', true);
    try { const r = x instanceof File ? await upload(x) : await api(`/api/project/${id}/audio-clip`, { method: 'POST', body: { file: x.file } }), c = newClip(r, { kind: /music|bg|bed/i.test(x.group || '') ? 'music' : null, t }); edit(() => { sounds.push(c); sel = new Set([c.id]); }); toast(`Added "${c.name}"`); return c; }
    catch (e) { toast('Could not add the sound: ' + e.message, true); }
  }
  async function upload(f) { const r = await fetch(`/api/project/${id}/audio-upload?name=${encodeURIComponent(f.name)}&size=${f.size}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText); return j; }
  async function addFiles(files, t = T()) { for (const f of files) { const c = await addSound(f, t); if (c) t = c.t + sLen(c); } }   // several files: one after another
  const pickFile = () => { const i = h('input', { type: 'file', accept: 'audio/*', multiple: true }); i.onchange = () => addFiles(i.files); i.click(); };
  function markRange(which) { const r = { ...notes.range() }, f = notes.frameNow(); r[which] = f; if (which === 'a' && r.b != null && r.b < f) r.b = null; if (which === 'b' && (r.a == null || r.a > f)) r.a = 0; notes.setRange(r.a, r.b); refresh(); }

  // ---------- captions: phrases of [word, second in the recording, accent?], shown through the voice clips on A1
  function filmTime(s) { for (const c of tl.tracks.A1 || []) if (c.in <= s && s < c.out) return c.at + s - c.in; return null; }
  function phraseAt(t) {
    const ph = (caps || []).map((p, i) => ({ i, ts: p.map(w => filmTime(w[1])).filter(x => x != null) })).filter(p => p.ts.length);
    const k = ph.findIndex((p, j) => t >= p.ts[0] - 0.04 && t < Math.min(ph[j + 1] ? ph[j + 1].ts[0] - 0.04 : Infinity, p.ts[p.ts.length - 1] + 1.2)); return k < 0 ? null : ph[k].i;
  }
  // same number of words: each keeps its time and accent; more words share the last one's time; fewer drop the rest
  function setCaption(i, text) {
    const ws = text.trim().split(/\s+/).filter(Boolean), old = caps[i]; if (!ws.length || ws.join(' ') === old.map(w => w[0]).join(' ')) return;
    edit(() => { caps = caps.map((p, j) => j !== i ? p : ws.map((w, n) => { const o = old[Math.min(n, old.length - 1)]; return o[2] && n < old.length ? [w, o[1], 1] : [w, r3(o[1] + (n >= old.length ? 0.01 * (n - old.length + 1) : 0))]; })); });
  }
  let capIdx = null;
  function openCaption() { stop(); const i = caps && phraseAt(T()); if (i == null) return; capIdx = i; capBox.value = caps[i].map(w => w[0]).join(' '); capBox.hidden = false; capBox.focus(); capBox.select(); }
  capBox.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { capIdx = null; capBox.hidden = true; } else if (e.key === 'Enter') capBox.blur(); };
  capBox.onblur = () => { const i = capIdx; capIdx = null; capBox.hidden = true; if (i != null) setCaption(i, capBox.value); };
  // a word of the transcript, shown on the clips: only its spelling, saved where it came from
  let word = null;
  function openWord(c, w, row) { stop(); word = { c, w }; wordBox.value = w.w; wordBox.style.left = Math.max(LEFT, X(c.at + (w.s - c.in) / speedOf(c))) + 'px'; wordBox.style.top = row.y + row.h - 26 - scrollY + 'px'; wordBox.hidden = false; wordBox.focus(); wordBox.select(); }
  wordBox.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { word = null; wordBox.hidden = true; } else if (e.key === 'Enter') wordBox.blur(); };
  wordBox.onblur = async () => {
    const x = word, text = wordBox.value.trim(); word = null; wordBox.hidden = true; if (!x || !text || text === x.w.w) return;
    if (await saving(() => api(`/api/project/${id}/words`, { method: 'POST', body: { src: x.c.src, s: x.w.s, e: x.w.e, text } }))) { x.w.w = text; setStatus('saved'); draw(); }
  };

  // ---------- pressing on the picture with no drawing tool: pick a text (or the resized clip) and drag it; else deselect
  function pressPicture(pt, e, ov) {
    if (!hasTl) return; const t = T(), ratio = src.videoHeight / src.videoWidth, on = all().filter(c => t >= c.at && t < end(c));
    const c = on.filter(x => x.text != null).reverse().find(x => { const lines = x.text.split('\n'), wide = Math.min(0.92, x.size * ratio * (1 + 0.62 * Math.max(...lines.map(l => l.length)))); return Math.abs(pt[1] - x.y) < x.size * 0.65 * lines.length + 0.01 && Math.abs(pt[0] - x.x) < wide / 2; })
      || on.find(x => sel.has(x.id) && x.fx && x.text == null && drawnByHelper(x));
    if (!c) { sel.clear(); refresh(); return; }
    sel = new Set([c.id]); showTab('props'); refresh();
    const text = c.text != null, o = text ? [c.x, c.y] : [c.fx.x || 0, c.fx.y || 0], mid = text ? 0.5 : 0, stick = v => Math.abs(v - mid) < 0.012 ? mid : v; let moved = false;
    const mv = ev => {
      const r = ov.getBoundingClientRect(), dx = (ev.clientX - e.clientX) / r.width, dy = (ev.clientY - e.clientY) / r.height; if (!moved && Math.hypot(dx, dy) < 0.005) return; if (!moved) { snap(); moved = true; }
      const p = { x: stick(o[0] + dx), y: stick(o[1] + dy) }; if (text) { c.x = Math.max(0, Math.min(1, p.x)); c.y = Math.max(0, Math.min(1, p.y)); } else c.fx = { ...c.fx, ...p }; preview();
    };
    const up = () => { for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) ov.removeEventListener(n, f); if (moved) changed(); };
    for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) ov.addEventListener(n, f);
  }
  notes.ov.ondblclick = () => { if (notes.tool() === 'cursor') openCaption(); };

  // ---------- timeline: rows top to bottom
  let pps = 20, scroll = 0, scrollY = 0, mouse = null, drag = null, zoomed = false, R = []; const peaks = {};
  function rows() {
    const out = []; let y = RY + 6; const add = (hh, r) => { out.push({ ...r, y, h: hh }); y += hh + 4; };
    if (hasTl) {
      const num = p => lists().filter(([k, l]) => k[0] === p && l.length).map(([k]) => +k.slice(1)), top = Math.max(1, ...num('V'));
      add(16, { k: 'V' + (top + 1), type: 'clips', label: '+' });
      for (let n = top; n >= 1; n--) { const l = tl.tracks['V' + n] || [], rec = n === 1 || l.some(isRec); add(rec ? 46 : 28, { k: 'V' + n, type: 'clips', label: rec ? 'Picture' : l.every(c => c.text != null) ? 'Text' : l.some(c => c.text != null) ? 'On top' : 'Animation' }); }
      for (const n of (num('A').length ? num('A') : [1]).sort((a, b) => a - b)) add(46, { k: 'A' + n, type: 'clips', label: 'Voice' });
    } else add(46, { k: 'film', type: 'film', label: live ? 'Film' : 'Video' });
    if (live && info.mode !== 'none') {
      const lanes = (drag?.lanes || packLanes(sounds, sLen)).map(([c, l]) => [sound(c.id), l]).filter(([c]) => c), n = Math.max(1, ...lanes.map(([, l]) => l + 1));
      for (let i = 0; i < n; i++) add(26, { k: 'snd' + i, type: 'sounds', label: i ? '' : 'My sounds', list: lanes.filter(([, l]) => l === i).map(([c]) => c) });
      for (const k of parts().filter(k => k !== 'vo' || !hasTl)) add(24, { k, type: 'part', label: partName(k) });
    }
    out.height = y; return out;
  }
  const X = t => LEFT + (t - scroll) * pps, Tm = x => (x - LEFT) / pps + scroll, W = () => cv.clientWidth, H = () => cv.clientHeight;
  async function loadPeak(k, f) { try { const r = await fetch('/api/media/peaks?p=' + encodeURIComponent(f)); if (r.ok) { peaks[k] = new Int8Array(await r.arrayBuffer()); draw(); return true; } } catch { } return false; }
  async function loadPeaks() {
    if (!live) return loadPeak('film', out.path); if (!li.audioPath) return;
    const dir = li.audioPath.replace(/[^\\/]+$/, ''); loadPeak('film', li.audioPath);
    if (info.mode === 'stems') for (const [k, a, b] of [['music', 'music.wav', 'st_bed.wav'], ['sfx', 'sfx.wav', 'st_sfx.wav']]) await loadPeak(k, dir + a) || await loadPeak(k, dir + b);
  }
  function fit(force) { const r = wrap.getBoundingClientRect(), d = devicePixelRatio; cv.style.height = r.height + 'px'; cv.width = r.width * d; cv.height = r.height * d; g.setTransform(d, 0, 0, d, 0, 0); if (force || !zoomed) { pps = Math.max(1, (r.width - LEFT - 40) / total()); scroll = 0; zoomed = false; } draw(); }
  function zoom(k, at = T()) { const x = Math.max(LEFT, Math.min(W(), X(at))); pps = Math.min(800, Math.max(1, pps * k)); scroll = Math.max(0, at - (x - LEFT) / pps); zoomed = true; draw(); }
  const box = (x, y, w, hh, r) => { g.beginPath(); g.roundRect(x, y, Math.max(1, w), hh, Math.max(0, Math.min(r, w / 2))); };
  function wave(k, x0, y, w, hh, a, b, gain = 1) { const pk = peaks[k]; if (!pk) return; g.fillStyle = 'oklch(92% 0.03 230 / .7)'; for (let x = Math.max(x0, LEFT), x2 = Math.min(x0 + w, W()); x < x2; x += 2) { const i = Math.floor((a + (x - x0) / w * (b - a)) * 100) * 2, p = Math.max(Math.abs(pk[i] || 0), Math.abs(pk[i + 1] || 0)) / 127 * gain, v = Math.max(1, Math.min(hh, p * hh * 1.4)); g.fillRect(x, y + hh / 2 - v / 2, 1.4, v); } }
  const INK = 'oklch(72% 0.026 295)', DARK = 'oklch(16% 0.03 290)', HOT = 'oklch(80% 0.15 62)', FONT = 'Geist, "DM Sans", sans-serif', PART = { vo: 'oklch(45% 0.08 230)', music: 'oklch(45% 0.08 160)', sfx: 'oklch(45% 0.09 300)' };
  function draw() {
    if (!alive || !W()) return; R = rows(); const w0 = W(), h0 = H(), range = rangeSec(); scrollY = Math.max(0, Math.min(scrollY, R.height - h0 + 4));
    g.clearRect(0, 0, w0, h0); g.save(); g.beginPath(); g.rect(0, RY, w0, h0); g.clip(); g.translate(0, -scrollY); g.textBaseline = 'middle';
    for (const r of R) {
      g.save(); g.beginPath(); g.rect(LEFT, r.y - 2, w0, r.h + 4); g.clip();
      g.fillStyle = r.k === part ? 'oklch(28% 0.06 62)' : DARK; g.fillRect(LEFT, r.y, w0, r.h);
      if (r.type === 'clips') for (const c of tl.tracks[r.k] || []) clipBox(c, r); else if (r.type === 'sounds') for (const s of r.list) soundBox(s, r);
      else {
        const gain = r.type === 'part' ? level(r.k, '*') : 1, w = total() * pps;
        g.save(); box(X(0), r.y, w, r.h, 5); g.fillStyle = PART[r.k] || COLS[0]; g.globalAlpha = gain ? .8 : .3; g.fill(); g.clip(); g.globalAlpha = 1; wave(r.k, X(0), r.y + 2, w, r.h - 4, 0, total(), gain); g.restore();
        for (const e of levels) if (isRange(e) && e[r.k] != null) { g.fillStyle = e[r.k] < 1 ? 'oklch(30% 0.12 20 / .75)' : 'oklch(60% 0.15 150 / .5)'; g.fillRect(X(e.t0), r.y, (e.t1 - e.t0) * pps, r.h); }
      }
      g.restore(); g.fillStyle = 'oklch(20% 0.02 290)'; g.fillRect(0, r.y, LEFT - 4, r.h); g.fillStyle = INK; g.font = '600 11px ' + FONT; g.fillText(r.label, 10, r.y + r.h / 2, LEFT - 18);
    }
    if (drag?.dropRow) { g.strokeStyle = HOT; g.setLineDash([5, 4]); g.lineWidth = 1; g.strokeRect(LEFT, drag.dropRow.y, w0 - LEFT, drag.dropRow.h); g.setLineDash([]); }
    g.restore();
    g.fillStyle = DARK; g.fillRect(0, 0, w0, RY); g.font = '11px "Geist Mono", "JetBrains Mono", monospace'; g.fillStyle = INK;
    const st = [0.5, 1, 2, 5, 10, 30, 60, 120, 300].find(s => s * pps > 70) || 600;
    for (let q = Math.floor(scroll / st) * st; X(q) < w0; q += st) if (X(q) >= LEFT) { g.fillRect(X(q), RY - 8, 1, 8); g.fillText(fmt(q).replace(/\.\d\d$/, ''), X(q) + 4, 12); }
    g.save(); g.beginPath(); g.rect(LEFT - 6, 0, w0, h0); g.clip();
    const bar = (t, w, col, y = 0) => { g.fillStyle = col; g.fillRect(X(t), y, w, h0); };
    if (range) bar(range[0], (range[1] - range[0]) * pps, 'oklch(80% 0.15 62 / .16)'); for (const f of Object.values(notes.range())) if (f != null) bar(f / fps, 1.5, HOT);
    for (const n of flags()) { g.fillStyle = n.status === 'fixed' ? 'oklch(75% 0.15 150)' : 'oklch(80% 0.16 80)'; if (n.t2 != null) g.fillRect(X(n.t), RY - 3, (n.t2 - n.t) * pps, 3); g.beginPath(); g.arc(X(n.at ?? n.t), RY - 7, 5, 0, 7); g.fill(); }
    if (drag?.snapT != null) bar(drag.snapT, 1, 'oklch(85% 0.12 90)', RY); if (mouse && mouse.x > LEFT && !drag) bar(Tm(mouse.x), 1, '#ffffff44', RY);
    bar(T(), 2, 'oklch(72% 0.18 20)'); const px = X(T()) + 1; g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 6, 0); g.lineTo(px, 9); g.fill(); g.restore();
  }
  const hasWords = (c, r) => isRec(c) && pps > 40 && (r.k[0] === 'A' || !tl.tracks.A1?.length);   // the words are on the voice, or on the picture when there is no voice track
  const flags = () => notes.notes().filter(n => n.status !== 'approved' && (live ? n.file === '~live' : n.file === out.rel));
  function label(txt, x, y) { g.fillStyle = '#fff'; g.font = '11px ' + FONT; g.fillText(txt, Math.max(x, LEFT) + 8, y); }
  function edges(x, r, w) { box(x + 1, r.y, w - 2, r.h, 6); g.strokeStyle = HOT; g.lineWidth = 2.5; g.stroke(); g.fillStyle = HOT; g.fillRect(x + 1, r.y + 5, 4, r.h - 10); g.fillRect(x + w - 5, r.y + 5, 4, r.h - 10); }
  function clipBox(c, r) {
    const x = X(c.at), w = clipLen(c) * pps, k = speedOf(c); if (x > W() || x + w < LEFT) return;
    g.save(); box(x + 1, r.y, w - 2, r.h, 6); g.fillStyle = isRec(c) ? S[c.src]?.col || '#666' : c.text != null ? 'oklch(55% 0.12 60)' : hue(c.anim); g.globalAlpha = c.mute ? .35 : .9; g.fill(); g.clip(); g.globalAlpha = 1;
    if (isRec(c) && r.k[0] === 'A') wave('src:' + c.src, x + 1, r.y + 14, w - 2, r.h - 28, c.in, c.out, c.mute ? 0 : c.gain ?? 1);
    label([c.text != null ? c.text.split('\n')[0] : isRec(c) ? S[c.src]?.name || c.src : c.anim, k !== 1 && k + 'x', c.mute ? 'muted' : c.gain != null && pct(c.gain), c.tr && '◇ ' + c.tr].filter(Boolean).join(' · '), x, r.y + (r.h < 30 ? r.h / 2 : 9));
    if (hasWords(c, r)) { g.font = '12px ' + FONT; g.textAlign = 'center'; for (const wd of S[c.src]?.words || []) if (wd.s >= c.in - 0.01 && wd.e <= c.in + clipLen(c) * k + 0.01) g.fillText(wd.w, x + ((wd.s + wd.e) / 2 - c.in) / k * pps, r.y + r.h - 9); g.textAlign = 'start'; }
    g.restore(); if (sel.has(c.id)) edges(x, r, w);
  }
  function soundBox(s, r) {
    const x = X(s.t), L = sLen(s), w = L * pps, key = 'snd:' + s.src; if (x > W() || x + w < LEFT) return;
    if (!(key in peaks)) { peaks[key] = null; loadPeak(key, proj.path.replace(/[\\/]+$/, '') + '/' + s.src); }
    g.save(); box(x + 1, r.y, w - 2, r.h, 5); g.fillStyle = s.kind === 'music' ? 'oklch(52% 0.11 160)' : 'oklch(52% 0.13 320)'; g.globalAlpha = s.mute ? .35 : .9; g.fill(); g.clip(); g.globalAlpha = 1;
    if (!s.loop) wave(key, x + 1, r.y + 2, w - 2, r.h - 4, s.trim || 0, (s.trim || 0) + L, s.mute ? 0 : s.gain ?? 1); label((s.kind === 'music' ? '♪ ' : '') + s.name, x, r.y + r.h / 2); g.restore(); if (sel.has(s.id)) edges(x, r, w);
  }

  // ---------- timeline: mouse
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top + scrollY, top: e.clientY - r.top }; }, rowAt = y => R.find(r => y >= r.y - 2 && y <= r.y + r.h + 2);
  const startOf = c => c.at ?? c.t, stopOf = c => c.at != null ? end(c) : c.t + sLen(c), any = cid => byId(cid) || sound(cid);
  function hitAt({ x, y }) {
    const row = rowAt(y); if (!row || x < LEFT) return { row };
    for (const c of [...(row.type === 'clips' ? tl.tracks[row.k] || [] : row.list || [])].reverse()) { const a = X(startOf(c)), b = X(stopOf(c)), eg = Math.min(8, (b - a) / 4); if (x >= a && x <= b) return { c, row, edge: x - a < eg ? 'l' : b - x < eg ? 'r' : null }; }
    return { row };
  }
  function snapT(t, skip) { if (!snapOn) return null; let best = null, bd = SNAP_PX / pps; for (const e of [0, T(), ...(rangeSec() || []), ...[...all(), ...sounds].filter(c => !skip.has(c.id)).flatMap(c => [startOf(c), stopOf(c)])]) if (Math.abs(e - t) < bd) { bd = Math.abs(e - t); best = e; } return best; }
  cv.onpointerdown = e => {
    if (e.button) return; cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); const p = pos(e), ruler = p.top < RY, { c, row, edge } = ruler ? {} : hitAt(p);
    if (ruler) { const n = flags().find(n => Math.abs(X(n.at ?? n.t) - p.x) < 7); if (n) return notes.select(n); }
    if (!c) { if (!ruler) { sel.clear(); part = row?.type === 'part' ? row.k : null; } drag = { scrub: p.x >= LEFT }; if (drag.scrub) seekTo(Tm(p.x)); refresh(); return; }
    part = null; if (e.shiftKey || e.ctrlKey) sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); else if (!sel.has(c.id)) sel = new Set([c.id]);
    // what moves together: the selection (only the clip itself for a trim), with the tied face/voice unless Alt
    const group = new Set(edge ? [c.id] : sel); if (!e.altKey) for (const cid of [...group]) { const q = partner(byId(cid)); if (q) group.add(q.id); }
    if (group.has(c.id)) drag = { c, row, edge, x0: p.x, y0: p.y, group: [...group], o: Object.fromEntries([...group].map(cid => [cid, { ...any(cid) }])), alt: e.altKey, before: state(), lanes: packLanes(sounds, sLen) };
    showTab('props'); refresh();
  };
  cv.onpointermove = e => {
    mouse = pos(e);
    if (!drag) { const x = hitAt(mouse); cv.style.cursor = x.edge ? 'ew-resize' : x.c ? 'grab' : 'default'; draw(); return; }
    if (drag.scrub != null) { if (drag.scrub) seekTo(Tm(mouse.x)); return; }
    if (!drag.moved && Math.hypot(mouse.x - drag.x0, mouse.y - drag.y0) < 4) return; drag.moved = true;
    const skip = new Set(drag.group), o = drag.o[drag.c.id]; let dt = (mouse.x - drag.x0) / pps;
    if (drag.edge) {
      const at = drag.edge === 'l' ? startOf(o) : stopOf(o); drag.snapT = snapT(at + dt, skip); if (drag.snapT != null) dt = drag.snapT - at;
      for (const cid of drag.group) {
        const c = byId(cid), w = drag.o[cid]; if (c) { trimClip(c, w, drag.edge, dt, { srcDur: S[c.src]?.dur || Infinity, animLen: names.anims[c.anim] || Infinity }); continue; }
        const q = sound(cid), L = sLen(w), trim = w.trim || 0;
        if (drag.edge === 'l') { const d = Math.min(Math.max(dt, -trim, -w.t), L - 0.05); q.t = r3(w.t + d); q.trim = r3(trim + d); q.len = r3(L - d); } else q.len = r3(Math.min(Math.max(0.05, L + dt), w.loop ? Infinity : (w.dur || Infinity) - trim));
      }
    } else {
      const a = snapT(startOf(o) + dt, skip), b = a == null ? snapT(stopOf(o) + dt, skip) : null; drag.snapT = a ?? b; if (a != null) dt = a - startOf(o); else if (b != null) dt = b - stopOf(o);
      dt = Math.max(dt, -Math.min(...drag.group.map(cid => startOf(drag.o[cid]))));
      for (const cid of drag.group) { const c = any(cid), w = drag.o[cid]; if (c.at != null) c.at = r3(w.at + dt); else c.t = r3(w.t + dt); }
      const r = rowAt(mouse.y); drag.dropRow = r?.type === 'clips' && drag.row.type === 'clips' && r.k !== drag.row.k && r.k[0] === drag.row.k[0] ? r : null;
    }
    preview(); draw();
  };
  cv.onpointerup = cv.onpointercancel = () => {
    const d = drag; drag = null; if (!d?.moved) return draw();
    if (d.dropRow) { const l = tl.tracks[d.row.k]; l.splice(l.indexOf(d.c), 1); (tl.tracks[d.dropRow.k] ||= []).push(d.c); }
    if (d.alt && !d.edge && d.c.link) unlink(d.c);
    settle(tl, new Set(d.group), splitId); sortTracks(); if (state() === d.before) return draw(); past.push(d.before); future = []; changed();
  };
  cv.onpointerleave = () => { mouse = null; draw(); };
  cv.ondblclick = e => { mouse = pos(e); const { c, row } = hitAt(mouse); if (!c || !hasWords(c, row) || mouse.y < row.y + row.h / 2) return; const s = c.in + (Tm(mouse.x) - c.at) * speedOf(c), w = S[c.src].words.find(w => s >= w.s - 0.03 && s <= w.e + 0.03); if (w) openWord(c, w, row); };
  listen(cv, 'wheel', e => { e.preventDefault(); const p = pos(e); if (e.ctrlKey) return zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, Math.max(0, Tm(p.x))); if (p.x < LEFT || e.shiftKey) scrollY += e.deltaY || e.deltaX; else scroll = Math.max(0, Math.min(total(), scroll + (e.deltaY + e.deltaX) / pps)); draw(); }, { passive: false });
  // sounds from the library, or sound files from a folder, dropped on the timeline
  cv.ondragover = e => { if (live && [...e.dataTransfer.types].some(t => t === 'application/x-vh-sound' || t === 'Files')) e.preventDefault(); };
  cv.ondrop = e => { e.preventDefault(); const t = Math.max(0, Tm(pos(e).x)), j = e.dataTransfer.getData('application/x-vh-sound'); if (j) addSound(JSON.parse(j), t); else addFiles([...e.dataTransfer.files], t); };
  function dragFromBin(e, what, name) {
    if (e.button) return; let gh = null; const x0 = e.clientX, y0 = e.clientY;
    const mv = ev => { if (!gh) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; gh = h('div', { class: 'rc-ghost' }, name); document.body.append(gh); } gh.style.left = ev.clientX + 10 + 'px'; gh.style.top = ev.clientY + 10 + 'px'; };
    const up = ev => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (!gh) return; gh.remove(); const p = pos(ev), row = rowAt(p.y); if (row?.type !== 'clips' || p.top < 0 || p.x < LEFT || p.x > W()) return; edit(() => dropClip(what, row.k, snapT(Tm(p.x), new Set()) ?? Tm(p.x))); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  // ---------- keys: the ones CapCut uses
  listen(document, 'keydown', e => {
    if (e.target.closest?.('input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable]') || document.querySelector('dialog[open], .modal')) return;
    const k = e.key.toLowerCase(), go = fn => { e.preventDefault(); fn(); };
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') go(e.shiftKey ? redo : undo); else if (k === 'y') go(redo);
      else if (live && k === 'a') go(() => { sel = new Set([...all(), ...sounds].map(c => c.id)); refresh(); }); else if (live && k === 'v') go(() => paste(T())); else if (sel.size && k === 'c') go(copySel); else if (sel.size && k === 'x') go(() => { copySel(); del(); }); else if (sel.size && k === 'd') go(duplicate);
      else if (hasTl && (k === 'k' || k === 'b')) go(splitHere); else if (hasTl && k === 'l') go(() => { const c = [...sel].map(byId).find(c => c?.link); if (c) edit(() => unlink(c)); });
      return;
    }
    const slide = e.target.matches?.('input[type=range]');
    if (k === ' ' && !e.target.matches?.('button, [role=button], input')) go(toggle); else if (!slide && (k === 'arrowleft' || k === 'arrowright')) go(() => { stop(); seekTo((Math.floor(T() * fps + 1e-3) + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1) + 0.01) / fps); });
    else if (!slide && k === 'home') go(() => seekTo(0)); else if (!slide && k === 'end') go(() => seekTo(total())); else if (k === 'i') markRange('a'); else if (k === 'o') markRange('b');
    else if (k === 'm') go(() => notes.noteOn()); else if (k === 'n') notes.setTool('pin'); else if (k === 'p') notes.setTool('pen'); else if (k === 'v') notes.setTool('cursor');
    else if (k === 'escape') { notes.setTool('cursor'); notes.setRange(null, null); sel.clear(); part = null; refresh(); }
    else if ((k === 'delete' || k === 'backspace') && live) go(() => del(e.shiftKey));
    else if (!hasTl) return;
    else if (k === 'c') { const c = mouse && mouse.top > RY && hitAt(mouse).c, t = mouse && Tm(mouse.x); if (c?.at != null) edit(() => splitAt(c, t).length > 0); else splitHere(); }
    else if (k === 'q') trimHere('l'); else if (k === 'w') trimHere('r'); else if (k === 's') snapBtn.click();
    else if (!slide && (k === 'arrowup' || k === 'arrowdown')) go(() => { const P = cutPoints(tl), t = T(); stop(); seekTo(k === 'arrowup' ? P.findLast(x => x < t - 0.02) ?? 0 : P.find(x => x > t + 0.02) ?? total()); });
  });

  // ---------- drawing the page again
  function refresh() {
    const r = rangeSec(); root.style.setProperty('--ed-tl', Math.min(Math.max(150, rows().height + 4), Math.round(innerHeight * 0.42)) + 'px');
    rangeEl.replaceChildren(...(r ? [h('b', {}, `${(r[1] - r[0]).toFixed(1)} s`), B('📝 Note on it', `Tell ${agentName()} what to change between Start and End`, () => notes.noteOn(...r)), ...(hasTl || !live ? [B('✂ Remove', 'Cut this part out', cutRange)] : []), B('🔇 Mute', 'Silence this part', () => live ? (sel.clear(), muteSel()) : videoCut('mute')), B('✕', 'Clear the range (Esc)', () => { notes.setRange(null, null); refresh(); })] : []));
    fillProps(); fillCaps(); draw();
  }
  function place() {   // the picture as big as its box allows
    const r = stage.getBoundingClientRect(), w0 = src.videoWidth || out?.w || 16, h0 = src.videoHeight || out?.h || 9, k = Math.min(r.width / w0, r.height / h0); if (!(k > 0)) return;
    const w = Math.floor(w0 * k), hh = Math.floor(h0 * k), d = devicePixelRatio; screen.style.width = w + 'px'; screen.style.height = hh + 'px'; if (live) src.fit(w); notes.ov.width = w * d; notes.ov.height = hh * d; notes.redraw();
  }
  // the film's code as loaded, so a file written again with the same content does not reload the page
  const code = new Map(), codeOf = async f => { try { const r = await fetch(`/live/${id}/${f}`, { cache: 'no-store' }); return r.ok ? await r.text() : null; } catch { return null; } };
  async function remember() { const base = `/live/${id}/`; for (const s of src.win?.document.scripts || []) { const u = s.src && new URL(s.src); if (u && u.pathname.startsWith(base)) { const f = decodeURIComponent(u.pathname.slice(base.length)); code.set(f, await codeOf(f)); } } }
  listen(src, 'loadedmetadata', () => { place(); if (live) { if (hasTl) li.dur = total(); drawn.clear(); if (statusEl.textContent.startsWith('preview:')) setStatus('saved'); if (src.win?.VH) names = src.win.VH.names(); fillMedia(); preview(); remember(); } tcEl.textContent = clock(); fit(); refresh(); });
  listen(src, 'play', () => { playBtn.textContent = '⏸'; }); listen(src, 'pause', () => { playBtn.textContent = '▶'; });
  if (live) offs.push(onHubEvent('live-changed', async ev => {
    if (ev?.project !== id) return; const files = ev.files || [], own = f => /^timeline\.(js|json)$/.test(f);
    // the agent changed the timeline: take it, unless it is our own save coming back
    if (hasTl && files.some(own) && !busySave && !timers.tl && !drag) await takeTheirs().catch(() => { });
    const rest = files.filter(f => !own(f)); if (files.length && !rest.length) return;
    if (rest.length && rest.every(f => /\.(wav|mp3|m4a|json)$/i.test(f))) { src.reloadAudio(); loadPeaks(); return; }
    let same = rest.length > 0; for (const f of rest) { if (/\.(wav|json)$/i.test(f)) continue; const now = /\.(js|mjs|css|html)$/i.test(f) ? await codeOf(f) : null; if (now == null || now !== code.get(f)) same = false; }
    if (same || !alive) return;
    const fresh = await api(`/api/project/${id}/live`).catch(() => null); if (fresh?.ok && alive) { src.reload(fresh); if (hasTl) li.dur = total(); }
  }));

  async function approve() {
    approveBtn.disabled = true; if (timers.tl) { clearTimeout(timers.tl); delete timers.tl; await saveTl(); }
    await tell('editor', `Edit Hub: cut approved on "${proj.title}" (${proj.path}). Its timeline.json is the cut. Add the animations as clips on V2+ and the sound effects (read the timeline with hub_timeline), then open it on the Edit page with hub_live. No render.`); approveBtn.disabled = false;
  }
  // ---------- start
  saved = keyOf();
  if (live) {
    const [i, tw] = await Promise.all([api(`/api/project/${id}/sound-info`).catch(() => info), api(`/api/project/${id}/tweaks`).catch(() => ({}))]);
    info = { ...i, channels: i.channels || [] }; sounds = tw?.audio?.clips || []; levels = tw?.sound || []; noise = tw?.noise || 0; saved = keyOf();
    if (info.mode === 'none') soundsEl.replaceChildren(h('p', { class: 'dim' }, info.reason || 'This film has no sound file.'));
    else { const library = createLibrary({ onAdd: x => addSound(x), onFile: pickFile }); soundsEl.replaceChildren(library.el); offs.push(() => library.destroy()); }
  }
  setStatus('saved'); if (building) onBuild(first.build); loadPeaks(); for (const k of srcIds) loadPeak('src:' + k, S[k].path); fillMedia(); refresh(); tcEl.textContent = clock();
  const ro = new ResizeObserver(() => { fit(); place(); }); ro.observe(wrap); ro.observe(stage);
  let raf = 0, was = -1;
  (function tick() { if (!alive) return; raf = requestAnimationFrame(tick); const t = T(); if (t === was) return; was = t; tcEl.textContent = clock(); if (isPlaying() && X(t) > W() - 40) scroll += (W() - LEFT - 80) / pps; draw(); })();
  // leaving: what was not saved yet is saved now
  return () => {
    for (const [k, fn] of [['tl', saveTl], ['caps', saveCaps], ['snd', saveSnd]]) if (timers[k]) { clearTimeout(timers[k]); fn(); }
    alive = false; cancelAnimationFrame(raf); clearTimeout(pollTimer); ro.disconnect(); for (const f of offs) f(); notes.destroy();
    if (live) src.destroy(); else { src.pause(); src.removeAttribute('src'); src.load(); }
  };
}
