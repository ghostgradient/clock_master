import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../js/core/state.js';
import * as C from '../js/core/sessions.js';
import * as K from '../js/core/timers.js';

const MIN = 6e4, NOW = new Date(2026, 8, 16, 15).getTime(), m = n => NOW + n * MIN;
const total = (s, sid = 'deep') => s.sessions.filter(x => x.sid === sid).reduce((n, x) => n + x.end - x.start, 0) / MIN;
const start = (s, dur, at = NOW, sid = 'deep') => K.startTimer(s, { dur: dur * MIN, sid }, at);
const first = s => s.timers[0].id, act = (s, move, at, id = first(s)) => K.timerAction(s, id, move, at);

test('a linked timer tracks only while it runs: pause, resume, finish', () => {
  let s = start(defaults(), 10);
  s = act(s, 'pause', m(2)); assert.equal(s.running, null);
  s = act(s, 'resume', m(32)); assert.deepEqual(s.running, { sid: 'deep', start: m(32) });
  s = K.finishTimers(s, m(50)).state; assert.equal(total(s), 10); assert.equal(s.running, null);
});
test('cancelling a linked timer ends tracking, repeating it starts again', () => {
  const s = start(defaults(), 10), gone = act(s, 'cancel', m(3));
  assert.equal(gone.running, null); assert.equal(total(gone), 3);
  const again = act(K.finishTimers(s, m(11)).state, 'repeat', m(20));
  assert.equal(again.running.start, m(20)); assert.equal(total(K.finishTimers(again, m(40)).state), 20);
  assert.equal(act(act(s, 'pause', m(2)), 'cancel', m(5)).sessions.length, 1, 'cancelling a paused timer changes nothing more');
});
test('pausing or cancelling leaves other tracking alone', () => {
  const other = C.startSubject(start(defaults(), 10), 'reading', m(1));
  assert.equal(act(other, 'pause', m(2)).running.sid, 'reading'); assert.equal(act(other, 'cancel', m(2)).running.sid, 'reading');
  const two = start(start(defaults(), 10), 20, m(1));
  assert.equal(act(two, 'pause', m(2)).running.sid, 'deep', 'the second timer still tracks this subject');
  const plain = K.startTimer(C.startSubject(defaults(), 'deep', NOW), { dur: MIN }, NOW);
  assert.equal(act(plain, 'cancel', m(1)).running.sid, 'deep');
  assert.equal(act(act(plain, 'pause', m(1)), 'resume', m(2)).running.start, NOW);
});
test('a removed subject is not tracked again by resume or repeat', () => {
  const s = C.removeSubject(act(start(defaults(), 10), 'pause', m(1)), 'deep', m(2));
  assert.equal(act(s, 'resume', m(3)).running, null); assert.equal(act(s, 'repeat', m(3)).running, null);
});
test('undoing a cancelled linked timer tracks again', () => {
  const s = start(defaults(), 10), undo = x => ({ ...x, timers: s.timers }), gone = act(s, 'cancel', m(3));
  assert.deepEqual(K.uncancel(gone, undo, s.timers[0], true, m(3) + 4000).running, { sid: 'deep', start: m(3) + 4000 });
  assert.equal(K.uncancel(C.startSubject(gone, 'reading', m(4)), undo, s.timers[0], true, m(4)).running.sid, 'reading');
  assert.equal(K.uncancel(gone, undo, s.timers[0], true, m(11)).running, null);
});
test('two timers on one subject: tracking lasts until the last one ends', () => {
  const s = start(start(defaults(), 5), 15), a = K.finishTimers(s, m(5)).state;
  assert.equal(a.running.sid, 'deep'); assert.equal(total(K.finishTimers(a, m(15)).state), 15);
  assert.equal(total(K.finishTimers(s, m(90)).state), 15, 'also when both ended while the app was asleep');
});
test('a linked timer ends the focus cycle, as starting a subject does', () => {
  let s = start(K.startCycle(defaults(), NOW), 10, m(1), 'reading');
  assert.equal(s.pomo.on, false); s = K.finishTimers(s, m(30)).state;
  assert.deepEqual([total(s, 'deep'), total(s, 'reading'), s.running], [1, 10, null]);
  assert.ok(K.startTimer(K.startCycle(defaults(), NOW), { dur: MIN }, m(1)).pomo.on, 'an unlinked timer leaves the cycle alone');
  const resumed = act(K.startCycle(act(start(defaults(), 10, NOW, 'reading'), 'pause', m(1)), m(2)), 'resume', m(3));
  assert.equal(resumed.pomo.on, false); assert.equal(resumed.running.sid, 'reading');
});
