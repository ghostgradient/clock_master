import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize } from '../js/core/state.js';
import { merge } from '../js/core/merge.js';
import * as C from '../js/core/sessions.js';
import * as K from '../js/core/timers.js';
import * as P from '../js/core/plan.js';

const MIN = 6e4, NOW = new Date(2026, 8, 16, 15).getTime();
const todo = (id, over = {}) => ({ id, day: '2026-09-16', text: id, sid: '', done: false, doneAt: 0, ...over });
const base = (over = {}) => ({ ...defaults(), todos: [todo('1'), todo('2'), todo('3')], ...over });
const set = (s, change) => ({ ...s, settings: { ...s.settings, ...change } });
const ids = list => list.map(x => x.id);
function freeze(o) { Object.values(o).forEach(v => v && typeof v === 'object' && freeze(v)); return Object.freeze(o); }
/* The same conflict seen from both windows */
const both = (b, x, y) => { freeze(b); freeze(x); freeze(y); return [merge(b, x, y), merge(b, y, x)]; };

test('one side unchanged: the other side is taken as it is', () => {
  const b = base(), x = P.addTodo(b, { text: 'x', day: '2026-09-16' });
  assert.equal(merge(b, b, x), x); assert.equal(merge(b, x, b), x); assert.deepEqual(merge(b, JSON.parse(JSON.stringify(b)), x), x);
});
test('additions, edits and deletions from both windows all survive', () => {
  const b = base(), x = { ...b, todos: [todo('1', { done: true }), todo('2'), todo('3'), todo('x')] }, y = { ...b, todos: [todo('1', { text: 'new' }), todo('3'), todo('y')] };
  for (const m of both(b, x, y)) {
    assert.deepEqual(ids(m.todos).sort(), ['1', '3', 'x', 'y']);
    assert.deepEqual(m.todos.find(t => t.id === '1'), todo('1', { done: true, text: 'new' }));
  }
});
test('an edit beats a deletion for written things, a deletion beats bookkeeping for timers and alarms', () => {
  const b = base({ timers: [{ id: 't', dur: MIN, state: 'run', endAt: 5, remain: MIN }], alarms: [{ id: 'a', time: '07:00', since: 1 }] });
  const x = { ...b, todos: b.todos.slice(1), timers: [], alarms: [] }, y = { ...b, todos: [todo('1', { text: 'edited' }), ...b.todos.slice(1)], timers: [{ ...b.timers[0], state: 'done' }], alarms: [{ ...b.alarms[0], since: 9 }] };
  for (const m of both(b, x, y)) { assert.equal(m.todos.find(t => t.id === '1').text, 'edited'); assert.deepEqual([m.timers, m.alarms], [[], []]); }
});
test('order: a reorder wins, new rows stay after their neighbour', () => {
  const b = base(), [one, two, three] = b.todos, reordered = { ...b, todos: [three, one, two] }, added = { ...b, todos: [one, todo('n'), two, three] };
  for (const m of both(b, reordered, added)) assert.deepEqual(ids(m.todos), ['3', '1', 'n', '2']);
  const x = { ...b, todos: [todo('0'), ...b.todos] }, y = { ...b, todos: [...b.todos, todo('4')] };
  for (const m of both(b, x, y)) assert.deepEqual(ids(m.todos), ['0', '1', '2', '3', '4']);
  const c = { ...b, cities: ['UTC', 'Asia/Tokyo'] };
  assert.deepEqual(merge(c, { ...c, cities: ['UTC', 'Europe/London', 'Asia/Tokyo'] }, { ...c, cities: ['UTC'] }).cities, ['UTC', 'Europe/London']);
});
test('settings merge field by field; a local change wins over a remote one', () => {
  const b = base(), x = set(b, { theme: 'oled', goalMin: 60, sent: { '2026-09-15': 1 }, tg: { ...b.settings.tg, chat: '7' } }), y = set(b, { theme: 'daylight', swipe: false, sent: { '2026-09-16': 2 }, tg: { ...b.settings.tg, time: '22:00' }, customSounds: [{ id: 'custom:a', name: 'A' }] });
  const m = merge(b, x, y).settings;
  assert.deepEqual([m.theme, m.goalMin, m.swipe, m.sent, m.tg.chat, m.tg.time, m.customSounds.length], ['oled', 60, false, { '2026-09-15': 1, '2026-09-16': 2 }, '7', '22:00', 1]);
  assert.equal(merge(b, y, x).settings.theme, 'daylight');
});
test('starting two different subjects keeps both: the later one runs, the earlier one is recorded', () => {
  const b = base(), x = C.startSubject(b, 'deep', NOW), y = C.startSubject(b, 'reading', NOW + 5000);
  for (const m of both(b, x, y)) { assert.deepEqual(m.running, { sid: 'reading', start: NOW + 5000 }); assert.deepEqual(m.sessions.map(s => [s.sid, s.start, s.end]), [['deep', NOW, NOW + 5000]]); }
});
test('both windows stop the same session: it is recorded once', () => {
  const b = C.startSubject(base(), 'deep', NOW), x = C.stopRunning(b, NOW + MIN), y = C.stopRunning(b, NOW + MIN + 200);
  for (const m of both(b, x, y)) { assert.equal(m.running, null); assert.deepEqual(m.sessions.map(s => [s.start, s.end]), [[NOW, NOW + MIN]]); }
});
test('stop in one window, switch in the other: recorded once and the new subject runs', () => {
  const b = C.startSubject(base(), 'deep', NOW), x = C.stopRunning(b, NOW + MIN), y = C.startSubject(b, 'reading', NOW + MIN + 100);
  for (const m of both(b, x, y)) { assert.equal(m.running.sid, 'reading'); assert.equal(m.sessions.length, 1); }
});
test('a running session survives unrelated edits elsewhere, and a stop is not undone by them', () => {
  const b = C.startSubject(base(), 'deep', NOW), edit = P.addTodo(b, { text: 'x', day: '2026-09-16' });
  for (const m of both(b, C.stopRunning(b, NOW + MIN), edit)) { assert.equal(m.running, null); assert.equal(m.sessions.length, 1); assert.equal(m.todos.length, 4); }
  const idle = base(); for (const m of both(idle, C.startSubject(idle, 'deep', NOW), P.addTodo(idle, { text: 'x', day: '2026-09-16' }))) assert.equal(m.running.sid, 'deep');
});
test('ending the focus cycle beats its automatic next phase, without leaving a subject running', () => {
  const b = K.startCycle(base(), NOW), end = NOW + 25 * MIN, x = K.stopCycle(b, end - 1000), y = K.advanceCycle(b, end).state;
  for (const m of both(b, x, y)) { assert.equal(m.pomo.on, false); assert.equal(m.running, null); assert.equal(m.sessions.length, 1); }
  for (const m of both(b, y, K.advanceCycle(b, end + 400).state)) { assert.equal(m.pomo.phase, 'short'); assert.equal(m.running.sid, 'brk'); assert.equal(m.sessions.length, 1); }
  for (const m of both(b, y, { ...b, pomo: { ...b.pomo, work: 50 } })) { assert.equal(m.pomo.work, 50); assert.equal(m.pomo.phase, 'short'); }
});
test('a cycle started in one window beats a subject started earlier in the other, which is recorded', () => {
  const b = base(), x = C.startSubject(b, 'reading', NOW), y = K.startCycle(b, NOW + 3000);
  for (const m of both(b, x, y)) { assert.ok(m.pomo.on); assert.equal(m.running.sid, 'deep'); assert.deepEqual(m.sessions.map(s => s.sid), ['reading']); }
});
test('both windows finish the same timer: done once, logged once', () => {
  const b = K.startTimer(base(), { dur: MIN, sid: 'deep' }, NOW), x = K.finishTimers(b, NOW + MIN).state, y = K.finishTimers(b, NOW + MIN + 300).state;
  for (const m of both(b, x, y)) { assert.equal(m.timers[0].state, 'done'); assert.equal(m.timerLog.length, 1); assert.equal(m.sessions.length, 1); }
});
test('timers, recents and the log from both windows are kept within their limits', () => {
  const b = base(), x = K.startTimer(b, { dur: MIN, label: 'x' }, NOW), y = K.startTimer(b, { dur: 2 * MIN, label: 'y' }, NOW);
  for (const m of both(b, x, y)) { assert.equal(m.timers.length, 2); assert.equal(m.recents.length, 2); }
  const log = n => Array.from({ length: n }, (_, i) => ({ t: i + n, dur: 1, label: '' })), m = merge(b, { ...b, timerLog: log(400) }, { ...b, timerLog: log(450) });
  assert.equal(m.timerLog.length, 500);
});
test('stopwatch: one change is kept; if both changed the local one wins', () => {
  const b = base(), x = K.swAction(b, 'start', NOW), y = P.addTodo(b, { text: 'x', day: '2026-09-16' });
  for (const m of both(b, x, y)) assert.equal(m.sw.state, 'run');
  assert.equal(merge(b, x, K.swAction(b, 'start', NOW + 9)).sw.startAt, NOW);
});
test('a subject removed in one window stays if the other just used it', () => {
  const b = base(), x = C.removeSubject(b, 'fun', NOW), y = C.startSubject(b, 'fun', NOW), z = { ...b, sessions: [{ id: 's', sid: 'fun', start: 1, end: 9 }] };
  for (const used of [y, z]) for (const m of both(b, x, used)) assert.ok(m.subjects.some(s => s.id === 'fun'));
  assert.ok(!merge(b, x, P.addTodo(b, { text: 'x', day: '2026-09-16' })).subjects.some(s => s.id === 'fun'));
});
test('merged data is valid and large data merges quickly', () => {
  const many = Array.from({ length: 20000 }, (_, i) => ({ id: `s${i}`, sid: 'deep', start: i * 10 + 1, end: i * 10 + 5 })), b = normalize(base({ sessions: many }));
  const x = { ...b, sessions: b.sessions.slice(1) }, y = { ...JSON.parse(JSON.stringify(b)), sessions: [...many, { id: 'n', sid: 'deep', start: 1, end: 2 }] }, t = performance.now(), m = merge(b, x, y);
  assert.equal(m.sessions.length, 20000); assert.deepEqual(normalize(m), m); assert.ok(performance.now() - t < 1500);
});
