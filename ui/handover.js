// "Continue in another chat": the credits ran out, another account or agent goes on with this film
import { h, api, toast, confirmBox } from './app.js';

// the edit, in words any agent can start from (GET …/handoff, server/events.js), at any stage
export async function handOver(id) {
  try {
    const j = await api(`/api/project/${id}/handoff`), ta = h('textarea', { class: 'ed-hand', readonly: true, rows: 12, 'aria-label': 'Message for the other chat', value: j.text });
    const copy = h('button', { class: 'primary', onclick: async () => { try { await navigator.clipboard.writeText(j.text); copy.textContent = '✓ Copied'; } catch { ta.focus(); ta.select(); toast('Press Ctrl+C to copy.'); } } }, 'Copy');
    await confirmBox('Continue in another chat', h('div', { class: 'ed-handbox' }, h('p', {}, 'Paste this in any agent that can work on this computer: another Claude account, Codex, and so on. The edit, your notes and what was decided are in the film\'s folder, so nothing is lost. After that, your notes go to that chat.'), ta,
      h('div', { class: 'row' }, copy, j.canOpen ? h('button', { onclick: async e => { e.target.disabled = true; try { await api(`/api/project/${id}/handoff/open`, { method: 'POST' }); toast('A new Claude window is opening.'); } catch (x) { toast(x.message, true); } } }, 'Open a new Claude window') : null)), 'Done');
  } catch (e) { toast(e.message, true); }
}
