import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY } from '../js/core/state.js';
import { startSubject, stopRunning } from '../js/core/sessions.js';
import { startTimer, swAction } from '../js/core/timers.js';

let n = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));
/* A fresh copy of the store module stands for one window */
export async function openWindow(storage) {
  globalThis.localStorage = storage;
  const store = await import(`../js/services/store.js?window=${n++}`);
  store.load();
  return store;
}
export function fakeStorage(full = () => false) {
  const map = new Map();
  return { map, get length() { return map.size; }, key: i => [...map.keys()][i], getItem: k => map.get(k) ?? null, removeItem: k => map.delete(k), setItem: (k, v) => { if (full()) throw new Error('QuotaExceededError'); map.set(k, v); }, saved: () => JSON.parse(map.get(STORAGE_KEY) || 'null') };
}
const todo = id => s => ({ ...s, todos: [...s.todos, { id, day: '2026-01-01', text: id, sid: '', done: false, doneAt: 0 }] });

test('starting or stopping anything is saved at once; other edits wait a moment', async () => {
  const storage = fakeStorage(), w = await openWindow(storage), now = Date.now();
  w.update(todo('a')); assert.equal(storage.saved(), null);
  w.update(s => startSubject(s, 'deep', now)); assert.equal(storage.saved().running.sid, 'deep');
  w.update(s => stopRunning(s, now + 5000)); assert.equal(storage.saved().sessions.length, 1);
  w.update(s => startTimer(s, { dur: 6e4 }, now)); assert.equal(storage.saved().timers.length, 1);
  w.update(s => swAction(s, 'start', now)); assert.equal(storage.saved().sw.state, 'run');
  w.update(todo('b')); assert.equal(storage.saved().todos.length, 1);
  await wait(260); assert.equal(storage.saved().todos.length, 2);
});
test('a failed save stays unsaved, is tried again by flush, and reports both outcomes', async () => {
  let full = true;
  const storage = fakeStorage(() => full), w = await openWindow(storage), log = [];
  w.setSaveHandlers({ erased: () => { }, failed: () => log.push('failed'), saved: () => log.push('saved') });
  w.update(s => startSubject(s, 'deep', 5)); w.flush(); assert.deepEqual(log, ['failed', 'failed']);
  full = false; w.flush(); assert.deepEqual(log, ['failed', 'failed', 'saved']); assert.equal(storage.saved().running.sid, 'deep');
  storage.map.clear(); w.flush(); assert.equal(storage.saved(), null, 'nothing left to save');
});
test('a replacement that does not fit changes nothing and keeps earlier edits waiting to be saved', async () => {
  let full = false;
  const storage = fakeStorage(() => full), w = await openWindow(storage), before = w.update(todo('a'));
  full = true; assert.throws(() => w.replace({ ...before, todos: [] })); assert.equal(w.getState(), before);
  full = false; w.flush(); assert.equal(storage.saved().todos.length, 1);
});
