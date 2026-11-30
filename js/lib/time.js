export const SEC = 1e3, MIN = 6e4, HOUR = 36e5, DAY = 864e5;
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const pad = n => String(n).padStart(2, '0');
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* Day keys: 'YYYY-MM-DD'. A study day begins at dayStart o'clock, so 01:43 belongs to the day before. */
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseKey(key) { const [y, m, d] = key.split('-').map(Number); return [y, m - 1, d]; }
export function keyOf(t, dayStart) {
  const d = new Date(t);
  const before = d.getHours() < dayStart ? 1 : 0;
  return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - before, 12));
}
export function startOf(key, dayStart) { const [y, m, d] = parseKey(key); return new Date(y, m, d, dayStart).getTime(); }
export function shiftKey(key, days) { const [y, m, d] = parseKey(key); return isoDate(new Date(y, m, d + days, 12)); }
export const endOf = (key, dayStart) => startOf(shiftKey(key, 1), dayStart);
export function keyDate(key) { const [y, m, d] = parseKey(key); return new Date(y, m, d, 12); }
export const daysBetween = (a, b) => Math.round((keyDate(b) - keyDate(a)) / DAY);
export const fmtKey = (key, opt = { weekday: 'short', month: 'short', day: 'numeric' }) => keyDate(key).toLocaleDateString('en-US', opt);
/* Wall-clock 'HH:MM' inside a study day → timestamp */
export function timeInDay(key, hhmm, dayStart) {
  const [h, m] = hhmm.split(':').map(Number), [y, mo, d] = parseKey(key);
  return new Date(y, mo, d + (h < dayStart ? 1 : 0), h, m).getTime();
}
export function hms(ms) { const s = Math.floor(Math.max(0, ms) / SEC); return `${Math.floor(s / 3600)}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; }
export function hm(ms) { const m = Math.round(Math.max(0, ms) / MIN); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`; }
export function hmShort(ms) {
  const m = Math.round(Math.max(0, ms) / MIN);
  if (m < 60) return `${m}m`;
  const h = m / 60;
  return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10}h`;
}
export function clockHM(t) { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
/* Countdown display: rounds up so a fresh timer shows its full length */
export function mmss(ms) {
  const s = Math.ceil(Math.max(0, ms) / SEC), h = Math.floor(s / 3600);
  return `${h ? `${h}:${pad(Math.floor(s % 3600 / 60))}` : Math.floor(s / 60)}:${pad(s % 60)}`;
}
export function durLabel(ms) {
  const s = Math.round(ms / SEC), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return [h && `${h}h`, m && `${m}m`, x && `${x}s`].filter(Boolean).join(' ') || '0s';
}
export function swFmt(ms) {
  const cs = Math.floor(Math.max(0, ms) / 10), h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60;
  return `${h ? `${h}:` : ''}${pad(m)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}

/* World-clock parts */
const zoneFormats = new Map();
export function tzParts(tz, t) {
  if (!zoneFormats.has(tz)) {
    try {
      zoneFormats.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
    } catch { zoneFormats.set(tz, null); }
  }
  const format = zoneFormats.get(tz);
  if (!format) return null;
  const p = Object.fromEntries(format.formatToParts(t).map(x => [x.type, Number(x.value)]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
}
export const cityName = tz => tz.split('/').pop().replace(/_/g, ' ');
export function tzOffsetLabel(tz, t) {
  const p = tzParts(tz, t);
  if (!p) return '';
  const l = new Date(t);
  const diff = Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - Date.UTC(l.getFullYear(), l.getMonth(), l.getDate(), l.getHours(), l.getMinutes())) / MIN);
  const dayDiff = Math.round((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(l.getFullYear(), l.getMonth(), l.getDate())) / DAY);
  const day = dayDiff === 0 ? 'Today' : dayDiff > 0 ? 'Tomorrow' : 'Yesterday';
  if (!diff) return `${day}, same time`;
  const h = Math.abs(diff) / 60;
  return `${day}, ${diff > 0 ? '+' : '−'}${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, '')} hr${h === 1 ? '' : 's'}`;
}
