// Film tabs, like browser tabs: every film opened in the preview gets a tab at the top of Edit Hub; click one to switch
// to it (each tab is the full preview: notes, Render), ✕ closes it. The open tabs are remembered in this browser.
import { h, api } from './app.js';

const KEY = 'eh.filmTabs';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const save = t => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { } };
let titles = null;   // project id → title, fetched once
const titleOf = id => (titles ||= api('/api/projects').then(j => Object.fromEntries((j.projects || j).map(p => [p.id, p.title]))).catch(() => ({}))).then(m => m[id] || id);

// the bar for the page being shown: a review page opens (or updates) its film's tab
export function tabsBar(name, args) {
  let tabs = load();
  const cur = name === 'review' && /^[0-9a-f]{12}$/.test(args[0] || '') ? args[0] : null;
  if (cur) {
    const t = tabs.find(x => x.id === cur);
    if (t) t.hash = location.hash; else tabs.push({ id: cur, hash: location.hash });
    save(tabs);
  }
  const bar = h('nav', { class: 'filmtabs', 'aria-label': 'Open films' });
  if (!tabs.length) { bar.hidden = true; return bar; }
  const close = (e, id) => {
    e.preventDefault(); e.stopPropagation();
    const i = tabs.findIndex(x => x.id === id); tabs = tabs.filter(x => x.id !== id); save(tabs);
    if (id === cur) location.hash = (tabs[Math.min(i, tabs.length - 1)]?.hash) || '#/';
    else { e.target.closest('.filmtab')?.remove(); if (!tabs.length) bar.hidden = true; }
  };
  for (const t of tabs) {
    const label = h('span', { class: 'filmtab-name' }, '…'); titleOf(t.id).then(s => { label.textContent = s; label.parentElement.title = s; });
    bar.append(h('a', { class: 'filmtab' + (t.id === cur ? ' on' : ''), href: t.hash, 'aria-current': t.id === cur ? 'page' : null }, label,
      h('button', { class: 'filmtab-x', 'aria-label': 'Close tab', title: 'Close tab', onclick: e => close(e, t.id) }, '✕')));
  }
  return bar;
}
