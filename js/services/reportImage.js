/* Draws the shareable day summary (1080×1080 PNG) */
import { DAY, HOUR, MIN, clamp, fmtKey, hm, hms, pad, startOf } from '../lib/time.js';
import { colorOf, dayAgg, nameOf, streakAt } from '../core/sessions.js';

const SIZE = 1080, TAU = Math.PI * 2, UI = '-apple-system, system-ui, sans-serif', MONO = 'ui-monospace, Menlo, monospace';
const INK = '#e9f1ec', DIM = '#9aa9a0', TRACK = 'rgba(255,255,255,.08)';
function text(x, value, px, py, { font, color = INK, align = 'left' }) { x.font = font; x.fillStyle = color; x.textAlign = align; x.fillText(value, px, py); }
function ring(x, cx, cy, r, width, color, from = 0, to = TAU) { x.lineWidth = width; x.strokeStyle = color; x.beginPath(); x.arc(cx, cy, r, from - Math.PI / 2, to - Math.PI / 2); x.stroke(); }

function drawDial(x, s, a, start, pct) {
  const cx = 850, cy = 390;
  ring(x, cx, cy, 165, 34, TRACK);
  for (const p of a.list) { const from = (p.s0 - start) / DAY * TAU; ring(x, cx, cy, 165, 34, colorOf(s, p.sid), from, Math.max((p.e0 - start) / DAY * TAU, from + .01)); }
  ring(x, cx, cy, 118, 8, TRACK);
  ring(x, cx, cy, 118, 8, '#ffd166', 0, TAU * clamp(pct, 0, 1));
  text(x, `goal ${Math.round(pct * 100)}%`, cx, cy + 10, { font: `600 26px ${UI}`, color: DIM, align: 'center' });
}
function drawTimeline(x, s, a, start) {
  const left = 70, top = 640, width = SIZE - 140;
  x.fillStyle = TRACK;
  x.fillRect(left, top, width, 44);
  for (const p of a.list) { x.fillStyle = colorOf(s, p.sid); x.fillRect(left + (p.s0 - start) / DAY * width, top, Math.max(3, (p.e0 - p.s0) / DAY * width), 44); }
  [0, 6, 12, 18, 24].forEach(o => text(x, `${pad((o + s.settings.dayStart) % 24)}:00`, left + o / 24 * width, top + 76, { font: `500 20px ${MONO}`, color: '#8b978f', align: o === 0 ? 'left' : o === 24 ? 'right' : 'center' }));
}
function drawSubjects(x, s, a) {
  const rows = Object.entries(a.by).sort((p, q) => q[1] - p[1]).slice(0, 5), max = Math.max(1, ...rows.map(r => r[1]));
  if (!rows.length) text(x, 'No time tracked on this day.', 70, 830, { font: `500 28px ${UI}`, color: DIM });
  rows.forEach(([sid, ms], i) => {
    const y = 790 + i * 54, name = nameOf(s, sid);
    text(x, name.length > 26 ? `${name.slice(0, 25)}…` : name, 70, y + 22, { font: `600 24px ${UI}` });
    x.fillStyle = TRACK;
    x.fillRect(460, y + 2, 400, 26);
    x.fillStyle = colorOf(s, sid);
    x.fillRect(460, y + 2, 400 * ms / max, 26);
    text(x, hm(ms), SIZE - 70, y + 24, { font: `500 24px ${MONO}`, align: 'right' });
  });
}
export function reportImage(s, key) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const x = canvas.getContext('2d');
  if (!x) return Promise.resolve(null);
  const now = Date.now(), a = dayAgg(s, key, now, false), start = startOf(key, s.settings.dayStart), goal = s.settings.goalMin * MIN, streak = streakAt(s, key, now, false);
  x.fillStyle = '#05060a';
  x.fillRect(0, 0, SIZE, SIZE);
  const glow = x.createRadialGradient(880, 160, 20, 880, 160, 620);
  glow.addColorStop(0, 'rgba(53,240,138,.2)');
  glow.addColorStop(1, 'rgba(53,240,138,0)');
  x.fillStyle = glow;
  x.fillRect(0, 0, SIZE, SIZE);
  text(x, 'CLOCK OF MASTER · DAILY REPORT', 70, 100, { font: `600 28px ${UI}`, color: DIM });
  text(x, fmtKey(key, { weekday: 'long', day: 'numeric', month: 'long' }), 70, 170, { font: `700 52px ${UI}` });
  drawDial(x, s, a, start, goal ? a.study / goal : 0);
  text(x, hms(a.study), 64, 330, { font: `300 ${a.study >= 10 * HOUR ? 92 : 104}px ${MONO}`, color: '#35f08a' });
  text(x, 'studied', 72, 380, { font: `500 28px ${UI}`, color: DIM });
  text(x, `breaks ${hm(a.brk)}   ·   other ${hm(a.other)}`, 72, 430, { font: `500 28px ${UI}`, color: DIM });
  text(x, `streak ${streak} day${streak === 1 ? '' : 's'}`, 72, 480, { font: `500 28px ${UI}`, color: DIM });
  drawTimeline(x, s, a, start);
  drawSubjects(x, s, a);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}
