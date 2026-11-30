import { HOUR, MIN, clamp, fmtKey, keyDate, pad, plural, shiftKey, startOf } from '../lib/time.js';
import { STREAK_MIN, todayKey } from './sessions.js';

const SHORT = { month: 'short', day: 'numeric' };
export function rangeOf(mode, key) {
  if (mode === 'day') return { from: key, to: key, days: 1, label: fmtKey(key, { weekday: 'long', ...SHORT }) };
  if (mode === 'week') {
    const from = shiftKey(key, -((keyDate(key).getDay() + 6) % 7)), to = shiftKey(from, 6);
    return { from, to, days: 7, label: `${fmtKey(from, SHORT)} – ${fmtKey(to, SHORT)}` };
  }
  const d = keyDate(key), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), from = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  return { from, to: shiftKey(from, days - 1), days, label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) };
}
export function stepAnchor(mode, key, dir) {
  if (mode !== 'month') return shiftKey(key, mode === 'week' ? 7 * dir : dir);
  const d = keyDate(key), x = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-01`;
}
export function rangeSummary(s, range, map, now = Date.now()) {
  const today = todayKey(s, now), ds = s.settings.dayStart, goal = s.settings.goalMin * MIN, by = {};
  let study = 0, brk = 0, active = 0, hits = 0, longest = 0, best = null, elapsed = 0;
  const starts = [];
  for (let i = 0; i < range.days; i++) {
    const key = shiftKey(range.from, i), o = map[key];
    if (key <= today) elapsed++;
    if (!o) continue;
    for (const [sid, ms] of Object.entries(o.by)) by[sid] = (by[sid] || 0) + ms;
    study += o.study; brk += o.brk; longest = Math.max(longest, o.longest);
    if (o.study >= STREAK_MIN) active++;
    if (goal && o.study >= goal) hits++;
    if (o.study && (!best || o.study > best.ms)) best = { key, ms: o.study };
    if (o.first !== null) starts.push((o.first - startOf(key, ds)) / HOUR + ds);
  }
  return { by, study, brk, active, hits, longest, best, elapsed: Math.max(1, elapsed), avgStart: starts.length ? starts.reduce((a, b) => a + b, 0) / starts.length : null };
}
export function hourLabel(hours) {
  if (hours === null) return '—';
  const m = Math.round(hours * 60);
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}
export const HABIT_AXES = ['Volume', 'Consistency', 'Deep focus', 'Early start', 'Break balance', 'Goal days'];
export function habitScores(s, sm, hm) {
  const goal = s.settings.goalMin * MIN || HOUR, ratio = sm.study ? sm.brk / sm.study : 0;
  const volume = clamp(sm.study / (goal * sm.elapsed), 0, 1);
  return {
    values: [volume, clamp(sm.active / sm.elapsed, 0, 1), clamp(sm.longest / (90 * MIN), 0, 1), sm.avgStart === null ? 0 : clamp((14 - sm.avgStart) / 6, 0, 1), sm.study ? clamp(1 - Math.abs(ratio - .2) * 2.5, 0, 1) : 0, clamp(sm.hits / sm.elapsed, 0, 1)],
    raw: [`${Math.round(volume * 100)}%`, `${sm.active}/${sm.elapsed} days`, hm(sm.longest), hourLabel(sm.avgStart), sm.study ? `${Math.round(ratio * 100)}% of study` : '—', plural(sm.hits, 'day')]
  };
}
