import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listener, polling, handedOver, toAgent, launchPrompt, handoffText } from './events.js';

test('listener: polling now = listening, handed over lately = busy, else nobody', () => {
  const t = 1e9;
  assert.equal(listener('a', t), null);
  polling('a', t); assert.equal(listener('a', t + 5e3), 'listening');
  handedOver('a', t + 6e3); assert.equal(listener('a', t + 60e3), 'busy');
  assert.equal(listener('a', t + 6e3 + 16 * 60e3), null);
});

test('toAgent opens a new conversation only when nobody is on the film', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-ev-')), p = { id: 'film-' + Date.now(), path: dir, title: 'T' };
  let opened = 0; const start = () => (++opened, true);
  assert.equal(toAgent(p, 'notes', 'x', { start }).listener, 'new'); assert.equal(opened, 1);
  assert.equal(toAgent(p, 'notes', 'y', { start }).listener, 'busy'); assert.equal(opened, 1);   // no second window
  polling(p.id); assert.equal(toAgent(p, 'notes', 'z', { start }).listener, 'listening');
  assert.match(launchPrompt(p), /hub_resume/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the conversation that started last has the film; an older one is told to stop', () => {
  assert.equal(polling('r', 1e9, 100), true); assert.equal(polling('r', 1e9, 200), true);
  assert.equal(polling('r', 1e9, 100), false); assert.equal(polling('r', 1e9, 200), true);
});

test('the handoff message names the film, plain commands and the rules, for any agent', () => {
  const t = handoffText({ title: 'T', path: 'C:\\films\\a b' });
  for (const x of ['hub_resume "C:/films/a b"', 'hub_wait', 'SKILL.md', 'Do not render']) assert.ok(t.includes(x), x);
});
