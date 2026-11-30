/* Telegram report text (pure) */
import { MIN, clamp, clockHM, daysBetween, endOf, fmtKey, hm, hmShort, keyDate, keyOf, shiftKey, startOf, timeInDay } from '../lib/time.js';
import { esc } from '../lib/html.js';
import { colorOf, dayAgg, flowSteps, bucketByDay, kindOf, sessionsIn, nameOf, streakAt, subjectOf, todayKey } from '../core/sessions.js';
import { hourLabel, rangeOf, rangeSummary, stepAnchor } from '../core/ranges.js';

const CATCH_UP = 3, LIMIT = 4000, FLOW_MAX = 14, TODO_MAX = 20;
const SPARK = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
const signed = ms => `${ms >= 0 ? '+' : '−'}${hm(Math.abs(ms))}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cut = (text, n) => { const chars = Array.from(text); return chars.length > n ? `${chars.slice(0, n - 1).join('')}…` : text; };

export function colorEmoji(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 30) return (mx + mn) / 510 > .6 ? '⬜' : '⬛';
  const raw = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4, h = (raw * 60 + 360) % 360;
  if (h < 15 || h >= 330) return '🟥';
  if (h < 45) return '🟧';
  if (h < 70) return '🟨';
  if (h < 165) return '🟩';
  return h < 260 ? '🟦' : '🟪';
}
const bar = (p, n = 12) => { const f = Math.round(clamp(p, 0, 1) * n); return '▰'.repeat(f) + '▱'.repeat(n - f); };
/* Telegram rejects messages with unclosed tags, so drop whole lines instead of cutting mid-line. */
export function fitLines(lines, limit = LIMIT) {
  const out = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length + 1 > limit - 2) return [...out, '…'].join('\n');
    out.push(line);
    size += line.length + 1;
  }
  return out.join('\n');
}
function subjectLines(s, by) {
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]);
  return rows.length ? ['', '<b>By subject</b>', ...rows.map(([sid, ms]) => {
    const goal = (subjectOf(s, sid)?.goal || 0) * MIN;
    return `${colorEmoji(colorOf(s, sid))} ${esc(cut(nameOf(s, sid), 42))} — <b>${hm(ms)}</b>${goal ? ` (${Math.round(ms / goal * 100)}% of ${hm(goal)})` : ''}`;
  })] : [];
}
function flowLines(s, key, now) {
  const steps = flowSteps(s, key, now, false).filter(x => !x.idle || x.d >= 30 * MIN);
  if (!steps.length) return [];
  const shown = steps.slice(0, FLOW_MAX).map(x => `${clockHM(x.s0)} ${x.idle ? 'idle' : esc(cut(nameOf(s, x.sid).split(' ').slice(0, 2).join(' '), 24))} ${hmShort(x.d)}`);
  return ['', '<b>Flow</b>', shown.join(' → ') + (steps.length > FLOW_MAX ? ` → … (+${steps.length - FLOW_MAX})` : '')];
}
function todoLines(s, key) {
  const todos = s.todos.filter(t => t.day === key);
  if (!todos.length) return [];
  return ['', `<b>To-Do ${todos.filter(t => t.done).length}/${todos.length}</b>`, ...todos.slice(0, TODO_MAX).map(t => `${t.done ? '✅' : '⬜'} ${esc(cut(t.text, 80))}`), ...(todos.length > TODO_MAX ? [`… +${todos.length - TODO_MAX} more`] : [])];
}
/* When a day's report is due */
export const reportTime = (s, key) => timeInDay(key, s.settings.tg.time, s.settings.dayStart);
/* Study between yesterday's report and the end of that day, which no report has shown yet */
function studyAfterReport(s, key, now) {
  const day = shiftKey(key, -1), sentAt = s.settings.sent[day], end = endOf(day, s.settings.dayStart);
  if (!sentAt || sentAt >= end || sentAt < startOf(day, s.settings.dayStart)) return 0;
  return sessionsIn(s, sentAt, end, now, false).filter(x => kindOf(s, x.sid) === 'study').reduce((n, x) => n + x.e0 - x.s0, 0);
}
const daysLeft = n => n ? `${plural(n, 'day')} left` : 'today';
export function dailyReport(s, key, { now = Date.now(), late = false } = {}) {
  const a = dayAgg(s, key, now, false), goal = s.settings.goalMin * MIN, pct = goal ? a.study / goal : 0;
  const diff = a.study - dayAgg(s, shiftKey(key, -1), now, false).study;
  const timers = s.timerLog.filter(t => keyOf(t.t, s.settings.dayStart) === key), next = s.ddays.filter(d => d.date >= key).sort((x, y) => x.date < y.date ? -1 : 1)[0], after = studyAfterReport(s, key, now);
  return fitLines([
    `<b>📊 Daily report</b> — ${esc(fmtKey(key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}`,
    ...(late ? [`<i>Sent late: the app was closed at ${esc(s.settings.tg.time)}.</i>`] : []), '',
    ...(goal ? [`⏱ <b>Study ${hm(a.study)}</b> of ${hm(goal)} goal · <b>${Math.round(pct * 100)}%</b>`, `<code>${bar(pct)}</code>`] : [`⏱ <b>Study ${hm(a.study)}</b>`]),
    `📈 ${signed(diff)} vs yesterday   🔥 streak ${streakAt(s, key, now, false)}d`, `☕ Breaks ${hm(a.brk)}   🎈 Other ${hm(a.other)}`,
    ...(after >= MIN ? [`🌙 After yesterday’s report: ${hm(after)}`] : []),
    ...subjectLines(s, a.by), ...flowLines(s, key, now),
    ...(a.longest && a.longest.d >= MIN ? ['', `🥇 Longest focus ${hm(a.longest.d)} · ${esc(cut(nameOf(s, a.longest.sid), 30))} at ${clockHM(a.longest.t)}`] : []),
    ...(a.first !== null ? [`🕐 ${clockHM(a.first)}–${clockHM(a.last)} · ${plural(a.count, 'study session')}`] : []),
    ...(a.list.some(x => x.live) ? [`⏳ Still running: ${esc(nameOf(s, s.running.sid))}`] : []),
    ...(timers.length ? [`⏲ ${plural(timers.length, 'timer')} finished (${hm(timers.reduce((x, y) => x + y.dur, 0))})`] : []),
    ...todoLines(s, key),
    ...(next ? ['', `🎯 ${esc(next.name)}: ${daysLeft(daysBetween(key, next.date))}`] : []),
    ...(a.list.length ? [] : ['', '😴 No time tracked on this day.']), '', '<i>Clock of Master</i>'
  ]);
}
export function weeklyReport(s, key, now = Date.now()) {
  const range = rangeOf('week', key), prev = rangeOf('week', stepAnchor('week', key, -1)), map = bucketByDay(s, prev.from, range.to, now, false);
  const sm = rangeSummary(s, range, map, now), before = rangeSummary(s, prev, map, now), days = Array.from({ length: 7 }, (_, i) => shiftKey(range.from, i));
  const vals = days.map(d => map[d]?.study || 0), mx = Math.max(...vals, 1), all = Object.values(sm.by).reduce((a, b) => a + b, 0) || 1;
  return fitLines([
    `<b>📅 Week summary</b> — ${esc(range.label)}`, '', `⏱ <b>${hm(sm.study)}</b> studied · ${hm(sm.study / sm.elapsed)} a day`, `📈 ${signed(sm.study - before.study)} vs last week`,
    `<code>${vals.map(v => SPARK[Math.min(7, Math.floor(v / mx * 7.99))]).join(' ')}</code>`, `<code>${days.map(d => keyDate(d).toLocaleDateString('en-US', { weekday: 'short' })[0]).join(' ')}</code>`,
    `🎯 Goal reached on ${sm.hits}/7 days · active ${sm.active}/7 · 🔥 streak ${streakAt(s, key, now, false)}d`,
    ...(sm.best ? [`🥇 Best day ${esc(fmtKey(sm.best.key, { weekday: 'long' }))} — ${hm(sm.best.ms)}`] : []), ...(sm.longest ? [`🧠 Longest focus ${hm(sm.longest)}`] : []),
    ...(sm.avgStart !== null ? [`🌅 Average first start ${hourLabel(sm.avgStart)}`] : []),
    ...(Object.keys(sm.by).length ? ['', '<b>By subject</b>', ...Object.entries(sm.by).sort((a, b) => b[1] - a[1]).map(([sid, ms]) => `${colorEmoji(colorOf(s, sid))} ${esc(cut(nameOf(s, sid), 42))} — <b>${hm(ms)}</b> (${Math.round(ms / all * 100)}%${kindOf(s, sid) === 'study' ? '' : ', not study'})`)] : []),
    '', '<i>Clock of Master · weekly</i>'
  ]);
}
/* Last week's summary, if the app was closed when it was due */
function lateWeek(s, today, since, now) {
  const { tg, sentW } = s.settings, week = rangeOf('week', stepAnchor('week', today, -1));
  if (!tg.catchup || !tg.weekly || sentW[week.from] || week.to < since || daysBetween(week.to, today) > CATCH_UP) return null;
  return Object.keys(bucketByDay(s, week.from, week.to, now, false)).length ? { kind: 'week', key: week.to } : null;
}
/* Which report, if any, should go out automatically right now */
export function dueReport(s, now) {
  const { tg, sent, sentW } = s.settings, today = todayKey(s, now), since = tg.since || today;
  if (!tg.auto) return null;
  if (tg.catchup) {
    for (let back = CATCH_UP; back >= 1; back--) {
      const key = shiftKey(today, -back);
      if (key < since || sent[key]) continue;
      if (dayAgg(s, key, now, false).list.length || s.todos.some(t => t.day === key)) return { kind: 'day', key, late: true };
    }
  }
  const missed = lateWeek(s, today, since, now);
  if (missed) return missed;
  if (now >= reportTime(s, today) && !sent[today]) return { kind: 'day', key: today, late: false };
  const week = rangeOf('week', today);
  return tg.weekly && sent[today] && week.to === today && !sentW[week.from] ? { kind: 'week', key: today } : null;
}
export const dayFraction = (s, key, t) => (t - startOf(key, s.settings.dayStart)) / 864e5;
