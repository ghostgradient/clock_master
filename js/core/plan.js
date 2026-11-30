/* To-dos, countdowns, manual sessions and demo data. */
import { DAY, HOUR, MIN, clockHM, daysBetween, keyOf, hm, shiftKey, startOf, timeInDay } from '../lib/time.js';
import { activeSubjects, todayKey } from './sessions.js';
import { uid } from './state.js';

export const addTodo = (s, { text, sid = '', day }) => ({ ...s, todos: [...s.todos, { id: uid(), day, text, sid, done: false, doneAt: 0 }] });
export const toggleTodo = (s, id, now) => ({ ...s, todos: s.todos.map(t => t.id === id ? { ...t, done: !t.done, doneAt: t.done ? 0 : now } : t) });
export const carryTodos = (s, to) => ({ ...s, todos: s.todos.map(t => t.day < to && !t.done ? { ...t, day: to } : t) });
/* Removal that can be undone into the same position */
export function removeById(s, field, id) {
  const index = s[field].findIndex(x => x.id === id);
  if (index < 0) return { state: s, undo: x => x };
  const gone = s[field][index];
  return {
    state: { ...s, [field]: s[field].filter(x => x.id !== id) },
    undo: x => x[field].some(y => y.id === id) ? x : { ...x, [field]: [...x[field].slice(0, index), gone, ...x[field].slice(index)] }
  };
}
export const upcomingDdays = (s, key) => s.ddays.filter(d => d.date >= key).sort((a, b) => a.date < b.date ? -1 : 1);
export function ddayLabel(d, key) { const n = daysBetween(key, d.date); return n === 0 ? 'D-Day' : n > 0 ? `D-${n}` : `D+${-n}`; }

const MAX_MANUAL = 16 * HOUR;
export function addManualSession(s, { key, sid, from, to }, now) {
  if (!sid || !from || !to) return { state: s, error: 'Choose a subject and both times' };
  const start = timeInDay(key, from, s.settings.dayStart);
  const rawEnd = timeInDay(key, to, s.settings.dayStart), end = rawEnd <= start ? rawEnd + DAY : rawEnd;
  if (end > now) return { state: s, error: 'That session ends in the future' };
  if (end - start > MAX_MANUAL) return { state: s, error: 'Sessions are capped at 16 hours' };
  const overlap = s.sessions.some(x => x.start < end && x.end > start) || (!!s.running && s.running.start < end);
  return { state: { ...s, sessions: [...s.sessions, { id: uid(), sid, start, end }] }, message: overlap ? 'Added. It overlaps another session' : `Added ${hm(end - start)}` };
}

/* Changes a recorded session. A time left as it was keeps its exact seconds. */
export function editSession(s, id, { sid, from, to }, now) {
  const old = s.sessions.find(x => x.id === id);
  if (!old) return { state: s, error: 'That session no longer exists' };
  if (!sid || !from || !to) return { state: s, error: 'Choose a subject and both times' };
  const key = keyOf(old.start, s.settings.dayStart), at = hhmm => timeInDay(key, hhmm, s.settings.dayStart);
  const start = from === clockHM(old.start) ? old.start : at(from);
  const sameEnd = to === clockHM(old.end) && old.end > start, rawEnd = at(to), end = sameEnd ? old.end : rawEnd <= start ? rawEnd + DAY : rawEnd;
  if (end > now) return { state: s, error: 'That session ends in the future' };
  if (end - start > Math.max(MAX_MANUAL, old.end - old.start)) return { state: s, error: 'Sessions are capped at 16 hours' };
  const overlap = s.sessions.some(x => x.id !== id && x.start < end && x.end > start) || (!!s.running && s.running.start < end);
  return { old, state: { ...s, sessions: s.sessions.map(x => x.id === id ? { ...x, sid, start, end } : x) }, message: overlap ? 'Saved. It overlaps another session' : `Saved, ${hm(end - start)}` };
}

export function withDemo(s, now) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const subjects = activeSubjects(s), study = subjects.filter(x => x.kind === 'study').map(x => x.id);
  const brk = subjects.find(x => x.kind === 'break')?.id, fun = subjects.find(x => x.kind === 'other')?.id, today = todayKey(s, now);
  if (!study.length) return s;
  const out = [], push = (sid, start, len) => out.push({ id: uid(), sid, start, end: start + len, demo: true });
  for (let back = 34; back >= 1; back--) {
    if (rnd() < .12) continue;
    let t = startOf(shiftKey(today, -back), s.settings.dayStart) + (3 + rnd() * 4) * HOUR;
    for (let block = 3 + Math.floor(rnd() * 4); block > 0; block--) {
      const len = (25 + rnd() * 80) * MIN, pause = (6 + rnd() * 14) * MIN;
      push(study[Math.floor(rnd() ** 1.6 * study.length)], t, len);
      t += len;
      if (brk && rnd() < .8) { push(brk, t, pause); t += pause; }
      t += rnd() * 40 * MIN;
    }
    if (fun && rnd() < .5) push(fun, t + 30 * MIN, (20 + rnd() * 60) * MIN);
  }
  return { ...s, sessions: [...s.sessions, ...out] };
}
export const withoutDemo = s => ({ ...s, sessions: s.sessions.filter(x => !x.demo) });
