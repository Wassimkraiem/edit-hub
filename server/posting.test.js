import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const crewDir = path.resolve('.test-tmp', 'posting-crew');
fs.rmSync(crewDir, { recursive: true, force: true }); fs.mkdirSync(crewDir, { recursive: true });
process.env.VIDEOHUB_CREW_DIR = crewDir;
process.env.VIDEOHUB_CLAUDE_PROJECTS = path.resolve('.test-tmp', 'posting-projects');
process.env.VIDEOHUB_DATA_DIR ||= path.resolve('.test-tmp', 'data');   // never your real settings
process.env.VIDEOHUB_BASE_DIR ||= path.resolve('.test-tmp', 'base');
const p = await import('./posting.js');

const plan = { tz: 'Africa/Tunis', slots: [{ day: 'tue', time: '19:30' }, { day: 'fri', time: '19:30' }], platforms: ['youtube'] };
const iso = t => new Date(t).toISOString();

test('next slot: the first plan slot ahead, in the plan time zone (Tunis is UTC+1)', () => {
  const sat = Date.parse('2026-11-21T10:00:00Z');                   // Saturday
  assert.equal(iso(p.nextSlot(plan, [], sat)), '2026-11-24T18:30:00.000Z');   // Tuesday 19:30 Tunis
});
test('next slot: skips slots already booked and slots too close to now', () => {
  const sat = Date.parse('2026-11-21T10:00:00Z');
  assert.equal(iso(p.nextSlot(plan, ['2026-11-24T18:30:00.000Z'], sat)), '2026-11-27T18:30:00.000Z');
  const tue = Date.parse('2026-11-24T18:10:00Z');                   // 19:10 Tunis: 20 minutes before the slot
  assert.equal(iso(p.nextSlot(plan, [], tue)), '2026-11-27T18:30:00.000Z');
});
test('next slot: none when the plan has no slots', () => {
  assert.equal(p.nextSlot({ ...plan, slots: [] }, [], Date.now()), null);
});
test('plan: bad slots and an empty plan that is on are refused; a good plan is saved in the channel folder', () => {
  assert.throws(() => p.savePlan({ dir: crewDir, plan: { on: true, slots: [{ day: 'xyz', time: '19:30' }] } }), /day/);
  assert.throws(() => p.savePlan({ dir: crewDir, plan: { on: true, slots: [{ day: 'tue', time: '25:00' }] } }), /time/);
  assert.throws(() => p.savePlan({ dir: crewDir, plan: { on: true, slots: [] } }), /at least one slot/);
  const saved = p.savePlan({ dir: crewDir, plan: { on: true, slots: [{ day: 'Tuesday', time: '19:30' }], platforms: ['youtube', 'tiktok'] } });
  assert.deepEqual(saved.slots, [{ day: 'tue', time: '19:30' }]);
  assert.deepEqual(saved.platforms, ['youtube']);
  assert.deepEqual(p.planOf(crewDir).slots, saved.slots);
});
test('approved film with no channel is recorded, not booked', () => {
  const e = p.approved({ path: path.resolve('.test-tmp', 'films', 'nobody-made-this'), name: 'x' }, { video: null });
  assert.equal(e.state, 'no-channel');
});
