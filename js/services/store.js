/* Single source of truth. State is immutable; every change goes through update(). */
import { merge, same } from '../core/merge.js';
import { readSaved } from '../core/saved.js';
import { STORAGE_KEY, normalize, uid } from '../core/state.js';

const SAVE_DELAY = 200, RETRY = 10000, LINE = 12, COPIES = 3, COPY_KEY = `${STORAGE_KEY}.corrupt`;
let state = normalize({});
let erased = false, uncopied = null;
let saved = state, saveTimer = 0, handlers = { failed: () => { }, saved: () => { }, erased: () => { } };
/* Every save carries its own id and the ids it builds on (`line`), so another window can find the last state both knew */
let savedRaw = null, line = [], known = new Map();
/* Changes to these are saved without waiting: losing a start or stop costs real time */
const URGENT = ['running', 'pomo', 'timers', 'sw'];
const listeners = new Set();

/* One failing listener must not block the others or the caller (a timer could lose its ring) */
function emit() { listeners.forEach(fn => { try { fn(state); } catch (error) { console.error(error); } }); }
export const getState = () => state;
export const subscribe = fn => { listeners.add(fn); };
export const setSaveHandlers = next => { handlers = next; };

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
/* Saves from older versions carry no id; every window derives the same one from the text */
const textId = raw => `text${Array.from(raw || '').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`;
const ancestry = (raw, data) => [data.rev || textId(raw), ...(Array.isArray(data.line) ? data.line : [])];
function adopt(raw, { data, state: theirs }) {
  const ids = ancestry(raw, data);
  saved = theirs;
  savedRaw = raw;
  line = [...new Set([...ids, ...line])].slice(0, LINE);
  known = new Map([...known, [ids[0], theirs]].slice(-LINE));
}
/* Takes in what another window saved, keeping this window's own unsaved changes */
function absorb(raw) {
  if (raw === null) { erased = true; clearTimeout(saveTimer); handlers.erased(); return; }
  const found = readSaved(raw);
  if (!found.ok) { keepUnreadable(raw); savedRaw = raw; saved = null; return; }
  const shared = ancestry(raw, found.data).find(id => known.has(id));
  const next = merge(known.get(shared) ?? saved ?? state, state, found.state);
  state = same(next, found.state) ? found.state : next;
  adopt(raw, found);
}
export function sync() {
  if (erased) return;
  const before = state;
  try { const raw = localStorage.getItem(STORAGE_KEY); if (raw !== savedRaw) absorb(raw); }
  catch (error) { console.warn('Could not read what another window saved', error); }
  if (state !== saved && !erased) schedule();
  if (state !== before) emit();
}
/* Returns what went wrong, if anything: 'blocked' (nothing can be saved), 'unreadable', or 'uncopied' (unreadable and no room for a copy) */
export function load() {
  let raw;
  try { raw = localStorage.getItem(STORAGE_KEY); }
  catch (error) { console.warn('Storage is blocked', error); return 'blocked'; }
  const found = readSaved(raw);
  state = found.state;
  adopt(raw, found);
  if (found.ok) return null;
  console.warn('Saved data could not be read');
  try { keepUnreadable(raw); } catch (error) { console.warn('No room for a copy yet', error); return 'uncopied'; }
  return 'unreadable';
}
function write() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (uncopied !== null) keepUnreadable(uncopied);
  const rev = uid(), raw = JSON.stringify({ ...state, rev, line });
  localStorage.setItem(STORAGE_KEY, raw);
  adopt(raw, { data: { rev }, state });
  try { localStorage.setItem('clockOfMaster.look', state.settings.theme); } catch (error) { console.warn(error); }
}
/* A failed save leaves `saved` behind `state`, so every later flush() tries again */
export function saveNow() {
  sync();
  if (erased) return;
  try { write(); }
  catch (error) { console.warn('Could not save', error); handlers.failed(error); return; }
  handlers.saved();
}
const schedule = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, SAVE_DELAY); };
/* Swaps in a whole new state, or throws and changes nothing if it cannot be saved */
export function replace(next) {
  sync();
  if (erased) return;
  const before = state;
  state = next;
  try { write(); }
  catch (error) { state = before; if (state !== saved) schedule(); throw error; }
  handlers.saved();
  emit();
}
export function update(change) {
  const before = state;
  state = change(before);
  if (state === before) return state;
  schedule();
  emit();
  if (URGENT.some(field => state[field] !== before[field])) flush();
  return state;
}
export const flush = () => { if (state !== saved) saveNow(); };
export const keepSaving = () => setInterval(flush, RETRY);
export function watchOtherTabs() {
  /* A null key means the whole storage was cleared */
  addEventListener('storage', e => { if (e.key === STORAGE_KEY || e.key === null) sync(); });
}
export function eraseAll() {
  erased = true;
  clearTimeout(saveTimer);
  saveTimer = 0;
  [STORAGE_KEY, ...copyKeys(), ...storageKeys().filter(k => k.startsWith('clockOfMaster.claim.')), 'clockOfMaster.look', 'clockOfMaster.theme'].forEach(key => localStorage.removeItem(key));
}
