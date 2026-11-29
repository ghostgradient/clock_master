import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize } from '../js/core/state.js';
import * as C from '../js/core/sessions.js';
import * as K from '../js/core/timers.js';

const MIN = 6e4, HOUR = 36e5, DAY = 864e5, NOW = new Date(2026, 8, 16, 15).getTime();
/* Ticks every 10 s as the app does */
const run = (s, from, to) => { let x = s; for (let t = from; t <= to; t += 10e3) x = C.noteTime(x, t); return x; };
const ends = s => s.sessions.map(x => [x.start, x.end]);

test('a session survives the clock moving back, ending at the last time the app saw', () => {
  const s = run(C.startSubject(defaults(), 'deep', NOW), NOW, NOW + 30 * MIN), back = NOW - 30 * MIN;
  assert.deepEqual(ends(C.stopRunning(run(s, back, back + 5 * MIN), back + 5 * MIN)), [[NOW, NOW + 30 * MIN]]);
  const next = C.startSubject(s, 'reading', back);
  assert.deepEqual([ends(next), next.running], [[[NOW, NOW + 30 * MIN]], { sid: 'reading', start: back }]);
});
test('moved back before anything was noted, the session still counts as one second', () => {
  assert.deepEqual(ends(C.stopRunning(C.startSubject(defaults(), 'deep', NOW), NOW - HOUR)), [[NOW, NOW + 1000]]);
});
test('ordinary stops are unchanged, and a moment’s tap is still dropped', () => {
  const s = run(C.startSubject(defaults(), 'deep', NOW), NOW, NOW + 5 * MIN);
  assert.deepEqual(ends(C.stopRunning(s, NOW + 2 * HOUR)), [[NOW, NOW + 2 * HOUR]]);
  assert.deepEqual(ends(C.stopRunning(C.startSubject(defaults(), 'deep', NOW), NOW + 500)), []);
});
test('a clock that was days ahead and is corrected never adds those days', () => {
  const ahead = run(C.startSubject(defaults(), 'fun', NOW + 5 * DAY), NOW + 5 * DAY, NOW + 5 * DAY + 2 * MIN), stopped = C.stopRunning(ahead, NOW + 5 * DAY + 2 * MIN);
  const s = run(C.startSubject(stopped, 'deep', NOW), NOW, NOW + 2 * MIN);
  assert.deepEqual(ends(C.stopRunning(s, NOW - MIN)).at(-1), [NOW, NOW + 2 * MIN]);
});
test('the note is taken at most once a minute and only while something runs', () => {
  const idle = defaults(); assert.equal(C.noteTime(idle, NOW), idle);
  const s = C.noteTime(C.startSubject(idle, 'deep', NOW), NOW); assert.equal(s.lastSeen, NOW);
  assert.equal(C.noteTime(s, NOW + 59e3), s); assert.equal(C.noteTime(s, NOW + 60e3).lastSeen, NOW + 60e3);
  assert.equal(normalize({ lastSeen: 'x' }).lastSeen, 0); assert.equal(normalize(s).lastSeen, NOW);
});
test('the stopwatch keeps its time and laps when the clock moves back', () => {
  let s = K.swAction(defaults(), 'start', NOW);
  s = run(s, NOW, NOW + 10 * MIN); s = K.swAction(s, 'lap', NOW + 10 * MIN); s = run(s, NOW + 10 * MIN, NOW + 12 * MIN);
  const back = NOW - HOUR;
  assert.ok(K.swElapsed(s.sw, back) >= 10 * MIN, 'the current lap is never negative');
  assert.equal(K.swAction(s, 'stop', back).sw.acc, 12 * MIN);
  assert.ok(K.swAction(s, 'lap', back).sw.laps.every(l => l >= 0));
  assert.equal(K.swAction(K.swAction(defaults(), 'start', NOW), 'stop', NOW + 5000).sw.acc, 5000);
});
test('an alarm handled while the clock was days ahead rings again once it is corrected', () => {
  const a = { id: 'a', time: '15:00', label: '', days: [0, 1, 2, 3, 4, 5, 6], on: true, snooze: 0, since: NOW - HOUR };
  let s = K.dueAlarms({ ...defaults(), alarms: [a] }, NOW + 5 * DAY).state, rings = 0;
  for (let t = NOW + MIN; t < NOW + 3 * DAY; t += MIN) { const r = K.dueAlarms(s, t); rings += r.ring.length; s = r.state; }
  assert.equal(rings, 2);
  const snoozed = K.dueAlarms({ ...defaults(), alarms: [{ ...a, snooze: NOW + 5 * DAY }] }, NOW).state.alarms[0];
  assert.equal(snoozed.snooze, NOW + K.SNOOZE);
  const steady = { ...defaults(), alarms: [{ ...a, since: NOW + 1000 }] }; assert.equal(K.dueAlarms(steady, NOW).state, steady, 'a second window a moment behind changes nothing');
});
