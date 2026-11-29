/* Three-way merge for two open windows. `base` is the last state both knew, `local` is this window, `remote` is what
   the other window saved. Rows are matched by id; a plain value changed on both sides keeps the local one. */
import { isObj, uid } from './state.js';

const MIN_SESSION = 1000, LOG_MAX = 500, RECENT_MAX = 8;
const rowKey = x => typeof x === 'string' ? x : x.id ?? `${x.t ?? ''}|${x.dur}|${x.label}`;
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => same(a[k], b[k]));
}
/* ── values and plain objects ── */
function value(base, local, remote) {
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  return isObj(local) && isObj(remote) ? fields(isObj(base) ? base : {}, local, remote) : local;
}
function fields(base, local, remote) {
  const keys = [...new Set([...Object.keys(local), ...Object.keys(remote)])];
  return Object.fromEntries(keys.map(k => [k, value(base[k], local[k], remote[k])]).filter(([, v]) => v !== undefined));
}
/* ── lists ── */
const byKey = list => new Map(list.map(x => [rowKey(x), x]));
/* A row missing on one side was deleted there. `keepEdited`: an edit made elsewhere brings it back */
function row(b, l, r, keepEdited) {
  if (l !== undefined && r !== undefined) return value(b, l, r);
  const left = l ?? r;
  return b === undefined || (keepEdited && !same(left, b)) ? left : undefined;
}
function reordered(base, list) {
  const known = new Set(base.map(rowKey)), kept = list.map(rowKey).filter(k => known.has(k)), here = new Set(kept);
  return !same(kept, base.map(rowKey).filter(k => here.has(k)));
}
/* Order of the window that reordered (else the other window's), with the rows it lacks after their old neighbour */
function order(base, local, remote) {
  const [main, other] = reordered(base, local) ? [local, remote] : [remote, local], mainKeys = main.map(rowKey), has = new Set(mainKeys), after = new Map();
  let anchor = null;
  for (const key of other.map(rowKey)) {
    if (has.has(key)) anchor = key;
    else if (after.has(anchor)) after.get(anchor).push(key);
    else after.set(anchor, [key]);
  }
  return [...(after.get(null) || []), ...mainKeys.flatMap(key => [key, ...(after.get(key) || [])])];
}
function list(base, local, remote, keepEdited = false) {
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  const b = byKey(base), l = byKey(local), r = byKey(remote);
  return order(base, local, remote).map(k => row(b.get(k), l.get(k), r.get(k), keepEdited)).filter(x => x !== undefined);
}
/* ── what is being tracked ── */
const LIVE = ['on', 'phase', 'idx', 'endAt'];
const liveOf = s => ({ running: s.running, ...Object.fromEntries(LIVE.map(k => [k, s.pomo[k]])) });
const later = (a, b) => a.running.start - b.running.start || (a.running.sid < b.running.sid ? -1 : 1);
/* Picks one window's running subject and cycle state as a unit, the same one in both windows */
function pickLive(b, l, r) {
  if (same(l, b)) return r;
  if (same(r, b)) return l;
  const movedL = !same(l.running, b.running), movedR = !same(r.running, b.running);
  if (movedL !== movedR) return movedL ? l : r;
  if (l.running && r.running) return later(l, r) >= 0 ? l : r;
  if (l.on !== r.on) return l.on === b.on ? r : l;
  return l.running || !r.running ? l : r;
}
/* Both windows close the same running session under different ids; keep the shorter one */
function closedOnce(base, sessions) {
  const run = base.running, known = run && new Set(base.sessions.map(x => x.id));
  const twins = run ? sessions.filter(x => x.sid === run.sid && x.start === run.start && !known.has(x.id)).sort((a, b) => a.end - b.end || (a.id < b.id ? -1 : 1)).slice(1) : [];
  return twins.length ? sessions.filter(x => !twins.includes(x)) : sessions;
}
function tracking(base, local, remote) {
  const b = liveOf(base), l = liveOf(local), r = liveOf(remote), live = pickLive(b, l, r), lost = (live === l ? r : l).running;
  const sessions = closedOnce(base, list(base.sessions, local.sessions, remote.sessions, true));
  const dropped = lost && live.running && !same(lost, live.running) && !same(lost, b.running) && live.running.start - lost.start >= MIN_SESSION;
  return { live, sessions: dropped ? [...sessions, { id: uid(), sid: lost.sid, start: lost.start, end: live.running.start }] : sessions };
}
/* Subjects still needed by time that the other window recorded */
function subjects(base, local, remote, used) {
  const merged = list(base.subjects, local.subjects, remote.subjects, true), here = new Set(merged.map(x => x.id)), all = byKey([...base.subjects, ...remote.subjects, ...local.subjects]);
  const known = new Set(base.sessions.map(x => x.id)), needed = used.filter(x => x.sid && !known.has(x.id) && !here.has(x.sid)).map(x => x.sid);
  return [...merged, ...[...new Set(needed)].map(id => all.get(id)).filter(Boolean)];
}
export function merge(base, local, remote) {
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  const { live, sessions } = tracking(base, local, remote), { running, ...cycle } = live, pick = (f, ...rest) => list(base[f], local[f], remote[f], ...rest);
  const { customSounds, ...settings } = value(base.settings, local.settings, remote.settings);
  return {
    ...fields(base, local, remote), lastSeen: Math.max(local.lastSeen, remote.lastSeen), sessions, running, subjects: subjects(base, local, remote, running ? [...sessions, running] : sessions),
    todos: pick('todos', true), ddays: pick('ddays', true), timers: pick('timers'), alarms: pick('alarms'), cities: pick('cities'),
    recents: pick('recents').slice(0, RECENT_MAX), timerLog: pick('timerLog').slice(-LOG_MAX),
    sw: same(local.sw, base.sw) ? remote.sw : local.sw, pomo: { ...value(base.pomo, local.pomo, remote.pomo), ...cycle },
    settings: { ...settings, customSounds: list(base.settings.customSounds, local.settings.customSounds, remote.settings.customSounds, true) }
  };
}
