import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const crewDir = path.resolve('.test-tmp', 'remote-crew'), projects = path.resolve('.test-tmp', 'remote-projects');
fs.rmSync(crewDir, { recursive: true, force: true }); fs.rmSync(projects, { recursive: true, force: true });
fs.mkdirSync(path.join(crewDir, '.claude', 'agents'), { recursive: true });
process.env.VIDEOHUB_CREW_DIR = crewDir; process.env.VIDEOHUB_CLAUDE_PROJECTS = projects;
process.env.VIDEOHUB_DATA_DIR ||= path.resolve('.test-tmp', 'data');   // never your real settings
process.env.VIDEOHUB_BASE_DIR ||= path.resolve('.test-tmp', 'base');
const r = await import('./remote.js');
const { transcriptsOf } = await import('./history.js');

// a film this channel's Director worked on, and one nobody did
const mine = path.resolve('.test-tmp', 'films', 'my-film'), other = path.resolve('.test-tmp', 'films', 'other-film');
fs.mkdirSync(transcriptsOf(crewDir), { recursive: true });
fs.writeFileSync(path.join(transcriptsOf(crewDir), 'a.jsonl'), JSON.stringify({ type: 'user', message: { content: 'edit ' + mine.replace(/\\/g, '/') } }) + '\n');
const films = { aaaaaaaaaaaa: { id: 'aaaaaaaaaaaa', path: mine }, bbbbbbbbbbbb: { id: 'bbbbbbbbbbbb', path: other } };
const ctx = (person, method, pathname, extra = {}) => ({ person, method, pathname, url: new URL('http://x' + pathname + (extra.q || '')), project: id => films[id] || null, projectOfFile: f => Object.values(films).find(p => f.startsWith(p.path)) || null, body: extra.body });

test('Tailscale address: only 100.64.0.0/10 counts', () => {
  assert.equal(r.tailscaleIp({ eth: [{ family: 'IPv4', address: '192.168.1.5' }], ts: [{ family: 'IPv4', address: '100.101.2.3' }] }), '100.101.2.3');
  assert.equal(r.tailscaleIp({ eth: [{ family: 'IPv4', address: '100.200.0.1' }] }), null);
});
test('people: a PIN of 6-12 digits, unique names; sign-in with the right PIN only, locked after 5 misses', () => {
  for (const p of r.settings().people) r.removePerson({ id: p.id });   // the test data folder outlives a run
  assert.throws(() => r.savePerson({ name: 'Sara', pin: '12' }), /6 to 12 digits/);
  const sara = r.savePerson({ name: 'Sara', pin: '123456', roles: { [crewDir]: 'reviewer', 'C:/not/a/crew': 'producer' } });
  assert.deepEqual(Object.values(sara.roles), ['reviewer']);   // roles only on real channels
  assert.throws(() => r.savePerson({ name: 'sara', pin: '654321' }), /already/);
  assert.throws(() => r.login({ name: 'Sara', pin: '000000' }, 'ip1'), /Wrong/);
  const ok = r.login({ name: 'sara', pin: '123456' }, 'ip1');
  assert.match(ok.token, /^[0-9a-f]{64}$/);
  assert.equal(r.personOf({ headers: { cookie: 'x=1; ehs=' + ok.token } }).name, 'Sara');
  for (let i = 0; i < 5; i++) assert.throws(() => r.login({ name: 'Sara', pin: '999999' }, 'ip2'));
  assert.throws(() => r.login({ name: 'Sara', pin: '123456' }, 'ip2'), /Too many/);
});
test('a reviewer reaches only their channel\'s films, notes included; nothing of the Director or settings', () => {
  const rev = { name: 'R', owner: false, roles: { [crewDir]: 'reviewer' } };
  assert.equal(r.decide(ctx(null, 'GET', '/api/projects')), 'sign-in');
  assert.equal(r.decide(ctx(null, 'GET', '/')), null);   // the app itself loads, so it can show the sign-in
  assert.equal(r.decide(ctx(null, 'GET', '/app.js')), null);
  assert.equal(r.decide(ctx(null, 'GET', '/media')), 'sign-in');
  assert.equal(r.decide(ctx(null, 'GET', '/live/aaaaaaaaaaaa/comp.html')), 'sign-in');
  assert.equal(r.decide(ctx(null, 'GET', '/posts-live/c/s/')), 'sign-in');   // brand-post previews carry data: not an app file
  assert.equal(r.decide(ctx({ name: 'R', owner: false, roles: {} }, 'GET', '/posts-live/c/s/')), 'owner-only');
  assert.equal(r.decide(ctx({ name: 'O', owner: true }, 'GET', '/posts-live/c/s/')), null);
  assert.equal(r.decide(ctx(rev, 'GET', '/api/projects')), null);
  assert.equal(r.decide(ctx(rev, 'GET', '/api/project/aaaaaaaaaaaa')), null);
  assert.equal(r.decide(ctx(rev, 'POST', '/api/project/aaaaaaaaaaaa/notes')), null);
  assert.equal(r.decide(ctx(rev, 'GET', '/api/project/bbbbbbbbbbbb')), 'not-your-channel');
  assert.equal(r.decide(ctx(rev, 'GET', '/media', { q: '?p=' + encodeURIComponent(path.join(other, 'v.mp4')) })), 'not-your-channel');
  assert.equal(r.decide(ctx(rev, 'GET', '/media', { q: '?p=' + encodeURIComponent(path.join(mine, 'v.mp4')) })), null);
  assert.equal(r.decide(ctx(rev, 'POST', '/api/project/aaaaaaaaaaaa/meta', { body: { status: 'approved' } })), 'producer-only');
  assert.equal(r.decide(ctx(rev, 'POST', '/api/jobs', { body: { project: 'aaaaaaaaaaaa' } })), 'producer-only');
  for (const p of ['/api/config', '/api/crew', '/api/director', '/api/crews', '/api/disk']) assert.equal(r.decide(ctx(rev, 'GET', p)), 'owner-only', p);
  assert.equal(r.decide(ctx(rev, 'POST', '/api/director/say')), 'owner-only');
});
test('a producer may render and set the status, nothing else on the film', () => {
  const pro = { name: 'P', owner: false, roles: { [crewDir]: 'producer' } };
  assert.equal(r.decide(ctx(pro, 'POST', '/api/project/aaaaaaaaaaaa/meta', { body: { status: 'approved' } })), null);
  assert.equal(r.decide(ctx(pro, 'POST', '/api/project/aaaaaaaaaaaa/meta', { body: { status: 'approved', render: { mux: ['x'] } } })), 'producer-only');
  assert.equal(r.decide(ctx(pro, 'POST', '/api/jobs', { body: { project: 'aaaaaaaaaaaa' } })), null);
  assert.equal(r.decide(ctx(pro, 'POST', '/api/project/aaaaaaaaaaaa/delete-folder')), 'owner-only');
});
test('the owner on a phone: everything but the terminal, people, folders on this computer', () => {
  const own = { name: 'O', owner: true, roles: {} };
  assert.equal(r.decide(ctx(own, 'POST', '/api/director/say')), null);
  for (const p of ['/api/term/input', '/api/remote/people', '/api/remote/on', '/api/pick-folder', '/api/project/aaaaaaaaaaaa/delete-folder']) assert.equal(r.decide(ctx(own, 'POST', p)), 'owner-only-on-this-pc', p);
});
test('host check: the Tailscale address or a ts.net name, same-origin only', () => {
  const req = (host, extra = {}) => ({ method: 'POST', headers: { host, ...extra } });
  assert.equal(r.foreignRemote(req('100.101.2.3:7790'), '100.101.2.3'), null);
  assert.equal(r.foreignRemote(req('pc.tail1234.ts.net:7790'), '100.101.2.3'), null);
  assert.equal(r.foreignRemote(req('evil.com'), '100.101.2.3'), 'host');
  assert.equal(r.foreignRemote(req('100.101.2.3:7790', { origin: 'http://evil.com' }), '100.101.2.3'), 'origin');
});
