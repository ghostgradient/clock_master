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
export function saveNow() {
  if (erased) return;
  clearTimeout(saveTimer);
  saveTimer = 0;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); localStorage.setItem('clockOfMaster.look', state.settings.theme); }
  catch (error) { console.error(error); onSaveError(error); }
}
export function update(change) {
  const next = change(state);
  if (next === state) return state;
  state = next;
  if (!saveTimer) saveTimer = setTimeout(saveNow, SAVE_DELAY);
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
