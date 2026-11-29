import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize } from '../js/core/state.js';
import { fromBackup, toBackup } from '../js/core/backup.js';
import { remaining, swElapsed } from '../js/core/timers.js';

const MIN = 6e4, HOUR = 36e5, DAY = 864e5, NOW = new Date(2026, 8, 16, 15).getTime();
const alarm = over => ({ id: 'a', time: '15:00', label: '', days: [], on: true, snooze: 0, sound: '', since: NOW - DAY, ...over });
const timer = over => ({ id: 't', label: '', dur: 10 * MIN, sid: '', sound: '', state: 'run', endAt: NOW + 4 * MIN, remain: 10 * MIN, ...over });
const busy = () => ({ ...defaults(), running: { sid: 'deep', start: NOW - 45 * MIN }, pomo: { ...defaults().pomo, on: true, endAt: NOW + MIN }, timers: [timer({})], sw: { state: 'run', startAt: NOW - HOUR, acc: 5000, laps: [1000] }, alarms: [alarm({ snooze: NOW - MIN })] });
const still = s => { assert.equal(s.running, null); assert.equal(s.pomo.on, false); assert.equal(s.sw.state, 'pause'); assert.ok(s.timers.every(t => t.state !== 'run')); };

test('a backup made while things run holds the finished part and nothing live', () => {
  const b = toBackup(busy(), NOW);
  still(b);
  assert.deepEqual(b.sessions.map(x => [x.sid, x.start, x.end]), [['deep', NOW - 45 * MIN, NOW]]);
  assert.equal(remaining(b.timers[0], NOW + DAY), 4 * MIN); assert.equal(swElapsed(b.sw, NOW + DAY), HOUR + 5000);
  const r = fromBackup(JSON.stringify(b), defaults(), NOW + 20 * DAY).state;
  still(r); assert.equal(r.sessions.length, 1); assert.equal(swElapsed(r.sw, NOW + 30 * DAY), HOUR + 5000);
});
test('restoring an old backup that still carries live things invents no time and rings nothing', () => {
  const later = NOW + 20 * DAY, r = fromBackup(JSON.stringify(busy()), defaults(), later).state;
  still(r);
  assert.equal(r.sessions.length, 0); assert.equal(remaining(r.timers[0], later), 10 * MIN);
  assert.equal(swElapsed(r.sw, later), 5000); assert.deepEqual([r.alarms[0].since, r.alarms[0].snooze, r.alarms[0].on], [later, 0, true]);
  const laps = fromBackup(JSON.stringify({ ...busy(), sw: { state: 'run', startAt: 1, acc: 0, laps: [3000, 4000] } }), defaults(), later).state;
  assert.equal(laps.sw.acc, 7000, 'never less than the recorded laps');
  const idle = fromBackup(JSON.stringify(defaults()), defaults(), later).state;
  assert.equal(idle.sw.state, 'idle');
});
test('restoring reports how many entries are kept and how many are skipped', () => {
  const file = { sessions: [{ id: 'a', sid: 'deep', start: 1, end: 2 }, { id: 'b', sid: 'deep', start: 5, end: 2 }, 7], todos: [{ id: 't', day: '2026-01-01', text: 'x' }, {}], alarms: [alarm({}), alarm({ time: '99:99' })] };
  const { kept, skipped } = fromBackup(JSON.stringify(file), defaults(), NOW);
  assert.deepEqual([kept, skipped], [3, 4]);
  assert.deepEqual((({ kept: k, skipped: n }) => [k, n])(fromBackup(JSON.stringify(toBackup(busy(), NOW)), defaults(), NOW)), [8, 0]);
});
