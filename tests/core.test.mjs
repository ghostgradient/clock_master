import test from 'node:test';
import assert from 'node:assert/strict';
import { html, esc } from '../js/lib/html.js';
import * as T from '../js/lib/time.js';
import { arcPath, wedgePath, luminance } from '../js/lib/geometry.js';
import { defaults, normalize, uid, isToken, isChat } from '../js/core/state.js';
import { toBackup, fromBackup } from '../js/core/backup.js';
import * as C from '../js/core/sessions.js';
import * as R from '../js/core/ranges.js';
import * as K from '../js/core/timers.js';
import * as P from '../js/core/plan.js';
import { dailyReport, weeklyReport, dueReport, fitLines, colorEmoji, dayFraction } from '../js/services/report.js';

const { MIN, HOUR, DAY } = T;
const NOW = new Date(2026, 8, 16, 15, 0).getTime(); // Wed 16 Sep 2026, 15:00 local
const at = (h, m = 0, d = 16) => new Date(2026, 8, d, h, m).getTime();
const base = (over = {}) => ({ ...defaults(), ...over });
const sess = (sid, start, end, id = uid()) => ({ id, sid, start, end });
function deepFreeze(o) { Object.values(o).forEach(v => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); }

test('html escapes interpolations, keeps nested markup, drops empty values', () => {
  assert.equal(String(html`<b title="${'"><script>'}">${'<i>'}${null}${false}${[html`<u>${1}</u>`, '&']}</b>`), '<b title="&quot;&gt;&lt;script&gt;">&lt;i&gt;<u>1</u>&amp;</b>');
  assert.equal(esc(undefined), '');
});
test('a study day starts at dayStart, so late-night work belongs to the day before', () => {
  assert.equal(T.keyOf(at(1, 43), 5), '2026-09-15');
  assert.equal(T.keyOf(at(5), 5), '2026-09-16');
  assert.equal(T.keyOf(at(0), 0), '2026-09-16');
  assert.equal(T.endOf('2026-09-16', 5), at(5, 0, 17));
  assert.equal(T.timeInDay('2026-09-15', '01:30', 5), at(1, 30));
});
test('date key helpers', () => {
  assert.equal(T.shiftKey('2026-02-28', 1), '2026-03-01');
  assert.equal(T.daysBetween('2026-09-16', '2026-10-01'), 15);
  assert.equal(T.fmtKey('2026-09-16'), 'Wed, Sep 16');
});
test('duration formats', () => {
  assert.equal(T.hms(3661e3), '1:01:01'); assert.equal(T.hm(59 * MIN), '59m'); assert.equal(T.hm(61 * MIN), '1h 01m');
  assert.equal(T.hmShort(90 * MIN), '1.5h'); assert.equal(T.hmShort(5 * MIN), '5m'); assert.equal(T.hmShort(11.2 * HOUR), '11h');
  assert.equal(T.mmss(59001), '1:00'); assert.equal(T.mmss(3600e3), '1:00:00'); assert.equal(T.mmss(-5), '0:00');
  assert.equal(T.durLabel(3723e3), '1h 2m 3s'); assert.equal(T.durLabel(0), '0s');
  assert.equal(T.swFmt(61230), '01:01.23'); assert.equal(T.swFmt(3600e3), '1:00:00.00'); assert.equal(T.clockHM(at(7, 5)), '07:05');
});
test('time zones: parts, labels and invalid zones', () => {
  assert.equal(T.tzParts('UTC', Date.UTC(2026, 0, 2, 3, 4, 5)).mi, 4);
  assert.equal(T.tzParts('Nope/Zone', 0), null); assert.equal(T.tzOffsetLabel('Nope/Zone', 0), '');
  assert.match(T.tzOffsetLabel('Pacific/Kiritimati', NOW), /hr|same/); assert.equal(T.cityName('America/New_York'), 'New York');
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(T.tzOffsetLabel(here, NOW), 'Today, same time');
});
test('geometry paths', () => {
  assert.match(arcPath(0, 0, 10, 0, 360), /^M0\.00 -10\.00A10 10 0 1 1/); assert.match(wedgePath(0, 0, 5, 10, 0, 15), /Z$/);
  assert.equal(luminance('#ffffff'), 1);
});

test('normalize returns valid defaults for junk input', () => {
  for (const junk of [null, undefined, 5, 'x', [], { subjects: 'no', settings: [], sw: 3, pomo: null, cities: ['<x>'] }]) {
    const s = normalize(junk);
    assert.equal(s.subjects.length, 5); assert.ok(s.cities.length); assert.equal(s.settings.theme, 'pixel');
  }
});
test('normalize strips markup-carrying ids, colors, zones and dates', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const s = normalize({ subjects: [{ id: evil }, { id: 'ok', name: evil, color: evil, kind: evil, goal: 1e9 }], sessions: [{ id: 'a', sid: evil, start: 1, end: 2 }, { id: 'b', sid: 'ok', start: 5, end: 2 }, { id: 'c', sid: 'ok', start: 1, end: 9, demo: 1 }], cities: [evil, 'Asia/Tokyo', 'Asia/Tokyo'], ddays: [{ id: 'x', date: evil }], alarms: [{ id: 'x', time: evil }, { id: 'y', time: '07:30', days: [1, 1, 9, 'x'] }], timers: [{ id: 'q', dur: NaN, state: evil, sound: evil }], todos: [{ id: 't', day: '2026-01-01', text: evil }], recents: [{ dur: 5 }, { dur: 5000, label: 'a' }], timerLog: [{ t: 1, dur: 2 }, {}], running: { sid: evil, start: 1 }, settings: { customSounds: [{ id: evil }, { id: 'custom:a', name: 'n' }], sent: { [evil]: 1, '2026-01-01': 2 } } });
  assert.deepEqual(s.subjects.map(x => [x.id, x.color, x.kind, x.goal]), [['ok', '#9aa9a0', 'other', 1440]]);
  assert.deepEqual(s.sessions.map(x => x.id), ['c']); assert.deepEqual(s.cities, ['Asia/Tokyo']); assert.equal(s.ddays.length, 0);
  assert.deepEqual(s.alarms.map(a => a.days), [[1]]); assert.equal(s.timers[0].state, 'done'); assert.equal(s.running, null);
  assert.equal(s.recents.length, 1); assert.equal(s.timerLog.length, 1); assert.deepEqual(s.settings.sent, { '2026-01-01': 2 }); assert.equal(s.settings.customSounds.length, 1);
});
test('normalize migrates data written by version 1', () => {
  const s = normalize({ subjects: [{ id: 'cp', name: 'Mine', color: '#2f3aa8', kind: 'study', goal: 240 }], sessions: [sess('cp', 1, 5000)], running: { sid: 'cp', start: 9 }, alarms: [{ id: 'a', time: '07:00', days: [], on: true, last: '' }], settings: { theme: 'glassdark', tab: 'planner', sound: false, tg: { token: 't', chat: 42 } } });
  assert.equal(s.subjects[0].archived, false); assert.equal(s.sessions.length, 1); assert.equal(s.running.sid, 'cp');
  assert.deepEqual([s.settings.theme, s.settings.tab, s.settings.planMode, s.settings.sounds.on], ['pixel', 'plan', 'planner', false]);
  assert.equal(s.settings.tg.chat, '42');
  assert.equal(normalize({ settings: { tab: 'stopwatch' } }).settings.timerMode, 'stopwatch');
});
test('normalize moves older saves to the pixel theme once, then respects the choice', () => {
  const theme = settings => normalize({ settings }).settings.theme;
  assert.equal(theme({}), 'pixel'); assert.equal(theme({ theme: 'graphite' }), 'pixel');
  assert.equal(theme({ theme: 'graphite', look: 3 }), 'graphite'); assert.equal(theme({ theme: 'nope', look: 3 }), 'pixel');
  assert.equal(normalize(normalize({ settings: { theme: 'oled' } })).settings.look, 3);
});
test('normalize gives duplicate ids a new, stable id and keeps every row', () => {
  const rows = [sess('deep', 1, 5, 'a'), sess('deep', 6, 9, 'a'), sess('deep', 10, 12, 'a-2'), sess('deep', 13, 14, 'a')];
  const s = normalize({ sessions: rows, todos: [1, 2].map(n => ({ id: 'x'.repeat(40), day: '2026-01-01', text: String(n) })) });
  assert.deepEqual(s.sessions.map(x => [x.id, x.start]), [['a', 1], ['a-3', 6], ['a-2', 10], ['a-4', 13]]);
  assert.equal(new Set(s.todos.map(t => t.id)).size, 2); assert.ok(s.todos.every(t => t.id.length <= 40));
  assert.deepEqual(normalize(s), s); assert.equal(P.removeById(s, 'sessions', 'a').state.sessions.length, 3);
  const many = normalize({ sessions: Array.from({ length: 20000 }, (_, i) => sess('deep', i + 1, i + 2, 'a')) }); assert.equal(new Set(many.sessions.map(x => x.id)).size, 20000);
});
test('normalize is idempotent', () => { const s = P.withDemo(normalize({}), NOW); assert.deepEqual(normalize(JSON.parse(JSON.stringify(s))), s); });
test('backups leave out Telegram credentials and restoring keeps this device’s', () => {
  const s = base(); const mine = { ...s, settings: { ...s.settings, tg: { ...s.settings.tg, token: 'SECRET', chat: '99', bot: 'b', chatName: 'me' } } };
  const text = JSON.stringify(toBackup(mine, NOW));
  assert.ok(!/SECRET|"99"/.test(text)); assert.equal(fromBackup(text, mine, NOW).state.settings.tg.token, 'SECRET');
  assert.throws(() => fromBackup('{}', mine, NOW)); assert.throws(() => fromBackup('nope', mine, NOW));
});
test('restoring an older backup keeps this device’s sent marks, so nothing is sent twice', () => {
  const s = base(), now = { ...s, settings: { ...s.settings, sent: { '2026-09-16': 5 }, sentW: { '2026-09-14': 6 } } };
  const r = fromBackup(JSON.stringify(toBackup(s, NOW)), now, NOW).state;
  assert.deepEqual([r.settings.sent, r.settings.sentW], [{ '2026-09-16': 5 }, { '2026-09-14': 6 }]);
});
test('credential format checks', () => { assert.ok(isToken('123456789:' + 'A'.repeat(35))); assert.ok(!isToken('123/../x')); assert.ok(isChat('-100123')); assert.ok(!isChat('a b')); });
test('default data holds nothing personal', () => { assert.ok(!/programming|IFM|Dushanbe|Tashkent/i.test(JSON.stringify({ ...defaults(), cities: [] }))); });

test('day totals split study, break and other, and clip to the day', () => {
  const s = base({ sessions: [sess('deep', at(4), at(6)), sess('brk', at(6), at(6, 10)), sess('fun', at(7), at(8)), sess('practice', at(9), at(12))] });
  const a = C.dayAgg(s, '2026-09-16', NOW);
  assert.deepEqual([a.study, a.brk, a.other, a.count], [4 * HOUR, 10 * MIN, HOUR, 2]); assert.equal(a.longest.sid, 'practice'); assert.equal(a.first, at(5)); assert.equal(a.last, at(12));
  const map = C.bucketByDay(s, '2026-09-14', '2026-09-16', NOW);
  assert.equal(map['2026-09-15'].study, HOUR); assert.equal(map['2026-09-16'].study, 4 * HOUR); assert.equal(map['2026-09-16'].first, at(5));
});
test('start, stop, toggle and switch subjects without mutating state', () => {
  const s0 = deepFreeze(base());
  const s1 = deepFreeze(C.startSubject(s0, 'deep', at(9))); assert.equal(C.startSubject(s1, 'deep', at(10)), s1);
  const s2 = deepFreeze(C.toggleSubject(s1, 'practice', at(10))); assert.equal(s2.sessions[0].end, at(10)); assert.equal(s2.running.sid, 'practice');
  assert.equal(C.toggleSubject(s2, 'practice', at(10) + 500).sessions.length, 1); assert.equal(C.stopRunning(s0, NOW), s0);
  assert.equal(C.toggleSubject({ ...s1, pomo: { ...s1.pomo, on: true } }, 'deep', at(10)).pomo.on, false);
});
test('streak counts consecutive 30 minute days and tolerates an unfinished today', () => {
  const s = base({ sessions: [13, 14, 15].map(d => sess('deep', at(9, 0, d), at(10, 0, d))) });
  assert.equal(C.streakAt(s, '2026-09-16', NOW), 3); assert.equal(C.streakAt(base(), '2026-09-16', NOW), 0);
});
test('a forgotten session is stopped at the limit', () => {
  const s = base({ running: { sid: 'deep', start: NOW - 7 * HOUR } });
  assert.equal(C.stopForgotten(s, NOW).sessions[0].end, NOW - HOUR); assert.equal(C.stopForgotten(base({ running: { sid: 'deep', start: NOW } }), NOW).sessions.length, 0);
});
test('removing a used subject archives it so history stays correct', () => {
  const s = base({ sessions: [sess('deep', at(9), at(10))], running: { sid: 'practice', start: at(11) } });
  const a = C.removeSubject(s, 'deep', NOW); assert.equal(C.dayAgg(a, '2026-09-16', NOW).study, 5 * HOUR); assert.ok(!C.activeSubjects(a).some(x => x.id === 'deep')); assert.equal(a.pomo.sid, '');
  assert.equal(C.removeSubject(s, 'fun', NOW).subjects.length, 4); assert.equal(C.removeSubject(s, 'practice', NOW).running, null);
  assert.equal(C.removeSubject(s, 'brk', NOW).pomo.breakSid, '');
});
test('flow merges short pauses, marks idle gaps and summarises switches', () => {
  const s = base({ sessions: [sess('deep', at(9), at(10)), sess('deep', at(10, 2), at(10, 30)), sess('brk', at(10, 30), at(10, 40)), sess('deep', at(12), at(13))] });
  const f = C.flowSteps(s, '2026-09-16', NOW); assert.deepEqual(f.map(x => x.idle ? 'idle' : x.sid), ['deep', 'brk', 'idle', 'deep']);
  const sm = C.flowSummary(s, '2026-09-16', NOW); assert.equal(sm.switches, 2); assert.equal(sm.top.n, 1); assert.equal(C.flowSummary(base(), '2026-09-16', NOW).top, null);
});
test('study by hour spreads across the clock', () => {
  const h = C.studyByHour(base({ sessions: [sess('deep', at(9, 30), at(11, 15)), sess('brk', at(12), at(13))] }), at(0), at(23), NOW);
  assert.deepEqual([h[9], h[10], h[11], h[12]], [30 * MIN, HOUR, 15 * MIN, 0]);
});
test('names and colors of unknown subjects fall back', () => { assert.equal(C.nameOf(base(), 'zz'), 'Deleted subject'); assert.equal(C.colorOf(base(), 'zz'), '#888888'); assert.equal(C.kindOf(base(), 'zz'), 'other'); });

test('ranges and anchors', () => {
  assert.equal(R.rangeOf('week', '2026-09-16').from, '2026-09-14'); assert.equal(R.rangeOf('month', '2026-02-10').days, 28); assert.equal(R.rangeOf('day', '2026-09-16').days, 1);
  assert.equal(R.stepAnchor('month', '2026-01-31', 1), '2026-02-01'); assert.equal(R.stepAnchor('week', '2026-09-16', -1), '2026-09-09'); assert.equal(R.stepAnchor('day', '2026-09-16', 1), '2026-09-17');
});
test('range summary and habits', () => {
  const s = base({ sessions: [sess('deep', at(9, 0, 14), at(14, 0, 14)), sess('deep', at(10, 0, 15), at(11, 0, 15))] }), r = R.rangeOf('week', '2026-09-16');
  const sm = R.rangeSummary(s, r, C.bucketByDay(s, r.from, r.to, NOW), NOW);
  assert.deepEqual([sm.study, sm.active, sm.hits, sm.elapsed, sm.best.key, sm.avgStart], [6 * HOUR, 2, 1, 3, '2026-09-14', 9.5]);
  const h = R.habitScores(s, sm, T.hm); assert.equal(h.values.length, 6); assert.ok(h.values.every(v => v >= 0 && v <= 1)); assert.equal(h.raw[3], '09:30');
  assert.equal(R.hourLabel(9.999), '10:00'); assert.equal(R.hourLabel(null), '—');
  assert.equal(R.habitScores(s, R.rangeSummary(s, r, {}, NOW), T.hm).raw[4], '—');
});

test('slider mapping round-trips', () => { for (const m of [0, .25, 5, 15, 16, 60, 180]) assert.equal(K.fracToMs(K.msToFrac(m * MIN)), m * MIN); });
test('timer lifecycle', () => {
  let s = deepFreeze(K.startTimer(base(), { dur: 5 * MIN, label: 'a', sid: 'deep' }, NOW)); const id = s.timers[0].id;
  assert.equal(s.running.sid, 'deep'); assert.equal(K.remaining(s.timers[0], NOW + MIN), 4 * MIN);
  s = K.timerAction(s, id, 'pause', NOW + MIN); assert.equal(K.remaining(s.timers[0], NOW + HOUR), 4 * MIN);
  s = K.timerAction(s, id, 'resume', NOW + HOUR); s = K.timerAction(s, id, 'plus', NOW + HOUR); assert.equal(K.remaining(s.timers[0], NOW + HOUR), 5 * MIN);
  assert.equal(K.timerAction(s, id, 'bogus', NOW), s); s = K.timerAction(s, id, 'repeat', NOW); assert.equal(s.timers[0].endAt, NOW + 6 * MIN);
  assert.equal(K.timerAction(s, id, 'cancel', NOW).timers.length, 0);
});
test('two timers ending together both finish, and tracked time stops at the real end', () => {
  let s = K.startTimer(base(), { dur: 5 * MIN, sid: 'deep' }, NOW); s = K.startTimer(s, { dur: 5 * MIN, label: 'b' }, NOW);
  const r = K.finishTimers(s, NOW + 3 * HOUR);
  assert.equal(r.done.length, 2); assert.equal(r.state.sessions[0].end, NOW + 5 * MIN); assert.equal(r.state.timerLog.length, 2); assert.equal(K.remaining(r.state.timers[0], NOW), 0);
  assert.equal(K.finishTimers(r.state, NOW + 4 * HOUR).done.length, 0);
});
test('focus cycle alternates, catches up on schedule, and expires after a long sleep', () => {
  const s = K.startCycle(base(), NOW); assert.ok(s.pomo.on);
  const b = K.advanceCycle(s, NOW + 26 * MIN); assert.equal(b.event, 'break'); assert.equal(b.state.running.sid, 'brk'); assert.equal(b.state.sessions[0].end, NOW + 25 * MIN);
  const w = K.advanceCycle(s, NOW + 31 * MIN); assert.equal(w.event, 'work'); assert.equal(w.state.pomo.idx, 1); assert.equal(K.cycleRound(w.state.pomo), 2);
  const x = K.advanceCycle(s, NOW + 3 * HOUR); assert.equal(x.event, 'expired'); assert.equal(x.state.sessions.length, 1); assert.equal(x.state.sessions[0].end, NOW + 25 * MIN); assert.equal(x.state.running, null);
  assert.equal(K.advanceCycle(s, NOW).event, null); assert.equal(K.skipPhase(s, NOW + MIN).pomo.phase, 'short'); assert.equal(K.skipPhase(base(), NOW).pomo.on, false);
  let long = s; for (let i = 0; i < 7; i++) long = K.skipPhase(long, NOW + (i + 1) * MIN); assert.equal(long.pomo.phase, 'long'); assert.equal(K.phaseMs(long.pomo), 15 * MIN);
  assert.equal(K.startCycle({ ...base(), pomo: { ...base().pomo, sid: '' } }, NOW).pomo.on, false);
  assert.equal(K.skipPhase({ ...s, pomo: { ...s.pomo, breakSid: '' } }, NOW + MIN).running, null);
});
test('stopwatch', () => {
  let s = K.swAction(base(), 'start', NOW); s = K.swAction(s, 'start', NOW + 9); s = K.swAction(s, 'lap', NOW + 1000); s = K.swAction(s, 'lap', NOW + 3000);
  assert.deepEqual(s.sw.laps, [1000, 2000]); s = K.swAction(s, 'stop', NOW + 4000); assert.equal(K.swElapsed(s.sw, NOW + 9e9), 4000); s = K.swAction(s, 'lap', 0); assert.equal(s.sw.laps.length, 2);
  assert.equal(K.swAction(s, 'nope', 0), s); assert.equal(K.swAction(s, 'reset', 0).sw.state, 'idle');
});
test('alarms: simultaneous alarms all ring, once-alarms switch off, repeats stay on', () => {
  const alarms = [{ id: 'a', time: '15:00', days: [], on: true, snooze: 0, since: NOW - HOUR }, { id: 'b', time: '15:00', days: [3], on: true, snooze: 0, since: NOW - HOUR }, { id: 'c', time: '15:00', days: [4], on: true, snooze: 0, since: NOW - HOUR }];
  const r = K.dueAlarms(base({ alarms }), NOW); assert.deepEqual(r.ring.map(a => a.id), ['a', 'b']); assert.deepEqual(r.state.alarms.map(a => a.on), [false, true, true]);
  assert.equal(K.dueAlarms(r.state, NOW + 30e3).ring.length, 0);
});
test('alarms: late wake rings within the grace period only, snooze and rearm work', () => {
  const s = base({ alarms: [{ id: 'a', time: '15:00', days: [], on: true, snooze: 0, since: NOW - HOUR }] });
  assert.equal(K.dueAlarms(s, NOW + 5 * MIN).ring.length, 1);
  const late = K.dueAlarms(s, NOW + 2 * HOUR); assert.equal(late.ring.length, 0); assert.equal(late.state.alarms[0].on, false);
  const sn = K.snoozeAlarm(s, 'a', NOW); assert.equal(K.dueAlarms(sn, NOW + 8 * MIN).ring.length, 0); assert.equal(K.dueAlarms(sn, NOW + 9 * MIN).ring.length, 1);
  const on = K.setAlarmOn(s, 'a', true, NOW + 1000); assert.equal(K.dueAlarms(on, NOW + 2000).ring.length, 0);
  assert.equal(K.armAlarms(base({ alarms: [{ ...s.alarms[0], since: 0 }] }), NOW).alarms[0].since, NOW); assert.equal(K.armAlarms(s, NOW), s);
  assert.equal(K.nextAlarmIn(s.alarms[0], NOW), DAY); assert.equal(K.nextAlarmIn({ time: '15:30', days: [] }, NOW), 30 * MIN); assert.equal(K.lastOccurrence({ time: '16:00', days: [] }, NOW), NOW - 23 * HOUR);
});

test('to-dos: add, toggle, carry, remove with undo', () => {
  let s = P.addTodo(base(), { text: 'x', day: '2026-09-15' }); const id = s.todos[0].id;
  assert.ok(P.toggleTodo(s, id, NOW).todos[0].done); assert.equal(P.carryTodos(s, '2026-09-15', '2026-09-16').todos[0].day, '2026-09-16');
  const r = P.removeById(s, 'todos', id); assert.equal(r.state.todos.length, 0); assert.deepEqual(r.undo(r.state).todos, s.todos); assert.equal(r.undo(s), s);
  assert.equal(P.removeById(s, 'todos', 'none').state, s); assert.equal(P.removeById(s, 'todos', 'none').undo(s), s);
});
test('countdowns', () => {
  const s = base({ ddays: [{ id: 'b', name: 'B', date: '2026-10-01' }, { id: 'a', name: 'A', date: '2026-09-16' }, { id: 'p', name: 'P', date: '2026-01-01' }] });
  assert.deepEqual(P.upcomingDdays(s, '2026-09-16').map(d => d.id), ['a', 'b']); assert.deepEqual(s.ddays.map(d => P.ddayLabel(d, '2026-09-16')), ['D-15', 'D-Day', 'D+258']);
});
test('manual sessions validate and warn on overlap', () => {
  const add = (o, s = base()) => P.addManualSession(s, { key: '2026-09-16', sid: 'deep', from: '09:00', to: '10:00', ...o }, NOW);
  assert.equal(add({}).state.sessions.length, 1); assert.match(add({}, add({}).state).message, /overlap/); assert.match(add({ sid: '' }).error, /Choose/); assert.match(add({ to: '16:00' }).error, /future/);
  assert.match(add({ key: '2026-09-14', from: '05:00', to: '23:00' }).error, /16 hours/); assert.equal(add({ key: '2026-09-15', from: '23:00', to: '01:00' }).state.sessions[0].end, at(1));
});
test('demo data can be added and removed cleanly', () => { const s = P.withDemo(base(), NOW); assert.ok(s.sessions.length > 100); assert.ok(s.sessions.every(x => x.end > x.start && x.end <= NOW)); assert.equal(P.withoutDemo(s).sessions.length, 0); assert.equal(P.withDemo(base({ subjects: [] }), NOW).sessions.length, 0); });

const rich = () => base({ sessions: [sess('deep', at(9), at(11)), sess('brk', at(11), at(11, 10)), sess('practice', at(13), at(14))], running: { sid: 'deep', start: at(14, 30) }, todos: [{ id: 't', day: '2026-09-16', text: '<b>x</b>', sid: '', done: true, doneAt: 1 }], ddays: [{ id: 'd', name: 'Exam & co', date: '2026-09-17' }], timerLog: [{ t: at(10), dur: MIN, label: '' }] });
test('daily report escapes user text and covers the day', () => {
  const t = dailyReport(rich(), '2026-09-16', { now: NOW, late: true });
  for (const re of [/Study 3h 30m/, /&lt;b&gt;x/, /Exam &amp; co: 1 day left/, /Still running/, /1 timer finished/, /Sent late/, /idle/]) assert.match(t, re);
  assert.match(dailyReport(base(), '2026-09-16', { now: NOW }), /No time tracked/); assert.ok(!/goal/.test(dailyReport(base({ settings: { ...defaults().settings, goalMin: 0 } }), '2026-09-16', { now: NOW })));
  const many = { ...rich(), todos: Array.from({ length: 25 }, (_, i) => ({ id: `t${i}`, day: '2026-09-16', text: 'x'.repeat(200), done: false })) }; assert.match(dailyReport(many, '2026-09-16', { now: NOW }), /\+5 more/);
});
test('weekly report', () => { const t = weeklyReport(rich(), '2026-09-16', NOW); assert.match(t, /Week summary/); assert.match(t, /Best day Wednesday/); assert.match(weeklyReport(base(), '2026-09-16', NOW), /0m/); });
test('long reports drop whole lines so tags stay closed', () => { const t = fitLines(Array.from({ length: 300 }, () => `<b>${'x'.repeat(40)}</b>`)); assert.ok(t.length <= 4000); assert.equal((t.match(/<b>/g) || []).length, (t.match(/<\/b>/g) || []).length); });
test('color emoji', () => { assert.deepEqual(['#ff0000', '#ff8800', '#ffee00', '#00ff00', '#0000ff', '#b000ff', '#ffffff', '#000000', '#ff00aa'].map(colorEmoji), ['🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '⬜', '⬛', '🟪']); assert.equal(dayFraction(base(), '2026-09-16', at(17)), .5); });
test('due report: catch-up first, then today, then weekly, never twice', () => {
  const tg = (o, extra = {}, s = rich()) => ({ ...s, settings: { ...s.settings, ...extra, tg: { ...s.settings.tg, ...o } } });
  assert.equal(dueReport(tg({ auto: false }), NOW), null); assert.equal(dueReport(tg({ time: '23:30' }), NOW), null);
  assert.deepEqual(dueReport(tg({ time: '14:00' }), NOW), { kind: 'day', key: '2026-09-16', late: false }); assert.equal(dueReport(tg({ time: '14:00' }, { sent: { '2026-09-16': 1 } }), NOW), null);
  const next = NOW + DAY; assert.deepEqual(dueReport(tg({ since: '2026-09-10' }), next), { kind: 'day', key: '2026-09-16', late: true }); assert.equal(dueReport(tg({ since: '2026-09-17' }), next), null);
  const sunday = at(23, 45, 20); assert.deepEqual(dueReport(tg({ since: '2026-09-20' }, { sent: { '2026-09-20': 1 } }), sunday), { kind: 'week', key: '2026-09-20' });
});
