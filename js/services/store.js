/* Single source of truth. State is immutable; every change goes through update(). */
import { readSaved } from '../core/saved.js';
import { STORAGE_KEY, normalize } from '../core/state.js';

const SAVE_DELAY = 200, COPIES = 3, COPY_KEY = `${STORAGE_KEY}.corrupt`;
let state = normalize({});
let erased = false, uncopied = null;
let saveTimer = 0, onSaveError = () => { };
const listeners = new Set();

/* One failing listener must not block the others or the caller (a timer could lose its ring) */
function emit() { listeners.forEach(fn => { try { fn(state); } catch (error) { console.error(error); } }); }
export const getState = () => state;
export const subscribe = fn => { listeners.add(fn); };
export const setSaveErrorHandler = fn => { onSaveError = fn; };

const storageKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
const copyKeys = () => storageKeys().filter(k => k.startsWith(COPY_KEY)).sort();
const copies = () => copyKeys().map(k => localStorage.getItem(k));
export function unreadableCopies() { try { return uncopied === null ? copies() : [...copies(), uncopied]; } catch { return []; } }
/* Once the user has exported it, the original may be replaced */
export const releaseUnreadable = () => { uncopied = null; };
/* Until a copy fits, `uncopied` keeps write() from replacing the only one there is */
function keepUnreadable(raw) {
  uncopied = raw;
  if (!copies().includes(raw)) localStorage.setItem(`${COPY_KEY}.${Date.now()}`, raw);
  uncopied = null;
  copyKeys().slice(0, -COPIES).forEach(k => localStorage.removeItem(k));
}
/* Returns what went wrong, if anything: 'blocked' (nothing can be saved), 'unreadable', or 'uncopied' (unreadable and no room for a copy) */
export function load() {
  let raw;
  try { raw = localStorage.getItem(STORAGE_KEY); }
  catch (error) { console.warn('Storage is blocked', error); return 'blocked'; }
  const saved = readSaved(raw);
  ({ state } = saved);
  if (saved.ok) return null;
  console.warn('Saved data could not be read');
  try { keepUnreadable(raw); } catch (error) { console.warn('No room for a copy yet', error); return 'uncopied'; }
  return 'unreadable';
}
function write() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (uncopied !== null) keepUnreadable(uncopied);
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
  [STORAGE_KEY, ...copyKeys(), 'clockOfMaster.look', 'clockOfMaster.theme'].forEach(key => localStorage.removeItem(key));
}
