/* Countdown timers, focus cycle, stopwatch and alarms as pure state transitions. */
import { HOUR, MIN, SEC, clamp } from '../lib/time.js';
import { startSubject, stopRunning, subjectOf } from './sessions.js';
import { uid } from './state.js';

/* ── countdown timers ── */
export const PRESETS = [1, 3, 5, 10, 15, 25, 30, 45, 60, 90].map(m => m * MIN);
export const MAX_PICK = 180 * MIN;
const RULER_KNEE = 15 * MIN;
/* Slider: first half is 0–15 min in 15 s steps, second half 15–180 min in 1 min steps */
export function fracToMs(frac) {
  const f = clamp(frac, 0, 1);
  return f <= .5 ? Math.round(f / .5 * 60) * 15 * SEC : Math.round(15 + (f - .5) / .5 * 165) * MIN;
}
export function msToFrac(ms) { return ms <= RULER_KNEE ? ms / RULER_KNEE * .5 : .5 + clamp((ms - RULER_KNEE) / (165 * MIN), 0, 1) * .5; }
export const remaining = (t, now) => t.state === 'run' ? Math.max(0, t.endAt - now) : t.state === 'pause' ? t.remain : 0;

export function startTimer(s, { dur, label = '', sid: wanted = '', sound = '' }, now) {
  const sid = usable(s, wanted) ? wanted : '';
  const timer = { id: uid(), label, dur, sid, sound, state: 'run', endAt: now + dur, remain: dur };
  const recents = [{ dur, label }, ...s.recents.filter(r => r.dur !== dur || r.label !== label)].slice(0, 8);
  const base = sid ? track(s, sid, now) : s;
  return { ...base, timers: [...base.timers, timer], recents };
}
const TIMER_MOVES = {
  pause: (t, now) => t.state === 'run' ? { ...t, state: 'pause', remain: Math.max(0, t.endAt - now) } : t,
  resume: (t, now) => t.state === 'pause' ? { ...t, state: 'run', endAt: now + t.remain } : t,
  repeat: (t, now) => ({ ...t, state: 'run', endAt: now + t.dur, remain: t.dur }),
  plus: t => t.state === 'done' ? t : { ...t, dur: t.dur + MIN, endAt: t.endAt + MIN, remain: t.remain + MIN }
};
const usable = (s, sid) => !!subjectOf(s, sid) && !subjectOf(s, sid).archived;
/* Starting time on a subject always ends the focus cycle, or the cycle would hand the time to its own subject */
function track(s, sid, now) {
  if (!usable(s, sid)) return s;
  return startSubject(s.pomo.on ? { ...s, pomo: { ...s.pomo, on: false } } : s, sid, now);
}
const othersTrack = (s, sid, ids) => s.timers.some(t => t.state === 'run' && t.sid === sid && !ids.has(t.id));
/* True while this running timer is what keeps its subject going */
export const isTracking = (s, t) => t.state === 'run' && !!t.sid && !s.pomo.on && s.running?.sid === t.sid && !othersTrack(s, t.sid, new Set([t.id]));
/* Puts a cancelled timer back (`put`), and its tracking if nothing else has started since */
export function uncancel(s, put, t, tracked, now) {
  const next = put(s);
  return tracked && !next.running && !next.pomo.on && t.endAt > now ? track(next, t.sid, now) : next;
}
export function timerAction(s, id, action, now) {
  const timer = s.timers.find(t => t.id === id), move = TIMER_MOVES[action];
  if (!timer || (!move && action !== 'cancel')) return s;
  const base = ['pause', 'cancel'].includes(action) && isTracking(s, timer) ? stopRunning(s, now) : s;
  if (!move) return { ...base, timers: base.timers.filter(t => t.id !== id) };
  const next = { ...base, timers: base.timers.map(t => t.id === id ? move(t, now) : t) };
  return timer.sid && ((action === 'resume' && timer.state === 'pause') || action === 'repeat') ? track(next, timer.sid, now) : next;
}
/* Finishes every due timer at its real end time, even if the app was suspended past it. */
export function finishTimers(s, now) {
  const done = s.timers.filter(t => t.state === 'run' && now >= t.endAt);
  if (!done.length) return { state: s, done, late: [] };
  const ids = new Set(done.map(t => t.id));
  const ends = s.running && !s.pomo.on && !othersTrack(s, s.running.sid, ids) ? done.filter(t => t.sid === s.running.sid && t.endAt > s.running.start).map(t => t.endAt) : [];
  const base = ends.length ? stopRunning(s, Math.max(...ends)) : s;
  return {
    done, late: done.filter(t => now - t.endAt > ALARM_GRACE),
    state: { ...base, timers: base.timers.map(t => ids.has(t.id) ? { ...t, state: 'done', remain: 0 } : t), timerLog: [...base.timerLog, ...done.map(t => ({ t: t.endAt, dur: t.dur, label: t.label }))].slice(-500) }
  };
}

/* ── focus cycle ── */
export const CYCLE_GRACE = 30 * MIN;
export const phaseMs = (p, phase = p.phase) => (phase === 'work' ? p.work : phase === 'long' ? p.long : p.short) * MIN;
export const cycleRound = p => p.idx + (p.phase === 'work' ? 1 : 0);
export function startCycle(s, now) {
  if (s.pomo.on || !usable(s, s.pomo.sid)) return s;
  return { ...startSubject(s, s.pomo.sid, now), pomo: { ...s.pomo, on: true, phase: 'work', idx: 0, endAt: now + phaseMs(s.pomo, 'work') } };
}
export const stopCycle = (s, at) => ({ ...stopRunning(s, at), pomo: { ...s.pomo, on: false } });
function nextPhase(s, at) {
  const p = s.pomo, idx = p.phase === 'work' ? p.idx + 1 : p.idx;
  const phase = p.phase === 'work' ? (idx % p.every === 0 ? 'long' : 'short') : 'work';
  const sid = phase === 'work' ? p.sid : p.breakSid;
  const base = subjectOf(s, sid) ? startSubject(s, sid, at) : stopRunning(s, at);
  return { ...base, pomo: { ...p, idx, phase, endAt: at + phaseMs(p, phase) } };
}
export const skipPhase = (s, now) => s.pomo.on ? nextPhase(s, now) : s;
/* Moves phases along on schedule. If the device slept long past the end, the cycle stops where it
   was due instead of inventing study time. */
export function advanceCycle(s, now) {
  if (!s.pomo.on || now < s.pomo.endAt) return { state: s, event: null };
  if (now - s.pomo.endAt > CYCLE_GRACE) return { state: stopCycle(s, s.pomo.endAt), event: 'expired' };
  let next = s;
  while (now >= next.pomo.endAt) next = nextPhase(next, next.pomo.endAt);
  return { state: next, event: next.pomo.phase === 'work' ? 'work' : 'break' };
}

/* ── stopwatch ── */
const MAX_LAPS = 999;
export const lapTotal = w => w.laps.reduce((a, b) => a + b, 0);
export const swElapsed = (w, now) => Math.max(lapTotal(w), w.acc + (w.state === 'run' ? Math.max(0, now - w.startAt) : 0));
const SW_MOVES = {
  start: (w, now) => w.state === 'run' ? w : { ...w, state: 'run', startAt: now },
  stop: (w, now) => w.state === 'run' ? { ...w, state: 'pause', acc: swElapsed(w, now) } : w,
  lap: (w, now) => w.state === 'run' && w.laps.length < MAX_LAPS ? { ...w, laps: [...w.laps, swElapsed(w, now) - lapTotal(w)] } : w,
  reset: () => ({ state: 'idle', startAt: 0, acc: 0, laps: [] })
};
export function swAction(s, action, now) {
  const at = s.sw.state === 'run' && now < s.sw.startAt ? Math.max(now, s.lastSeen) : now;
  return SW_MOVES[action] ? { ...s, sw: SW_MOVES[action](s.sw, at) } : s;
}

/* ── alarms ── */
export const ALARM_GRACE = 10 * MIN, SNOOZE = 9 * MIN;
/* Latest scheduled ring at or before `now` */
export function lastOccurrence(a, now) {
  const [h, m] = a.time.split(':').map(Number);
  for (let back = 0; back <= 7; back++) {
    const d = new Date(now), at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, h, m);
    if (at.getTime() <= now && (!a.days.length || a.days.includes(at.getDay()))) return at.getTime();
  }
  return 0;
}
/* Marks from a clock that was ahead would keep an alarm silent until that time really comes */
function unstick(s, now) {
  const ahead = a => a.since > now + MIN || a.snooze > now + SNOOZE + MIN;
  return s.alarms.some(ahead) ? { ...s, alarms: s.alarms.map(a => ahead(a) ? { ...a, since: Math.min(a.since, now), snooze: Math.min(a.snooze, now + SNOOZE) } : a) } : s;
}
/* `since` is the moment up to which an alarm has already been handled. */
export function dueAlarms(saved, now) {
  const s = unstick(saved, now);
  const due = s.alarms.filter(a => {
    if (!a.on) return false;
    if (a.snooze) return now >= a.snooze;
    return lastOccurrence(a, now) > a.since;
  });
  if (!due.length) return { state: s, ring: [], missed: [] };
  const ids = new Set(due.map(a => a.id));
  const when = a => a.snooze || lastOccurrence(a, now), ring = due.filter(a => now - when(a) <= ALARM_GRACE), rings = new Set(ring.map(a => a.id));
  const missed = due.filter(a => !rings.has(a.id)).map(a => ({ at: when(a), label: a.label || 'Alarm' }));
  return { ring, missed, state: { ...s, alarms: s.alarms.map(a => ids.has(a.id) ? { ...a, since: now, snooze: 0, on: a.days.length > 0, rang: rings.has(a.id) ? now : 0 } : a) } };
}
/* `rang` marks an alarm that rings and has not been answered, so a reload cannot silence it */
export const forgetRing = (s, id) => ({ ...s, alarms: s.alarms.map(a => a.id === id && a.rang ? { ...a, rang: 0 } : a) });
export function openRings(s, now) {
  const open = s.alarms.filter(a => a.rang), old = open.filter(a => now - a.rang > ALARM_GRACE), ids = new Set(old.map(a => a.id));
  return {
    alarms: open.filter(a => !ids.has(a.id)), timers: s.timers.filter(t => t.state === 'done' && now - t.endAt <= ALARM_GRACE),
    missed: old.map(a => ({ at: a.rang, label: a.label || 'Alarm' })), state: old.length ? { ...s, alarms: s.alarms.map(a => ids.has(a.id) ? { ...a, rang: 0 } : a) } : s
  };
}
export const snoozeAlarm = (s, id, now) => ({ ...s, alarms: s.alarms.map(a => a.id === id ? { ...a, on: true, snooze: now + SNOOZE, rang: 0 } : a) });
export const setAlarmOn = (s, id, on, now) => ({ ...s, alarms: s.alarms.map(a => a.id === id ? { ...a, on, snooze: 0, since: now, rang: 0 } : a) });
/* First load after upgrading from v1: alarms have no `since`, so start counting from now. */
export const armAlarms = (s, now) => s.alarms.some(a => !a.since) ? { ...s, alarms: s.alarms.map(a => a.since ? a : { ...a, since: now }) } : s;
export const nextAlarmIn = (a, now) => {
  const [h, m] = a.time.split(':').map(Number);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const d = new Date(now), at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + ahead, h, m);
    if (at.getTime() > now && (!a.days.length || a.days.includes(at.getDay()))) return at.getTime() - now;
  }
  return 7 * 24 * HOUR;
};
