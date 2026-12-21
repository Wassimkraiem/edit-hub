// Notes on the Edit page: draw on the picture (pen, arrow, box, circle, words, point), write a note on this frame or on
// a range, and send them to the agent. The list is the shared notes panel (ui/review/notes.js), the shapes
// ui/review/shapes.js. One note is written at a time: moving to another frame keeps it as an unsaved draft.
import { h, api, toast, onHubEvent, TC } from './app.js';
import { createNotesPanel } from './review/notes.js';
import { COLORS, paint, bbox, hit } from './review/shapes.js';

const TOOLS = [['cursor', '➤', 'Select (V)'], ['pin', '📍', 'Point at something (N)'], ['pen', '✎', 'Pen (P)'], ['arrow', '↗', 'Arrow'], ['rect', '▭', 'Box'], ['ellipse', '◯', 'Circle'], ['text', 'T', 'Words on the picture'], ['eraser', '⌫', 'Remove a drawing']];

// src: the player (a <video> or createLiveSource); file: '~live' or the rendered version; cursor: what a press on the
// picture does when no drawing tool is on; onShow: bring the Notes tab to the front; onChange: the timeline draws again
export function createNotes({ id, src, live, file, fps, cursor, onShow, onChange, pushUndo }) {
  let notes = [], tool = 'cursor', color = COLORS[0], draft = null, parked = [], selected = null, range = { a: null, b: null }, shape = null, wordsAt = null;
  // playing: the frame really on screen; paused: where the user went, also while that frame is still being drawn
  const now = () => src.paused ? src.currentTime : src.displayedTime ?? src.currentTime, frameNow = () => Math.floor(now() * fps + 1e-4);
  const rangeOk = () => range.a != null && range.b != null && range.b >= range.a;
  const ov = h('canvas', { class: 'ed-ov' }), o = ov.getContext('2d');
  const words = h('input', { class: 'ed-words', hidden: true, dir: 'auto', placeholder: 'Type, then Enter' });

  const panel = createNotesPanel({
    projectId: id, notes: () => notes, file: () => file, seek: t => { src.pause(); src.currentTime = t; }, selectNote: n => { selected = n; onShow(); panel.render(); panel.scrollTo(n); redraw(); },
    selected: () => selected, fps: () => fps, chunkSec: () => null, dur: () => src.duration, time: now, draft: () => draft, atDraft: () => draft && frameNow() === draft.frame,
    parkedDrafts: () => parked, restoreDraft, gotoDraft: () => draft && seekFrame(draft.frame), cancelDraft, saveDraft,
    startTour: () => { const n = notes.find(x => x.status === 'fixed'); if (n) { selected = n.id; src.pause(); src.currentTime = n.at ?? n.t; panel.render(); panel.scrollTo(n.id); } },
    liveCapture: live ? (a, b) => ({ start: src.capture((a + 0.5) / fps), end: src.capture((b + 0.5) / fps) }) : null,
    range: () => range, rangeOk, setRange, frame: frameNow,
    parseFrame: v => { const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(String(v).trim()); return m ? Math.round((+m[1] * 60 + +m[2]) * fps) : /^\d+$/.test(String(v).trim()) ? +v : null; },
    playRange: n => { src.currentTime = n.t; src.play(); stopAt = n.t2; }, changed: refresh, removeNote: nid => { notes = notes.filter(n => n.id !== nid); refresh(); }, reloadNotes: load,
  });
  let stopAt = null;
  function refresh() { panel.render(); onChange(); redraw(); }
  async function load() { notes = await api(`/api/project/${id}/notes`); refresh(); panel.refreshOld(); }
  const seekFrame = f => { src.pause(); src.currentTime = (f + 0.5) / fps; };
  function setRange(a, b) { range = a != null && b != null && b < a ? { a: b, b: a } : { a, b }; panel.updateComposer(); onChange(); }

  // ---------- the note being written
  const empty = d => !(d.text || '').trim() && !d.shapes.length;
  function park() { if (draft && !empty(draft)) parked.push({ draft, range: { ...range } }); draft = null; panel.closeComposer(); panel.renderDrafts(); }
  function restoreDraft(e) { park(); parked = parked.filter(x => x !== e); draft = e.draft; range = { ...e.range }; seekFrame(draft.frame); onShow(); panel.openComposer(); panel.renderDrafts(); onChange(); redraw(); }
  function ensure(focus = true) {
    const t = now(); if (live) src.pauseAt(t); else src.pause();
    const frame = Math.floor(t * fps + 1e-4); onShow();
    if (draft?.frame === frame) { if (focus) panel.focusText(); return draft; }
    if (draft && empty(draft)) draft = null; else park();
    draft = { t, frame, shapes: [], kind: 'visual', text: '', useRange: rangeOk() && frame >= range.a && frame <= range.b ? true : null };
    panel.closeComposer(); panel.openComposer(focus); if (focus) panel.focusText(); redraw(); return draft;
  }
  function cancelDraft() { draft = null; words.hidden = true; panel.closeComposer(); setTool('cursor'); redraw(); }
  const jpeg = c => new Promise(ok => setTimeout(() => { try { ok(c.toDataURL('image/jpeg', 0.9)); } catch { ok(null); } }, 0));
  async function saveDraft() {
    const d = draft; if (!d) return;
    const r = d.useRange && rangeOk() ? { ...range } : null, tAt = (d.frame + 0.5) / fps, at = f => (f + 0.5) / fps;
    let strokes = null;
    if (d.shapes.length) { const c = h('canvas', { width: 1280, height: 2 * Math.round(640 * (src.videoHeight || 9) / (src.videoWidth || 16)) }); paint(c.getContext('2d'), numbered(d.shapes), c.width, c.height); strokes = c.toDataURL('image/png'); }
    const shots = live ? { frame: src.snap(tAt), ...(r ? { start: src.snap(at(r.a)), end: src.snap(at(r.b)) } : {}) } : {};
    const b = d.shapes.length ? bbox(d.shapes) : null, pad = d.shapes.every(x => x.type === 'pin') ? 0.08 : 0;
    const body = { file, t: r ? at(r.a) : tAt, t2: r ? at(r.b) : null, at: r ? tAt : null, kind: d.kind, layer: null, text: (d.text || '').trim(), drawing: d.shapes, region: b && [Math.max(0, b[0] - pad), Math.max(0, b[1] - pad), Math.min(1, b[2] + pad), Math.min(1, b[3] + pad)], images: { strokes }, fps };
    draft = null; panel.closeComposer(); setTool('cursor');   // it leaves the box at once and comes back if it cannot be saved
    try {
      for (const [k, c] of Object.entries(shots)) if (c) body.images[k] = await jpeg(c);
      const n = await api(`/api/project/${id}/notes`, { method: 'POST', body });
      put(n); selected = n.id; if (r) setRange(null, null); refresh(); toast(`Note #${n.id} saved. Send your notes when you are done.`);
    } catch (e) { toast('Could not save: ' + e.message, true); parked.push({ draft: d, range: r || { a: null, b: null } }); panel.renderDrafts(); redraw(); }
  }
  const put = n => { const i = notes.findIndex(x => x.id === n.id); if (i < 0) notes.push(n); else { for (const k of Object.keys(notes[i])) delete notes[i][k]; Object.assign(notes[i], n); } };

  // ---------- drawing over the picture
  const nextId = () => notes.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  const numbered = (shapes, num = nextId()) => shapes.map(s => s.type === 'pin' ? { ...s, num } : s);
  const shownAt = (n, t) => (n.file === '~live') === !!live && Math.abs(t - (n.at ?? n.t)) < 0.35 || (n.t2 != null && t >= n.t && t <= n.t2);
  function redraw() {
    const W = ov.width, H = ov.height, t = now(); o.clearRect(0, 0, W, H);
    for (const n of notes) if (!['approved'].includes(n.status) && shownAt(n, t)) paint(o, numbered(n.drawing || [], n.id), W, H, n.id === selected ? 1 : 0.7);
    if (draft && frameNow() === draft.frame) paint(o, numbered(draft.shapes), W, H);
    if (shape) paint(o, [shape], W, H);
  }
  const at = e => { const r = ov.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(x => Math.max(0, Math.min(1, x))); };
  const add = s => { const d = draft; pushUndo(() => { d.shapes = d.shapes.filter(x => x !== s); redraw(); panel.updateComposer(); }, () => { d.shapes.push(s); redraw(); panel.updateComposer(); }); d.shapes.push(s); panel.updateComposer(); redraw(); };
  ov.onpointerdown = e => {
    if (e.button) return; const pt = at(e); ov.setPointerCapture(e.pointerId);
    if (tool === 'cursor') { const t = now(), n = notes.find(x => shownAt(x, t) && x.status !== 'approved' && hit(x.drawing || [], pt, 0.03) >= 0); if (n) { selected = n.id; onShow(); panel.render(); panel.scrollTo(n.id); redraw(); } else cursor(pt, e, ov); return; }
    ensure(false);
    if (tool === 'eraser') { const i = hit(draft.shapes, pt); if (i >= 0) { draft.shapes.splice(i, 1); redraw(); panel.updateComposer(); } return; }
    if (tool === 'text') { wordsAt = pt; return; }
    shape = { type: tool, color, width: 2, pts: [pt] }; redraw();
  };
  ov.onpointermove = e => { if (!shape) return; const q = at(e); if (shape.type === 'pen') shape.pts.push(q); else if (shape.type !== 'pin') shape.pts = [shape.pts[0], q]; redraw(); };
  ov.onpointerup = e => {
    if (wordsAt) { words.hidden = false; words.value = ''; words.style.left = wordsAt[0] * 100 + '%'; words.style.top = wordsAt[1] * 100 + '%'; words.style.color = color; words.focus(); return; }
    if (!shape) return;
    const q = at(e), s = shape; shape = null;
    if (Math.hypot(q[0] - s.pts[0][0], q[1] - s.pts[0][1]) < 0.006) { s.type = 'pin'; s.pts = [s.pts[0]]; }   // a click with any tool is a point
    add(s); panel.focusText();
  };
  ov.onpointercancel = () => { shape = null; wordsAt = null; redraw(); };
  words.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') words.blur(); else if (e.key === 'Escape') { words.value = ''; words.blur(); } };
  words.onblur = () => { const txt = words.value.trim(), p = wordsAt; words.hidden = true; wordsAt = null; if (txt && p && draft) { add({ type: 'text', color, size: 2, pts: [p], text: txt }); panel.focusText(); } };

  const btns = {}, strip = h('div', { class: 'ed-tools', role: 'toolbar', 'aria-label': 'Draw on the picture' },
    ...TOOLS.map(([k, icon, title]) => btns[k] = h('button', { title, 'aria-label': title, 'aria-pressed': 'false', onclick: () => setTool(k) }, icon)),
    h('span', { class: 'ed-cols' }, ...COLORS.map(c => h('button', { class: 'ed-col', title: 'Colour', 'aria-label': 'Colour ' + c, style: { background: c }, onclick: e => { color = c; for (const b of e.currentTarget.parentElement.children) b.classList.toggle('on', b === e.currentTarget); } }))));
  strip.querySelector('.ed-col').classList.add('on');
  function setTool(k) { tool = k; for (const [n, b] of Object.entries(btns)) { b.classList.toggle('on', n === k); b.setAttribute('aria-pressed', String(n === k)); } ov.style.cursor = k === 'cursor' ? 'default' : 'crosshair'; }
  setTool('cursor');

  const onTime = () => { if (stopAt != null && src.currentTime >= stopAt) { stopAt = null; src.pause(); } redraw(); };
  src.addEventListener('timeupdate', onTime); src.addEventListener('seeked', onTime);
  // a note changed on the hub (its pictures are ready, the agent fixed it): only this film's
  const off = onHubEvent('note', ev => {
    if (ev?.project !== id) return;
    if (ev.removed != null) { notes = notes.filter(n => n.id !== ev.removed); refresh(); } else if (ev.note) { put(ev.note); refresh(); } else if (ev.bulk) load().catch(() => { });
  });
  load().catch(e => toast(e.message, true));
  return {
    panel, ov, words, strip, redraw, setTool, setRange, range: () => range, rangeOk, notes: () => notes, frameNow, tool: () => tool,
    // a note about [a, b] seconds, with words already typed for the user when the page has something to say
    noteOn(a, b, text = '') { if (a != null) { setRange(Math.floor(a * fps), Math.max(Math.floor(a * fps), Math.ceil(b * fps) - 1)); if (now() < a || now() > b) { src.currentTime = a; } } const d = ensure(); if (a != null) d.useRange = true; if (text && !d.text) { d.text = text; panel.closeComposer(); panel.openComposer(); } panel.updateComposer(); panel.focusText(); },
    select: n => { selected = n.id; onShow(); src.pause(); src.currentTime = n.at ?? n.t; panel.render(); panel.scrollTo(n.id); },
    destroy() { off(); src.removeEventListener('timeupdate', onTime); src.removeEventListener('seeked', onTime); },
  };
}
