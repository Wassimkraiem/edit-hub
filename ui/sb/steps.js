// The storyboard page inside Edit Hub (it is the claude-edit harness page): the film is ?p=<project id>, its files are
// served under /live/<id>/, and the chain links open Edit Hub's own pages in the main window.
import { h, api } from './kit.js';
export const P = new URLSearchParams(location.search).get('p') || '';
export const FILM = `/live/${P}/`;
export const SB = `/api/project/${P}/storyboard`;
const top = hash => { (window.top || window).location.hash = hash; };
export async function mountSteps() {
  const [rc, sb] = await Promise.all([api(`/api/project/${P}/roughcut`).catch(() => ({ none: true })), api(SB).catch(() => ({ none: true }))]);
  document.head.append(h('style', {}, `.steps{height:40px;display:flex;align-items:center;gap:6px;padding:0 14px;border-bottom:1px solid var(--color-rule);font:13px var(--font-body)}
.steps a{padding:4px 12px;border-radius:99px;color:var(--color-ink-2);border:1px solid transparent;cursor:pointer}.steps a.on{border-color:var(--color-accent);color:var(--color-ink)}.steps i{width:18px;height:1px;background:var(--color-rule-2)}`));
  const link = (name, on, go, st) => h('a', { class: on ? 'on' : '', onclick: go, title: st || '' }, (st === 'approved' ? '✓ ' : '') + name);
  document.body.prepend(h('nav', { class: 'steps', 'aria-label': 'Editing steps' },
    link('Rough cut', false, () => top(`#/editor/${P}/~cut`), rc.status), h('i'), link('Storyboard', true, null, sb.status), h('i'), link('Edit', false, () => top(`#/editor/${P}`)), h('i'), link('Render', false, () => top(`#/p/${P}`))));
  document.documentElement.style.setProperty('--rc-top', '40px');
  return { title: sb.title || '' };
}
export const goNext = (_, ms = 1400) => setTimeout(() => top(`#/p/${P}`), ms);
export function waitFor(page, key, text) {
  page.append(h('div', { class: 'empty' }, h('p', { style: { fontSize: '16px', color: 'var(--color-ink)' } }, text), h('p', {}, 'This page loads by itself when it is ready.')));
  const t = setInterval(async () => { try { if (!(await api(SB)).none) { clearInterval(t); location.reload(); } } catch { } }, 3000);
}
