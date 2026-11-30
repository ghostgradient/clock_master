import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize } from '../js/core/state.js';
import { dailyReport, dueReport, reportTime } from '../js/services/report.js';
import { carryTodos, editSession } from '../js/core/plan.js';
import { startCycle, startTimer, swAction, dueAlarms, finishTimers, forgetRing, openRings } from '../js/core/timers.js';

const M = 6e4, H = 36e5, at = (d, h, m = 0) => new Date(2026, 8, d, h, m).getTime();
const base = defaults(), sess = (id, start, end) => ({ id, sid: 'deep', start, end });
const make = (o = {}, sent = {}, sentW = {}) => ({ ...base, sessions: o.sessions || [sess('a', at(16, 9), at(16, 10))], settings: { ...base.settings, sent, sentW, tg: { ...base.settings.tg, auto: true, time: '23:30', since: '2026-09-01', ...o.tg } } });

test('the report time lies inside the study day, also after midnight', () => {
  assert.equal(reportTime(make(), '2026-09-16'), at(16, 23, 30));
  assert.equal(reportTime(make({ tg: { time: '01:00' } }), '2026-09-16'), at(17, 1));
});
test('a week summary missed on Sunday goes out in the next three days, after the daily reports', () => {
  const sunday = { '2026-09-18': 1, '2026-09-19': 1, '2026-09-20': 1 }, s = make({ sessions: [sess('a', at(20, 9), at(20, 10))] }, sunday);
  assert.deepEqual(dueReport(s, at(21, 9)), { kind: 'week', key: '2026-09-20' });
  assert.equal(dueReport(make({ sessions: s.sessions }, sunday, { '2026-09-14': 1 }), at(21, 9)), null);
  assert.equal(dueReport(make({ sessions: s.sessions, tg: { since: '2026-09-21' } }, sunday), at(21, 9)), null);
  assert.equal(dueReport(make({ sessions: s.sessions, tg: { catchup: false } }, sunday), at(21, 9)), null);
  assert.equal(dueReport(make({ sessions: s.sessions }, { ...sunday, '2026-09-21': 1, '2026-09-22': 1, '2026-09-23': 1 }), at(24, 9)), null);
  assert.equal(dueReport(make({ sessions: [] }, sunday), at(21, 9)), null);
});
test('study after a report is named in the next one and never counted twice', () => {
  const s = make({ sessions: [sess('a', at(16, 9), at(16, 10)), sess('b', at(16, 23), at(17, 1)), sess('c', at(17, 9), at(17, 10))] }, { '2026-09-16': at(16, 23, 30) });
  const text = dailyReport(s, '2026-09-17', { now: at(17, 23, 30) });
  assert.match(text, /After yesterday’s report: 1h 30m/);
  assert.match(text, /Study 1h 00m/);
  assert.ok(!/After yesterday/.test(dailyReport(make({ sessions: s.sessions }, { '2026-09-16': at(17, 8) }), '2026-09-17', { now: at(17, 23, 30) })));
  assert.ok(!/After yesterday/.test(dailyReport(make({ sessions: s.sessions }), '2026-09-17', { now: at(17, 23, 30) })));
});
test('the report mentions a countdown that ends today', () => {
  const s = { ...make(), ddays: [{ id: 'd', name: 'Exam', date: '2026-09-16' }] };
  assert.match(dailyReport(s, '2026-09-16', { now: at(16, 23, 30) }), /Exam: today/);
});
test('an alarm that is too late to ring is reported as missed', () => {
  const s = { ...base, alarms: [{ id: 'a', time: '07:00', label: 'Up', days: [], on: true, snooze: 0, sound: '', since: at(16, 1), rang: 0 }] };
  const late = dueAlarms(s, at(16, 8));
  assert.deepEqual([late.ring.length, late.missed.length, late.missed[0].at], [0, 1, at(16, 7)]);
  const onTime = dueAlarms(s, at(16, 7, 2));
  assert.deepEqual([onTime.ring.length, onTime.missed.length, onTime.state.alarms[0].rang], [1, 0, at(16, 7, 2)]);
});
test('an unanswered alarm or timer rings again after a reload, or is reported when it is old', () => {
  const s = normalize({ ...base, alarms: [{ id: 'a', time: '07:00', label: '', days: [], on: false, since: at(16, 7), rang: at(16, 7) }], timers: [{ id: 't', dur: M, state: 'done', endAt: at(16, 7, 1), remain: 0 }] });
  const soon = openRings(s, at(16, 7, 3));
  assert.deepEqual([soon.alarms.length, soon.timers.length, soon.missed.length], [1, 1, 0]);
  const later = openRings(s, at(16, 9));
  assert.deepEqual([later.alarms.length, later.timers.length, later.missed.length], [0, 0, 1]);
  assert.equal(later.state.alarms[0].rang, 0);
  assert.equal(forgetRing(s, 'a').alarms[0].rang, 0);
  assert.equal(openRings(forgetRing(s, 'a'), at(16, 7, 3)).alarms.length, 0);
});
test('a timer that ended long ago is told apart from one that just ended', () => {
  const run = endAt => ({ ...base, timers: [{ id: 't', dur: H, label: '', sid: '', sound: '', state: 'run', endAt, remain: H }] });
  assert.equal(finishTimers(run(at(16, 7)), at(16, 9)).late.length, 1);
  assert.equal(finishTimers(run(at(16, 7)), at(16, 7, 5)).late.length, 0);
});
test('unfinished tasks from any earlier day can be brought along', () => {
  const s = { ...base, todos: [{ id: 'a', day: '2026-09-10', text: 'x', sid: '', done: false }, { id: 'b', day: '2026-09-11', text: 'y', sid: '', done: true }, { id: 'c', day: '2026-09-20', text: 'z', sid: '', done: false }] };
  assert.deepEqual(carryTodos(s, '2026-09-16').todos.map(t => t.day), ['2026-09-16', '2026-09-11', '2026-09-20']);
});
test('a removed subject is never tracked by a timer or a cycle, and a running cycle is not restarted', () => {
  const s = { ...base, subjects: base.subjects.map(x => x.id === 'deep' ? { ...x, archived: true } : x) };
  assert.deepEqual([startTimer(s, { dur: M, sid: 'deep' }, 0).timers[0].sid, startTimer(s, { dur: M, sid: 'gone' }, 0).running], ['', null]);
  assert.equal(startCycle(s, 0).pomo.on, false);
  const on = startCycle(base, at(16, 9));
  assert.equal(startCycle(on, at(16, 10)), on);
});
test('the stopwatch stops at 999 laps, the number that can be saved', () => {
  const s = { ...base, sw: { state: 'run', startAt: 0, acc: 0, laps: Array(999).fill(1) } };
  assert.equal(swAction(s, 'lap', 5000).sw.laps.length, 999);
});
test('a recorded session can be edited, and an untouched time keeps its seconds', () => {
  const one = { id: 'x', sid: 'deep', start: at(16, 9) + 12345, end: at(16, 10) + 678 }, s = { ...base, sessions: [one, sess('y', at(16, 12), at(16, 13))] }, now = at(16, 20);
  const edit = (o, when = now) => editSession(s, 'x', { sid: 'deep', from: '09:00', to: '10:00', ...o }, when);
  assert.deepEqual(edit({ sid: 'reading' }).state.sessions[0], { ...one, sid: 'reading' });
  assert.deepEqual([edit({ to: '10:30' }).state.sessions[0].start, edit({ to: '10:30' }).state.sessions[0].end], [one.start, at(16, 10, 30)]);
  assert.match(edit({ to: '12:30' }).message, /overlaps/);
  assert.match(edit({ to: '23:00' }).error, /future/);
  assert.match(edit({ from: '05:00', to: '04:00' }, at(18, 9)).error, /16 hours/);
  assert.match(edit({ from: '' }).error, /Choose/);
  assert.match(editSession(s, 'gone', {}, now).error, /no longer/);
  assert.equal(edit({}).old, one);
});
