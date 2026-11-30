/* Backup files. Nothing that is still running goes in or comes out: opened days later it would invent study time
   or ring at once. Backups never contain Telegram credentials; restoring keeps the ones on this device. */
import { isObj, normalize } from './state.js';
import { stopRunning } from './sessions.js';
import { lapTotal, swAction, timerAction } from './timers.js';

const pauseTimers = (s, now) => s.timers.filter(t => t.state === 'run').reduce((x, t) => timerAction(x, t.id, 'pause', now), s);
export function toBackup(state, now) {
  const s = swAction(pauseTimers(stopRunning(state, now), now), 'stop', now), { tg } = s.settings;
  return { ...s, pomo: { ...s.pomo, on: false }, settings: { ...s.settings, tg: { ...tg, token: '', chat: '', chatName: '', bot: '' } } };
}
/* Older files can hold live parts whose end is unknown, so only what was certain is kept */
function settle(s, now) {
  const { sw } = s;
  return {
    ...s, running: null, lastSeen: 0, pomo: { ...s.pomo, on: false }, sw: sw.state === 'run' ? { ...sw, state: 'pause', acc: Math.max(sw.acc, lapTotal(sw)) } : sw,
    timers: s.timers.map(t => t.state === 'run' ? { ...t, state: 'pause', remain: t.remain || t.dur } : t), alarms: s.alarms.map(a => ({ ...a, since: now, snooze: 0, rang: 0 }))
  };
}
const ROWS = ['subjects', 'sessions', 'todos', 'ddays', 'timers', 'alarms'];
/* How many rows normalize() could use and how many it had to drop */
export function countRows(data, next) {
  const given = ROWS.filter(f => Array.isArray(data[f])), count = s => given.reduce((n, f) => n + s[f].length, 0);
  return { kept: count(next), skipped: count(data) - count(next) };
}
export function fromBackup(text, current, now) {
  const data = JSON.parse(text);
  if (!isObj(data) || !Array.isArray(data.sessions)) throw new Error('Not a Clock of Master backup');
  const clean = normalize(data), next = settle(clean, now), { token, chat, chatName, bot, since } = current.settings.tg;
  return { ...countRows(data, clean), state: { ...next, settings: { ...next.settings, sent: { ...next.settings.sent, ...current.settings.sent }, sentW: { ...next.settings.sentW, ...current.settings.sentW }, customSounds: current.settings.customSounds, tg: { ...next.settings.tg, token, chat, chatName, bot, since } } } };
}
