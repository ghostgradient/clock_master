/* App state: defaults plus a strict normaliser. Everything read from storage or a backup file passes
   through normalize(), so the rest of the app can trust ids, colors, dates and numbers. */
export const STORAGE_KEY = 'clockOfMaster.v1';
export const COLORS = ['#2f3aa8', '#8bc34a', '#e57373', '#e6ee9c', '#42a5f5', '#35f08a', '#ffd166', '#ff9540', '#b07cff', '#ff5fa2', '#2ec4b6', '#9aa9a0'];
export const THEMES = [
  { id: 'pixel', name: 'Pixel', scheme: 'dark', chrome: '#0c0d0f', flat: true },
  { id: 'midnight', name: 'Midnight', scheme: 'dark', chrome: '#05060c' },
  { id: 'graphite', name: 'Graphite', scheme: 'dark', chrome: '#0c0e11' },
  { id: 'oled', name: 'OLED Noir', scheme: 'dark', chrome: '#000000', flat: true },
  { id: 'daylight', name: 'Daylight', scheme: 'light', chrome: '#e9edf5' },
  { id: 'porcelain', name: 'Porcelain', scheme: 'light', chrome: '#f3ede5' }
];
export const TAB_IDS = ['today', 'timer', 'clock', 'plan', 'stats'];
/* Saves from before this look version switch to the new default theme once */
const LOOK = 3;
const LEGACY_TAB = { stopwatch: ['timer', 'timerMode', 'stopwatch'], planner: ['plan', 'planMode', 'planner'], todo: ['plan', 'planMode', 'todo'] };

export const uid = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
};
function homeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } }

export function defaults() {
  return {
    v: 1,
    subjects: [
      { id: 'deep', name: 'Deep work', color: '#42a5f5', kind: 'study', goal: 120, archived: false },
      { id: 'practice', name: 'Practice', color: '#8bc34a', kind: 'study', goal: 60, archived: false },
      { id: 'reading', name: 'Reading', color: '#e57373', kind: 'study', goal: 60, archived: false },
      { id: 'brk', name: 'Break', color: '#e6ee9c', kind: 'break', goal: 0, archived: false },
      { id: 'fun', name: 'Free time', color: '#b07cff', kind: 'other', goal: 0, archived: false }
    ],
    sessions: [], running: null, todos: [], ddays: [], timers: [], recents: [], timerLog: [],
    sw: { state: 'idle', startAt: 0, acc: 0, laps: [] },
    cities: [...new Set([homeZone(), 'Europe/London', 'America/New_York', 'Asia/Tokyo'])],
    alarms: [],
    pomo: { work: 25, short: 5, long: 15, every: 4, sid: 'deep', breakSid: 'brk', on: false, phase: 'work', idx: 0, endAt: 0 },
    settings: {
      theme: 'pixel', look: LOOK, ga: .42, dayStart: 5, goalMin: 240, timePicker: 'wheel', swMode: 'digital',
      tab: 'today', timerMode: 'timer', planMode: 'todo', swipe: true, maxSessionH: 6,
      haptics: true, tapSounds: null, wheelClicks: true,
      sounds: { on: true, volume: .8, timer: 'chime', alarm: 'radar', pomo: 'marimba', vibrate: true, repeat: true },
      customSounds: [],
      tg: { token: '', chat: '', chatName: '', bot: '', time: '23:30', auto: true, catchup: true, photo: true, weekly: true, since: '' },
      sent: {}, sentW: {}, installed: 0, lastBackup: 0, hintSwipe: 0
    }
  };
}

/* ── field readers: value if valid, fallback otherwise ── */
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = v => isObj(v) ? v : {};
const list = (v, read) => Array.isArray(v) ? v.map(read).filter(Boolean) : null;
const str = (v, max, fallback = '') => typeof v === 'string' ? v.slice(0, max) : fallback;
const num = (v, lo, hi, fallback) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
const bool = (v, fallback) => typeof v === 'boolean' ? v : fallback;
const pick = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;
const match = (v, re, fallback) => typeof v === 'string' && re.test(v) ? v : fallback;
const ID = /^[\w-]{1,40}$/, SOUND = /^(custom:)?[\w-]{1,40}$/, DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/, HEX = /^#[0-9a-f]{6}$/i, TOKEN = /^\d{5,}:[\w-]{20,}$/, CHAT = /^(-?\d{1,20}|@\w{3,40})$/;
const TIME_MAX = 8.64e15, DUR_MAX = 7 * 864e5;
export const isToken = v => TOKEN.test(v);
export const isChat = v => CHAT.test(v);

const readSubject = v => {
  const id = match(obj(v).id, ID, null);
  return id && { id, name: str(v.name, 80).trim() || 'Untitled', color: match(v.color, HEX, '#9aa9a0'), kind: pick(v.kind, ['study', 'break', 'other'], 'other'), goal: num(v.goal, 0, 1440, 0), archived: bool(v.archived, false) };
};
const readSession = v => {
  const o = obj(v), id = match(o.id, ID, null), sid = match(o.sid, ID, null);
  if (!id || !sid || !Number.isFinite(o.start) || !Number.isFinite(o.end) || o.end <= o.start || o.start < 0 || o.end > TIME_MAX) return null;
  return { id, sid, start: o.start, end: o.end, ...(o.demo ? { demo: true } : {}) };
};
const readTodo = v => {
  const o = obj(v), id = match(o.id, ID, null), day = match(o.day, DATE, null);
  return id && day && { id, day, text: str(o.text, 300), sid: match(o.sid, ID, ''), done: bool(o.done, false), doneAt: num(o.doneAt, 0, TIME_MAX, 0) };
};
const readDday = v => {
  const o = obj(v), id = match(o.id, ID, null), date = match(o.date, DATE, null);
  return id && date && { id, date, name: str(o.name, 80) || 'Countdown' };
};
const readTimer = v => {
  const o = obj(v), id = match(o.id, ID, null);
  return id && { id, label: str(o.label, 60), dur: num(o.dur, 1000, DUR_MAX, 6e4), sid: match(o.sid, ID, ''), sound: match(o.sound, SOUND, ''), state: pick(o.state, ['run', 'pause', 'done'], 'done'), endAt: num(o.endAt, 0, TIME_MAX, 0), remain: num(o.remain, 0, DUR_MAX, 0) };
};
const readAlarm = v => {
  const o = obj(v), id = match(o.id, ID, null), time = match(o.time, CLOCK, null);
  return id && time && { id, time, label: str(o.label, 60), days: [...new Set((Array.isArray(o.days) ? o.days : []).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))], on: bool(o.on, false), snooze: num(o.snooze, 0, TIME_MAX, 0), sound: match(o.sound, SOUND, ''), since: num(o.since, 0, TIME_MAX, 0) };
};
const readZone = v => {
  if (typeof v !== 'string' || !/^[\w+\-/]{1,60}$/.test(v)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: v }); return v; } catch { return null; }
};
const readCustomSound = v => {
  const o = obj(v), id = match(o.id, /^custom:[\w-]{1,40}$/, null);
  return id && { id, name: str(o.name, 40, 'Sound') || 'Sound' };
};
/* Keep only recent send-marks so the map never grows without bound */
const SENT_KEEP = 120;
const readSent = v => Object.fromEntries(Object.entries(obj(v)).filter(([k, t]) => DATE.test(k) && Number.isFinite(t)).sort(([a], [b]) => a < b ? 1 : -1).slice(0, SENT_KEEP));

function readSw(v) {
  const o = obj(v);
  const state = pick(o.state, ['idle', 'run', 'pause'], 'idle');
  return { state, startAt: num(o.startAt, 0, TIME_MAX, 0), acc: num(o.acc, 0, TIME_MAX, 0), laps: (Array.isArray(o.laps) ? o.laps : []).filter(Number.isFinite).slice(0, 999) };
}
function readPomo(v, d) {
  const o = obj(v);
  return { work: num(o.work, 1, 240, d.work), short: num(o.short, 1, 120, d.short), long: num(o.long, 1, 120, d.long), every: num(o.every, 1, 12, d.every), sid: match(o.sid, ID, d.sid), breakSid: o.breakSid === '' ? '' : match(o.breakSid, ID, d.breakSid), on: bool(o.on, false), phase: pick(o.phase, ['work', 'short', 'long'], 'work'), idx: num(o.idx, 0, 999, 0), endAt: num(o.endAt, 0, TIME_MAX, 0) };
}
function readTg(v, d) {
  const o = obj(v);
  return { token: str(o.token, 120), chat: str(String(o.chat ?? ''), 60), chatName: str(o.chatName, 80), bot: match(o.bot, /^\w{1,40}$/, ''), time: match(o.time, CLOCK, d.time), auto: bool(o.auto, d.auto), catchup: bool(o.catchup, d.catchup), photo: bool(o.photo, d.photo), weekly: bool(o.weekly, d.weekly), since: match(o.since, DATE, '') };
}
function readSettings(v, d) {
  const o = obj(v), sounds = obj(o.sounds), legacyTab = LEGACY_TAB[o.tab];
  const base = {
    theme: o.look === LOOK ? pick(o.theme, THEMES.map(t => t.id), d.theme) : d.theme, look: LOOK, ga: num(o.ga, .12, .85, d.ga),
    dayStart: Math.round(num(o.dayStart, 0, 12, d.dayStart)), goalMin: num(o.goalMin, 0, 1440, d.goalMin),
    timePicker: pick(o.timePicker, ['slider', 'wheel'], d.timePicker), swMode: pick(o.swMode, ['digital', 'analog'], d.swMode),
    tab: pick(o.tab, TAB_IDS, d.tab), timerMode: pick(o.timerMode, ['timer', 'cycle', 'stopwatch'], d.timerMode), planMode: pick(o.planMode, ['todo', 'planner'], d.planMode),
    swipe: bool(o.swipe, d.swipe), maxSessionH: num(o.maxSessionH, 0, 24, d.maxSessionH),
    haptics: bool(o.haptics, d.haptics), tapSounds: bool(o.tapSounds, d.tapSounds), wheelClicks: bool(o.wheelClicks, d.wheelClicks),
    sounds: { on: bool(sounds.on, bool(o.sound, d.sounds.on)), volume: num(sounds.volume, 0, 1, d.sounds.volume), timer: match(sounds.timer, SOUND, d.sounds.timer), alarm: match(sounds.alarm, SOUND, d.sounds.alarm), pomo: match(sounds.pomo, SOUND, d.sounds.pomo), vibrate: bool(sounds.vibrate, true), repeat: bool(sounds.repeat, true) },
    customSounds: list(o.customSounds, readCustomSound) || [], tg: readTg(o.tg, d.tg),
    sent: readSent(o.sent), sentW: readSent(o.sentW), installed: num(o.installed, 0, TIME_MAX, 0), lastBackup: num(o.lastBackup, 0, TIME_MAX, 0), hintSwipe: num(o.hintSwipe, 0, 1, 0)
  };
  return legacyTab ? { ...base, tab: legacyTab[0], [legacyTab[1]]: legacyTab[2] } : base;
}
export function normalize(input) {
  const d = defaults(), o = obj(input), r = obj(o.running);
  const runningId = match(r.sid, ID, null);
  return {
    v: 1,
    subjects: list(o.subjects, readSubject) || d.subjects,
    sessions: list(o.sessions, readSession) || [],
    running: runningId && Number.isFinite(r.start) ? { sid: runningId, start: num(r.start, 0, TIME_MAX, 0) } : null,
    todos: list(o.todos, readTodo) || [], ddays: list(o.ddays, readDday) || [], timers: list(o.timers, readTimer) || [],
    recents: (list(o.recents, x => Number.isFinite(obj(x).dur) && x.dur >= 1000 ? { dur: Math.min(x.dur, DUR_MAX), label: str(x.label, 60) } : null) || []).slice(0, 8),
    timerLog: (list(o.timerLog, x => Number.isFinite(obj(x).t) && Number.isFinite(x.dur) ? { t: x.t, dur: x.dur, label: str(x.label, 60) } : null) || []).slice(-500),
    sw: readSw(o.sw), cities: (xs => xs && xs.length ? [...new Set(xs)] : d.cities)(list(o.cities, readZone)),
    alarms: list(o.alarms, readAlarm) || [], pomo: readPomo(o.pomo, d.pomo), settings: readSettings(o.settings, d.settings)
  };
}

/* Backups never contain Telegram credentials; restoring keeps the ones on this device. */
export function toBackup(state) {
  const { tg } = state.settings;
  return { ...state, settings: { ...state.settings, tg: { ...tg, token: '', chat: '', chatName: '', bot: '' } } };
}
export function fromBackup(text, current) {
  const data = JSON.parse(text);
  if (!isObj(data) || !Array.isArray(data.sessions)) throw new Error('Not a Clock of Master backup');
  const next = normalize(data), { token, chat, chatName, bot, since } = current.settings.tg;
  return { ...next, settings: { ...next.settings, sent: { ...next.settings.sent, ...current.settings.sent }, sentW: { ...next.settings.sentW, ...current.settings.sentW }, customSounds: current.settings.customSounds, tg: { ...next.settings.tg, token, chat, chatName, bot, since } } };
}
