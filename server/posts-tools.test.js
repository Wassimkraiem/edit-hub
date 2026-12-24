import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isShowHash } from './util.js';

// a fake hub: records every request; tools.js reads VIDEOHUB_PORT when it loads, so import it after listening
let pageOpen = true;
const seen = [], CREW = process.cwd() + '\\.test-tmp\\tools-crew';
const hub = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    seen.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    const out = req.url === '/api/crews' ? [{ name: 'x', dir: 'C:\\other', active: false }, { name: 'tools', dir: CREW, active: true }]
      : req.url === '/api/show' ? { how: pageOpen ? 'window' : 'none' } : req.url.startsWith('/api/posts/values') ? { values: { headline: 'ok' } }
      : req.url.startsWith('/api/posts/notes') ? [{ id: 1, x: 0.5, y: 0.25, text: 'bigger', status: 'open' }]
      : req.url.startsWith('/api/posts/render') ? { results: [{ dir: 'p1', files: ['a.png'] }, { dir: 'p2', error: 'boom' }] }
      : req.url.startsWith('/api/posts/note') ? { id: 1, status: 'fixed', reply: 'done' } : {};
    if (req.url === '/api/posts/values' && JSON.parse(body).post === 'bad') { res.statusCode = 400; return res.end('{"error":"nope"}'); }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
  });
});
await new Promise(r => hub.listen(0, '127.0.0.1', r));
process.env.VIDEOHUB_PORT = String(hub.address().port);
const { TOOLS } = await import('./tools.js');
test.after(() => hub.close());

test('TOOLS has the six hub_post_* tools, each with a description and a schema', () => {
  for (const n of ['hub_post_styles', 'hub_post_live', 'hub_post_notes', 'hub_post_note_update', 'hub_post_fill', 'hub_post_render']) {
    assert.ok(TOOLS[n]?.description?.length > 20, n); assert.equal(typeof TOOLS[n].schema, 'object', n); assert.equal(typeof TOOLS[n].run, 'function', n);
  }
});

test('hub_post_live opens the posts route for the active crew and says to stop', async () => {
  seen.length = 0;
  const t = await TOOLS.hub_post_live.run({ style: 'plain', post: 'C:\\p\\1', format: '4:5' });
  const show = seen.find(r => r.url === '/api/show');
  assert.equal(show.body.hash, '#/posts/tools-crew/plain?post=C%3A%5Cp%5C1&format=4%3A5');
  assert.match(t, /STOP/); assert.match(t, /switched to http:/);
});

test('with no Edit Hub page open, the tool gives the agent the address to open', async () => {
  pageOpen = false;
  try { assert.match(await TOOLS.hub_post_live.run({ style: 'plain' }), /Open this page for the user now.*http:\/\/127\.0\.0\.1:\d+\/#\/posts\/tools-crew\/plain/); } finally { pageOpen = true; }
});

test('crew accepts an id or an absolute folder; an unknown crew is an error', async () => {
  seen.length = 0;
  await TOOLS.hub_post_styles.run({ crew: 'other' });
  assert.match(seen.at(-1).url, /dir=C%3A%5Cother/);
  await TOOLS.hub_post_styles.run({ crew: CREW });
  await assert.rejects(TOOLS.hub_post_styles.run({ crew: 'nope' }), /No crew "nope"/);
});

test('notes, note update, fill and render call the post routes', async () => {
  seen.length = 0;
  assert.match(await TOOLS.hub_post_notes.run({ style: 'plain' }), /#1 \[claude\]|#1 \[open\]/);
  assert.ok(seen.some(r => r.method === 'PUT' && r.url === '/api/posts/note' && r.body.status === 'claude' && r.body.style === 'plain'));
  assert.equal(await TOOLS.hub_post_note_update.run({ post: 'p', id: 1, status: 'fixed', reply: 'done' }), '#1 → fixed · done');
  seen.length = 0;
  await TOOLS.hub_post_fill.run({ posts: [{ post: 'a', values: { headline: 'x' } }, { post: 'b', values: { headline: 'y' } }] });
  assert.deepEqual(seen.filter(r => r.url === '/api/posts/values').map(r => r.body.post), ['a', 'b']);
  await assert.rejects(TOOLS.hub_post_fill.run({}), /Give post/);
  assert.match(await TOOLS.hub_post_render.run({ posts: ['p1', 'p2'] }), /p1: a\.png\np2: FAILED: boom/);
  await assert.rejects(TOOLS.hub_post_notes.run({}), /Give post/);
});

test('the hub accepts a posts hash with a query and still rejects odd pages', () => {
  assert.ok(isShowHash('#/posts/tools-crew/plain?post=C%3A%5Cp%5C1&format=4%3A5'));
  assert.ok(isShowHash('#/review/abc/~live'));
  assert.ok(isShowHash('#/posts/c/s?post=C%3A%5Cp&format=4%3A5&page=a+b'));
  for (const h of ['#/x<script>', 'posts/x', '#/x?a=<b>', '#/x?a b', 5]) assert.ok(!isShowHash(h), String(h));
});

test('hub_post_fill names the posts already written when one fails', async () => {
  await assert.rejects(TOOLS.hub_post_fill.run({ posts: [{ post: 'a', values: {} }, { post: 'bad', values: {} }] }), /failed on bad; already written: a/);
});
