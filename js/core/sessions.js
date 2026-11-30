/* Pure queries and transitions over tracked sessions. */
import { HOUR, MIN, endOf, keyOf, shiftKey, startOf } from '../lib/time.js';
import { uid } from './state.js';

export const STREAK_MIN = 30 * MIN;
const MIN_SESSION = 1000, IDLE_GAP = 15 * MIN, MERGE_GAP = 5 * MIN, STREAK_LOOKBACK = 400;

/* Looked up thousands of times per frame with a long history */
const subjectMaps = new WeakMap();
export function subjectOf(s, id) {
  if (!subjectMaps.has(s.subjects)) subjectMaps.set(s.subjects, new Map(s.subjects.map(x => [x.id, x])));
  return subjectMaps.get(s.subjects).get(id);
}
export const kindOf = (s, id) => subjectOf(s, id)?.kind || 'other';
export const colorOf = (s, id) => subjectOf(s, id)?.color || '#888888';
export const nameOf = (s, id) => subjectOf(s, id)?.name || 'Deleted subject';
export const activeSubjects = s => s.subjects.filter(x => !x.archived);
export const todayKey = (s, now = Date.now()) => keyOf(now, s.settings.dayStart);

export function liveSessions(s, now, demo = true) {
  const past = demo ? s.sessions : s.sessions.filter(x => !x.demo);
  return s.running && now > s.running.start ? [...past, { id: 'live', sid: s.running.sid, start: s.running.start, end: now, live: true }] : past;
}
export function sessionsIn(s, from, to, now = Date.now(), demo = true) {
  return liveSessions(s, now, demo).filter(x => x.end > from && x.start < to)
    .map(x => ({ ...x, s0: Math.max(x.start, from), e0: Math.min(x.end, to) })).sort((a, b) => a.s0 - b.s0);
}
export function dayAgg(s, key, now = Date.now(), demo = true) {
  const ds = s.settings.dayStart;
  const rows = sessionsIn(s, startOf(key, ds), endOf(key, ds), now, demo);
  const by = {};
  let study = 0, brk = 0, other = 0, longest = null, first = null, last = null, count = 0;
  for (const x of rows) {
    const d = x.e0 - x.s0, kind = kindOf(s, x.sid);
    by[x.sid] = (by[x.sid] || 0) + d;
    if (kind === 'break') brk += d;
    else if (kind !== 'study') other += d;
    else {
      study += d; count++;
      if (!longest || d > longest.d) longest = { d, sid: x.sid, t: x.s0 };
      first ??= x.s0;
      last = Math.max(last ?? 0, x.e0);
    }
  }
  return { list: rows, by, study, brk, other, longest, first, last, count };
}
export function bucketByDay(s, fromKey, toKey, now = Date.now(), demo = true) {
  const ds = s.settings.dayStart, out = {};
  for (const x of sessionsIn(s, startOf(fromKey, ds), endOf(toKey, ds), now, demo)) {
    let t = x.s0;
    while (t < x.e0) {
      const key = keyOf(t, ds), end = Math.min(x.e0, Math.max(endOf(key, ds), t + MIN)), d = end - t, kind = kindOf(s, x.sid);
      const o = out[key] ??= { by: {}, study: 0, brk: 0, other: 0, longest: 0, first: null };
      o.by[x.sid] = (o.by[x.sid] || 0) + d;
      o[kind === 'study' ? 'study' : kind === 'break' ? 'brk' : 'other'] += d;
      if (kind === 'study') { o.longest = Math.max(o.longest, d); o.first ??= t; }
      t = end;
    }
  }
  return out;
}
export function streakAt(s, key, now = Date.now(), demo = true) {
  const map = bucketByDay(s, shiftKey(key, -STREAK_LOOKBACK), key, now, demo);
  const ok = k => (map[k]?.study || 0) >= STREAK_MIN;
  let cursor = ok(key) ? key : shiftKey(key, -1), n = 0;
  while (ok(cursor)) { n++; cursor = shiftKey(cursor, -1); }
  return n;
}

/* ── transitions ── */
/* Remembers the time now and then while something runs. If the clock is set back to before the start, this is where
   the session or stopwatch is taken to have got to. */
export function noteTime(s, now) {
  const starts = [s.running?.start, s.sw.state === 'run' ? s.sw.startAt : undefined].filter(t => t !== undefined);
  return !starts.length || starts.some(t => now < t) || Math.abs(now - s.lastSeen) < MIN ? s : { ...s, lastSeen: now };
}
export function stopRunning(s, at) {
  if (!s.running) return s;
  const { sid, start } = s.running;
  const end = at < start ? Math.max(start + MIN_SESSION, s.lastSeen) : at;
  const sessions = end - start >= MIN_SESSION ? [...s.sessions, { id: uid(), sid, start, end }] : s.sessions;
  return { ...s, sessions, running: null };
}
export function startSubject(s, sid, at) {
  if (s.running?.sid === sid) return s;
  return { ...stopRunning(s, at), running: { sid, start: at } };
}
export function toggleSubject(s, sid, at) {
  const base = s.pomo.on ? { ...s, pomo: { ...s.pomo, on: false } } : s;
  return base.running?.sid === sid ? stopRunning(base, at) : startSubject(base, sid, at);
}
export function stopForgotten(s, now) {
  const limit = s.settings.maxSessionH * HOUR;
  return limit && s.running && !s.pomo.on && now - s.running.start > limit ? stopRunning(s, s.running.start + limit) : s;
}
/* Subjects with history are archived so past totals stay correct; unused ones are removed. */
export function removeSubject(s, id, at) {
  const base = s.running?.sid === id ? stopRunning(s, at) : s;
  const used = base.sessions.some(x => x.sid === id);
  const subjects = used ? base.subjects.map(x => x.id === id ? { ...x, archived: true } : x) : base.subjects.filter(x => x.id !== id);
  const pomoHit = base.pomo.sid === id || base.pomo.breakSid === id;
  return { ...base, subjects, pomo: pomoHit ? { ...base.pomo, on: false, sid: base.pomo.sid === id ? '' : base.pomo.sid, breakSid: base.pomo.breakSid === id ? '' : base.pomo.breakSid } : base.pomo };
}

export function flowSteps(s, key, now = Date.now(), demo = true) {
  return dayAgg(s, key, now, demo).list.reduce((steps, x) => {
    const last = steps[steps.length - 1], d = x.e0 - x.s0;
    if (last && last.sid === x.sid && x.s0 - last.e0 < MERGE_GAP) return [...steps.slice(0, -1), { ...last, e0: Math.max(last.e0, x.e0), d: last.d + d, live: last.live || x.live }];
    const gap = last && x.s0 - last.e0 >= IDLE_GAP ? [{ idle: true, s0: last.e0, e0: x.s0, d: x.s0 - last.e0 }] : [];
    return [...steps, ...gap, { sid: x.sid, s0: x.s0, e0: x.e0, d, live: x.live }];
  }, []);
}
export function flowSummary(s, key, now = Date.now()) {
  const steps = flowSteps(s, key, now).filter(x => !x.idle), pairs = {};
  steps.slice(1).forEach((x, i) => { const k = `${steps[i].sid}>${x.sid}`; pairs[k] = (pairs[k] || 0) + 1; });
  const top = Object.entries(pairs).sort((a, b) => b[1] - a[1])[0];
  return { blocks: steps.length, switches: Math.max(0, steps.length - 1), avg: steps.length ? steps.reduce((a, x) => a + x.d, 0) / steps.length : 0, top: top ? { from: top[0].split('>')[0], to: top[0].split('>')[1], n: top[1] } : null };
}
export function studyByHour(s, from, to, now = Date.now()) {
  const hours = new Array(24).fill(0);
  for (const x of sessionsIn(s, from, to, now)) {
    if (kindOf(s, x.sid) !== 'study') continue;
    let t = x.s0;
    while (t < x.e0) {
      const d = new Date(t), left = HOUR - (d.getMinutes() * MIN + d.getSeconds() * 1000 + d.getMilliseconds());
      const end = Math.min(t + left, x.e0);
      hours[d.getHours()] += end - t;
      t = end;
    }
  }
  return hours;
}
