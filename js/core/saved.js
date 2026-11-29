/* Reads the stored text and says whether normalize() could use all of it */
import { countRows } from './backup.js';
import { isObj, normalize } from './state.js';

const LISTS = ['subjects', 'sessions', 'todos', 'ddays', 'timers', 'recents', 'timerLog', 'cities', 'alarms'], OBJECTS = ['sw', 'pomo', 'settings'];
const has = v => v !== undefined && v !== null;
export function readSaved(raw) {
  let data;
  try { data = JSON.parse(raw || '{}'); } catch { return { data: {}, state: normalize({}), ok: false }; }
  const state = normalize(data);
  const ok = isObj(data) && LISTS.every(f => !has(data[f]) || Array.isArray(data[f])) && OBJECTS.every(f => !has(data[f]) || isObj(data[f])) && (!data.running || !!state.running) && !countRows(data, state).skipped;
  return { data: isObj(data) ? data : {}, state, ok };
}
/* Works on text because the copy may not be valid JSON */
export const withoutCredentials = text => text.replace(/"(token|chat|chatName|bot)"\s*:\s*("(?:[^"\\]|\\.)*"?|-?\d+)/g, '"$1":""');
