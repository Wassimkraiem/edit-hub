// local addition: phone access. phonePage (on this computer): turn it on, see the address, add the people who may use
// it with their PIN and their role on each channel. loginPage: the sign-in a phone sees first. approvalsPage: the
// working Director's open questions (plan approvals), for an approver on a phone.
import { h, api, toast } from './app.js';

const ROLE_TEXT = { '': 'No access', reviewer: 'Reviewer: watch and leave notes', approver: 'Approver: also approve plans', producer: 'Producer: also render and post' };

export async function phonePage(page) {
  page.append(h('h1', {}, 'Phone access'));
  const body = h('div', { class: 'cw-kit' }, h('p', { class: 'dim' }, 'Loading…')); page.append(body);
  async function draw() {
    let s; try { s = await api('/api/remote/status'); } catch (e) { body.replaceChildren(h('p', { class: 'cw-bad' }, e.message)); return; }
    const on = h('input', { type: 'checkbox' }); on.checked = s.on;
    on.onchange = async () => { try { await api('/api/remote/on', { method: 'PUT', body: { on: on.checked } }); draw(); } catch (e) { toast(e.message, true); } };
    const where = !s.ip
      ? h('p', {}, 'Tailscale is not running on this computer. Install Tailscale, sign in, then come back: Edit Hub finds its address by itself within a minute.')
      : s.on ? h('p', {}, 'On your phone (with Tailscale on), open ', h('b', {}, s.url), s.listening ? '' : ' (starting…)')
        : h('p', { class: 'dim' }, 'Off. Edit Hub answers only on this computer.');
    const people = s.people.map(p => personRow(s, p, draw));
    body.replaceChildren(
      h('p', { class: 'dim' }, 'Edit Hub stays on this computer. With phone access on, it also answers on your private Tailscale network (your devices and the people you share it with), never on the public internet, and everyone signs in with a name and PIN.'),
      h('label', { class: 'cw-tool' }, on, 'Phone access on'), where,
      h('h2', {}, 'People'),
      people.length ? h('div', { class: 'cw-people' }, people) : h('p', { class: 'dim' }, 'Nobody yet. Add yourself as the owner first, then the people you invite.'),
      h('h2', {}, 'Add someone'), personRow(s, null, draw));
  }
  draw();
}

function personRow(s, p, done) {
  const name = h('input', { type: 'text', value: p?.name || '', placeholder: 'Name', 'aria-label': 'Name' });
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', placeholder: p ? 'New PIN (leave empty to keep)' : 'PIN, 6 to 12 digits', 'aria-label': 'PIN' });
  const owner = h('input', { type: 'checkbox' }); owner.checked = !!p?.owner;
  const roles = s.channels.map(c => {
    const sel = h('select', { 'aria-label': 'Role on ' + c.name }, Object.entries(ROLE_TEXT).map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = (p?.roles?.[c.dir] || '') === v; return o; }));
    sel.dataset.dir = c.dir;
    return h('label', { class: 'cw-role' }, h('span', {}, c.name), sel);
  });
  const roleBox = h('div', { class: 'cw-roles' }, roles); roleBox.hidden = owner.checked;
  owner.onchange = () => { roleBox.hidden = owner.checked; };
  const save = h('button', { class: 'primary', type: 'button', onclick: async () => {
    const r = Object.fromEntries(roles.map(l => l.querySelector('select')).filter(x => x.value).map(x => [x.dataset.dir, x.value]));
    try { await api('/api/remote/people', { method: 'POST', body: { id: p?.id, name: name.value, pin: pin.value, owner: owner.checked, roles: r } }); toast(p ? 'Saved.' : 'Added. Give them the address and their PIN.'); done(); } catch (e) { toast(e.message, true); }
  } }, p ? 'Save' : 'Add');
  const remove = p ? h('button', { type: 'button', onclick: async () => { if (!confirm(`Remove ${p.name}? They are signed out at once.`)) return; try { await api('/api/remote/people/remove', { method: 'POST', body: { id: p.id } }); done(); } catch (e) { toast(e.message, true); } } }, 'Remove') : '';
  return h('div', { class: 'cw-person' }, h('div', { class: 'cw-row' }, name, pin), h('label', { class: 'cw-tool' }, owner, 'Owner (you): everything except the terminal and these settings'), roleBox, h('div', { class: 'cw-row' }, save, remove));
}

export function loginPage(page) {
  const name = h('input', { type: 'text', autocomplete: 'username', placeholder: 'Your name', 'aria-label': 'Your name' });
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', placeholder: 'PIN', 'aria-label': 'PIN' });
  const go = async e => {
    e.preventDefault();
    try { await api('/api/remote/login', { method: 'POST', body: { name: name.value, pin: pin.value } }); location.hash = '#/'; location.reload(); } catch (x) { toast(x.message, true); pin.value = ''; pin.focus(); }
  };
  page.append(h('form', { class: 'cw-kit cw-login', onsubmit: go }, h('h1', {}, 'Edit Hub'), h('p', { class: 'dim' }, 'Sign in with the name and PIN you were given.'), name, pin, h('button', { class: 'primary', type: 'submit' }, 'Sign in')));
  setTimeout(() => name.focus(), 0);
}

export async function approvalsPage(page) {
  page.append(h('h1', {}, 'Approvals'));
  const box = h('div', {}, h('p', { class: 'dim' }, 'Loading…')); page.append(box);
  async function draw() {
    let r; try { r = await api('/api/remote/asks'); } catch (e) { box.replaceChildren(h('p', { class: 'cw-bad' }, e.message)); return; }
    if (!r.asks.length) { box.replaceChildren(h('p', { class: 'dim' }, `Nothing waits for you${r.channel ? ' on ' + r.channel : ''}. When the Director asks to approve a plan, it shows here.`)); return; }
    box.replaceChildren(h('p', { class: 'dim' }, r.channel ? 'From the ' + r.channel + ' Director' : ''), ...r.asks.map(a => askForm(a, draw)));
  }
  draw();
  const t = setInterval(draw, 15000);
  return () => clearInterval(t);
}
function askForm(a, done) {
  const groups = a.questions.map(q => {
    const rec = (q.options || []).findIndex(o => /recommended/i.test(o.label));
    const picks = (q.options || []).map((o, i) => {
      const c = h('input', { type: q.multiSelect ? 'checkbox' : 'radio', name: 'q' + a.requestId + q.question, value: o.label });
      c.checked = i === (rec >= 0 ? rec : 0) && !q.multiSelect;
      return h('label', { class: 'cw-tool' }, c, h('span', {}, h('b', {}, o.label), o.description ? ' - ' + o.description : ''));
    });
    const own = h('input', { type: 'text', placeholder: 'Or write your own answer', 'aria-label': 'Your own answer' });
    return { q, value: () => own.value.trim() || picks.map(l => l.querySelector('input')).filter(c => c.checked).map(c => c.value).join(', '), el: h('fieldset', { class: 'cw-kit' }, h('legend', {}, q.question), picks, own) };
  });
  const send = h('button', { class: 'primary', type: 'button', onclick: async () => {
    const answers = Object.fromEntries(groups.map(g => [g.q.question, g.value()]));
    if (Object.values(answers).some(v => !v)) return toast('Answer every question.', true);
    try { await api('/api/remote/asks/answer', { method: 'POST', body: { requestId: a.requestId, answers } }); toast('Sent to the Director.'); done(); } catch (e) { toast(e.message, true); }
  } }, 'Send');
  return h('div', {}, groups.map(g => g.el), h('div', { class: 'cw-row' }, send));
}
