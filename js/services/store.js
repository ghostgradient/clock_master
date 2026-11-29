/* Single source of truth. State is immutable; every change goes through update(). */
import { STORAGE_KEY, normalize } from '../core/state.js';

const SAVE_DELAY = 200;
let state = normalize({});
let erased = false;
let saveTimer = 0, onSaveError = () => { };
const listeners = new Set();

/* One failing listener must not block the others or the caller (a timer could lose its ring) */
function emit() { listeners.forEach(fn => { try { fn(state); } catch (error) { console.error(error); } }); }
export const getState = () => state;
export const subscribe = fn => { listeners.add(fn); };
export const setSaveErrorHandler = fn => { onSaveError = fn; };

export function load() {
  const raw = localStorage.getItem(STORAGE_KEY);
  try { state = normalize(JSON.parse(raw || '{}')); }
  catch (error) {
    console.error('Stored data could not be read; kept a copy', error);
    localStorage.setItem(`${STORAGE_KEY}.corrupt`, raw);
    state = normalize({});
  }
  return state;
}
function write() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  try { localStorage.setItem('clockOfMaster.look', state.settings.theme); } catch (error) { console.warn(error); }
}
export function saveNow() {
  if (erased) return;
  try { write(); }
  catch (error) { console.error(error); onSaveError(error); }
}
const schedule = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, SAVE_DELAY); };
/* Swaps in a whole new state, or throws and changes nothing if it cannot be saved */
export function replace(next) {
  const before = state, pending = saveTimer;
  state = next;
  try { write(); }
  catch (error) { state = before; if (pending) schedule(); throw error; }
  emit();
}
export function update(change) {
  const next = change(state);
  if (next === state) return state;
  state = next;
  schedule();
  emit();
  return state;
}
export const flush = () => { if (saveTimer) saveNow(); };
export function watchOtherTabs() {
  addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    load();
    emit();
  });
}
export function eraseAll() {
  erased = true;
  clearTimeout(saveTimer);
  saveTimer = 0;
  ['', '.corrupt'].forEach(suffix => localStorage.removeItem(STORAGE_KEY + suffix));
  ['clockOfMaster.look', 'clockOfMaster.theme'].forEach(key => localStorage.removeItem(key));
}
