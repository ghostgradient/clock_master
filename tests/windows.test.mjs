import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY } from '../js/core/state.js';
import { startSubject, stopRunning } from '../js/core/sessions.js';

const todo = id => s => ({ ...s, todos: [...s.todos, { id, day: '2026-01-01', text: id, sid: '', done: false, doneAt: 0 }] });
const drop = id => s => ({ ...s, todos: s.todos.filter(t => t.id !== id) });
let n = 0;
/* Windows of one origin. Each sees its own writes at once and the others' only after see(), like separate processes */
async function desktop(count, first = {}) {
  let truth = JSON.stringify(first), erased = [];
  const open = async i => {
    let view = truth;
    const storage = { length: 0, key: () => null, getItem: k => k === STORAGE_KEY ? view : null, setItem: (k, v) => { if (k === STORAGE_KEY) view = truth = v; }, removeItem: k => { if (k === STORAGE_KEY) view = truth = null; } };
    const use = fn => { globalThis.localStorage = storage; return fn(); };
    const store = await import(`../js/services/store.js?windows=${n++}`);
    use(() => { store.load(); store.setSaveHandlers({ failed: assert.fail, saved: () => { }, erased: () => erased.push(i) }); });
    return { do: change => use(() => store.update(change)), save: () => use(store.flush), see: () => { view = truth; use(store.sync); }, erase: () => use(store.eraseAll), todos: () => store.getState().todos.map(t => t.id).sort().join(), state: store.getState };
  };
  const all = [];
  for (let i = 0; i < count; i++) all.push(await open(i));
  return { all, erased, stored: () => JSON.parse(truth), settle: () => { for (let i = 0; i < 4; i++) all.forEach(w => { w.see(); w.save(); }); } };
}
const agree = (d, todos) => { d.settle(); d.all.forEach(w => assert.equal(w.todos(), todos)); assert.equal(d.stored().todos.map(t => t.id).sort().join(), todos); };

test('edits made in two windows before either hears of the other are both kept', async () => {
  const d = await desktop(2), [a, b] = d.all;
  a.do(todo('a')); b.do(todo('b')); a.save(); b.see(); b.save();
  agree(d, 'a,b');
});
test('a window that saves without having seen the other one’s save does not wipe it out', async () => {
  const d = await desktop(2), [a, b] = d.all;
  a.do(todo('a')); a.save(); b.do(todo('b')); b.save(); agree(d, 'a,b');
  a.do(todo('c')); a.save(); a.do(todo('d')); a.save(); b.do(todo('e')); b.save(); b.do(drop('a')); b.save();
  agree(d, 'b,c,d,e');
});
test('three windows and a missed save in between still agree', async () => {
  const d = await desktop(3), [a, b, c] = d.all;
  a.do(todo('a')); a.save(); b.do(todo('b')); b.save(); b.do(todo('b2')); b.save(); c.do(todo('c')); c.save();
  agree(d, 'a,b,b2,c');
  a.do(drop('b')); a.save(); c.do(todo('c2')); c.save(); b.do(drop('c')); b.save();
  agree(d, 'a,b2,c2');
});
test('subjects started in both windows are both recorded', async () => {
  const d = await desktop(2), [a, b] = d.all;
  a.do(s => startSubject(s, 'deep', 1e12)); b.do(s => startSubject(s, 'reading', 1e12 + 6e4)); d.settle();
  d.all.forEach(w => { assert.equal(w.state().running.sid, 'reading'); assert.deepEqual(w.state().sessions.map(x => x.sid), ['deep']); });
  a.do(s => stopRunning(s, 1e12 + 12e4)); b.do(s => stopRunning(s, 1e12 + 12e4 + 300)); d.settle();
  d.all.forEach(w => assert.equal(w.state().sessions.length, 2));
});
test('an idle window takes over changes without saving again', async () => {
  const d = await desktop(2), [a, b] = d.all;
  a.do(todo('a')); a.save();
  const { rev } = d.stored(); b.see(); b.save(); a.see(); a.save();
  assert.equal(d.stored().rev, rev); assert.equal(b.todos(), 'a');
});
test('erasing in one window is not undone by unsaved or later edits in another', async () => {
  const d = await desktop(2), [a, b] = d.all;
  b.do(todo('b')); b.save(); a.see(); b.do(todo('late')); a.erase(); b.see();
  assert.deepEqual(d.erased, [1]); b.do(todo('x')); b.save();
  assert.equal(d.stored(), null);
});
