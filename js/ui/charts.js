import { html } from '../lib/html.js';
import { arcPath, polar, wedgePath } from '../lib/geometry.js';
import { DAY, HOUR, MIN, clamp, clockHM, fmtKey, hm, hmShort, hms, keyDate, pad, plural, shiftKey, startOf, endOf } from '../lib/time.js';
import { colorOf, dayAgg, flowSteps, nameOf, studyByHour, todayKey } from '../core/sessions.js';
import { empty } from './components.js';

const f1 = n => n.toFixed(1);
const cut = (t, n) => t.length > n ? `${t.slice(0, n - 1)}…` : t;

/* ── 24-hour dial ── */
export function dayDial(s, key, now) {
  const a = dayAgg(s, key, now), start = startOf(key, s.settings.dayStart), goal = s.settings.goalMin * MIN, pct = goal ? clamp(a.study / goal, 0, 1) : 0;
  const ang = t => (t - start) / (endOf(key, s.settings.dayStart) - start) * 360, C = 2 * Math.PI * 112;
  const ticks = Array.from({ length: 24 }, (_, h) => {
    const major = h % 6 === 0, [x0, y0] = polar(200, 200, 182, h * 15), [x1, y1] = polar(200, 200, major ? 192 : 187, h * 15), [tx, ty] = polar(200, 200, 132, h * 15);
    return html`<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="currentColor" stroke-opacity="${major ? .6 : .25}" stroke-width="${major ? 2 : 1.2}"/>${h % 3 ? '' : html`<text x="${f1(tx)}" y="${f1(ty + 4)}" text-anchor="middle" class="dial-h">${pad((h + s.settings.dayStart) % 24)}</text>`}`;
  });
  return html`<svg class="dial ${s.running ? 'running' : ''}" viewBox="0 0 400 400" role="img" aria-label="${hm(a.study)} studied">
    <circle cx="200" cy="200" r="160" fill="none" stroke="var(--track)" stroke-width="26"/><g>${ticks}</g>
    <g>${a.list.map(x => html`<path data-key="${x.id}" d="${arcPath(200, 200, 160, ang(x.s0), Math.max(ang(x.e0), ang(x.s0) + .6))}" stroke="${colorOf(s, x.sid)}" stroke-width="26" fill="none" data-tip="${nameOf(s, x.sid)} · ${clockHM(x.s0)}–${clockHM(x.e0)} · ${hm(x.e0 - x.s0)}"/>`)}</g>
    <circle cx="200" cy="200" r="112" fill="none" stroke="var(--track)" stroke-width="5"/>
    ${pct ? html`<circle class="goal-ring" cx="200" cy="200" r="112" fill="none" stroke="var(--gold)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${f1(C)}" stroke-dashoffset="${f1(C * (1 - pct))}" transform="rotate(-90 200 200)"/>` : ''}
    <g class="led" aria-hidden="true"><circle cx="200" cy="200" r="160"/><circle cx="200" cy="200" r="112"/></g>
    <g style="transform-origin:200px 200px;transform:rotate(${ang(now).toFixed(2)}deg)"><line x1="200" y1="52" x2="200" y2="20" stroke="var(--danger)" stroke-width="3" stroke-linecap="round"/><circle cx="200" cy="18" r="5" fill="var(--danger)"/></g>
    <text x="200" y="172" text-anchor="middle" class="dial-cap">Studied today</text><text x="200" y="219" text-anchor="middle" class="dial-total">${hms(a.study)}</text>
    <text x="200" y="250" text-anchor="middle" class="dial-cap">${goal ? `${Math.round(a.study / goal * 100)}% of ${hm(goal)}` : 'no goal set'}</text></svg>`;
}
/* ── day strip ── */
function segments(s, rows, start, span) {
  return rows.map(x => html`<i data-key="${x.id}" style="left:${((x.s0 - start) / span * 100).toFixed(3)}%;width:max(2px,${((x.e0 - x.s0) / span * 100).toFixed(3)}%);background:${colorOf(s, x.sid)}" data-tip="${nameOf(s, x.sid)} · ${clockHM(x.s0)}–${clockHM(x.e0)} · ${hm(x.e0 - x.s0)}"></i>`);
}
const stripTicks = s => html`<div class="strip-ticks">${[0, 6, 12, 18, 24].map(o => html`<span>${pad((o + s.settings.dayStart) % 24)}</span>`)}</div>`;
export function timelineStrip(s, key, now) {
  const start = startOf(key, s.settings.dayStart), span = endOf(key, s.settings.dayStart) - start;
  return html`<div class="strip">${segments(s, dayAgg(s, key, now).list, start, span)}<span class="now" style="left:${((now - start) / span * 100).toFixed(2)}%"></span></div>${stripTicks(s)}`;
}
export function dayGantt(s, key, now) {
  const rows = dayAgg(s, key, now).list, start = startOf(key, s.settings.dayStart), span = endOf(key, s.settings.dayStart) - start, ids = [...new Set(rows.map(x => x.sid))];
  if (!ids.length) return empty('', `No sessions on ${fmtKey(key)}.`);
  return html`${ids.map(id => html`<div class="gantt-row"><span class="cut">${nameOf(s, id)}</span><div class="strip thin">${segments(s, rows.filter(x => x.sid === id), start, span)}</div></div>`)}<div class="gantt-row"><span></span>${stripTicks(s)}</div>`;
}
/* Long names take two lines instead of being cut to one */
function nameLines(name, max = 13) {
  if (name.length <= max) return [name];
  const words = name.split(' '), fits = words.map((_, i) => words.slice(0, i + 1).join(' ').length <= max).lastIndexOf(true);
  const first = fits < 0 ? name.slice(0, max) : words.slice(0, fits + 1).join(' '), rest = name.slice(first.length).trim();
  return rest ? [first, cut(rest, max)] : [first];
}
/* ── spider chart: series [{name, color, fill, dash, values 0..1, raw}] ── */
export function radarChart(axes, series) {
  const R = 118, n = axes.length, at = (i, v) => { const a = i / n * 2 * Math.PI - Math.PI / 2; return [Math.cos(a) * R * v, Math.sin(a) * R * v]; };
  const tip = i => `${axes[i]} · ${series.map(p => `${p.name}: ${(p.raw || p.say)[i]}`).join(' · ')}`, points = vs => vs.map((v, i) => at(i, clamp(v, 0, 1)).map(f1).join(',')).join(' ');
  return html`<svg viewBox="-230 -174 460 364" role="img" aria-label="Spider chart: ${axes.map((a, i) => `${a} ${series[0].raw[i]}`).join(', ')}">
    ${[1, .75, .5, .25].map(l => html`<polygon class="axis" fill="${l === 1 ? 'var(--track)' : 'none'}" points="${points(axes.map(() => l))}"/>`)}${axes.map((_, i) => { const [x, y] = at(i, 1); return html`<line class="axis" x2="${f1(x)}" y2="${f1(y)}"/>`; })}
    ${[...series].reverse().map(p => html`<g><polygon points="${points(p.values)}" fill="${p.fill || 'none'}" stroke="${p.color}" stroke-width="${p.dash ? 1.6 : 2.4}" stroke-dasharray="${p.dash || 'none'}" stroke-linejoin="round"/>${p.raw ? p.values.map((v, i) => { const [x, y] = at(i, clamp(v, 0, 1)); return html`<circle cx="${f1(x)}" cy="${f1(y)}" r="${p.dash ? 3 : 4.5}" fill="${p.color}" data-tip="${tip(i)}"/>`; }) : ''}</g>`)}
    ${axes.map((a, i) => { const [x, y] = at(i, 1.16), anchor = Math.abs(x) < 8 ? 'middle' : x > 0 ? 'start' : 'end', dy = y > 8 ? 12 : y < -8 ? -12 : -2; const lines = nameLines(a), top = y + dy - (y < 8 ? 14 * (lines.length - 1) : 0); return html`<circle cx="${f1(at(i, 1.3)[0])}" cy="${f1(at(i, 1.3)[1])}" r="36" fill="transparent" data-tip="${tip(i)}"/>${lines.map((t, j) => html`<text class="lbl" x="${f1(x)}" y="${f1(top + 14 * j)}" text-anchor="${anchor}">${t}</text>`)}<text class="val" x="${f1(x)}" y="${f1(top + 14 * lines.length)}" text-anchor="${anchor}">${series[0].raw[i]}</text>`; })}</svg>`;
}
export const legend = items => html`<div class="legend">${items.map(i => html`<span><i class="ln" style="border-color:${i.color};${i.dash ? 'border-top-style:dashed' : ''}"></i>${i.name}</span>`)}</div>`;

/* ── study per day: HTML buttons, so each bar is a real, tappable control ── */
export function barChart(s, days, goal, now) {
  const max = Math.max(goal * 1.15, ...days.map(d => d.total), HOUR), today = todayKey(s, now), dense = days.length > 10, gridStep = max > 10 * HOUR ? 4 : max > 5 * HOUR ? 2 : 1;
  const pct = v => (v / max * 100).toFixed(2), lines = [];
  for (let h = 0; h * HOUR <= max; h += gridStep) lines.push(h);
  return html`<div class="bars ${dense ? 'dense' : ''}"><div class="bars-grid" aria-hidden="true">${lines.map(h => html`<span style="bottom:${pct(h * HOUR)}%">${h}h</span>`)}${goal ? html`<em style="bottom:${pct(goal)}%">goal</em>` : ''}</div>
    <div class="bars-cols">${days.map((d, i) => html`<button type="button" class="bar ${d.key === today ? 'today' : ''}" data-act="stat-day" data-key="${d.key}" data-day="${d.key}" aria-label="${fmtKey(d.key)}: ${hm(d.total)}">
      <span class="bar-stack">${!dense && d.total ? html`<small class="num" style="bottom:${pct(d.total)}%">${hmShort(d.total)}</small>` : ''}<span class="bar-fill" style="height:${pct(d.total)}%">${d.parts.map(p => html`<i style="flex-grow:${Math.max(1, Math.round(p.ms / 1000))};background:${colorOf(s, p.sid)}"></i>`)}</span></span>
      <span class="bar-label">${!dense || i % 5 === 0 || d.key === today ? d.label : ''}</span></button>`)}</div></div>`;
}
/* ── flowchart of the day ── */
/* Arrowhead in the middle of the gap between two steps: rows run left to right, then right to left */
function arrow(a, b, nodeW, H, gapX, gapY) {
  const down = a.r !== b.r, left = b.x < a.x;
  const x = down ? a.x + nodeW / 2 : left ? a.x - gapX / 2 : a.x + nodeW + gapX / 2, y = down ? a.y + H + gapY / 2 : a.y + H / 2;
  return html`<path class="arrow" d="M-5 -6L6 0L-5 6Z" transform="translate(${f1(x)} ${f1(y)}) rotate(${down ? 90 : left ? 180 : 0})" fill="var(--accent)" stroke="var(--bg)" stroke-width="2" paint-order="stroke"/>`;
}
export function flowChart(s, key, width, now) {
  const steps = flowSteps(s, key, now);
  if (!steps.length) return empty(`No flow yet for ${fmtKey(key)}`, 'Start a subject and your day becomes a flowchart here.');
  const W = Math.max(260, width), gapX = 28, gapY = 34, H = 62, cols = Math.max(1, Math.floor((W + gapX) / (150 + gapX))), nodeW = Math.min(230, (W - (cols - 1) * gapX) / cols), off = (W - cols * nodeW - (cols - 1) * gapX) / 2;
  const pos = steps.map((_, i) => { const r = Math.floor(i / cols), c = r % 2 ? cols - 1 - i % cols : i % cols; return { x: off + c * (nodeW + gapX), y: 4 + r * (H + gapY), r }; });
  const height = Math.ceil(steps.length / cols) * (H + gapY) - gapY + 8, d = pos.map((p, i) => `${i ? 'L' : 'M'}${f1(p.x + nodeW / 2)} ${f1(p.y + H / 2)}`).join('');
  return html`<svg viewBox="0 0 ${W} ${height}" style="max-width:${W}px" role="img" aria-label="Flow of the day, ${plural(steps.length, 'step')}"><path d="${d}" fill="none" stroke="var(--line-strong)" stroke-width="3"/><path class="ants" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 12" stroke-linecap="round"/>
    ${pos.slice(1).map((p, i) => arrow(pos[i], p, nodeW, H, gapX, gapY))}${steps.map((x, i) => { const p = pos[i], col = x.idle ? 'var(--mute)' : colorOf(s, x.sid), name = x.idle ? 'Idle gap' : nameOf(s, x.sid); return html`<g data-tip="${name} · ${clockHM(x.s0)}–${clockHM(x.e0)} · ${hm(x.d)}"><rect x="${f1(p.x)}" y="${p.y}" width="${f1(nodeW)}" height="${H}" rx="16" fill="var(--bg)"/><rect x="${f1(p.x)}" y="${p.y}" width="${f1(nodeW)}" height="${H}" rx="16" fill="${col}" fill-opacity="${x.idle ? .06 : .18}" stroke="${col}" stroke-width="${x.live ? 2.5 : 1.3}" stroke-dasharray="${x.idle ? '4 4' : 'none'}"/><text x="${f1(p.x + 14)}" y="${p.y + 26}" class="lbl">${cut(name, Math.floor((nodeW - 24) / 7.4))}</text><text x="${f1(p.x + 14)}" y="${p.y + 45}" class="val">${clockHM(x.s0)} · ${hm(x.d)}${x.live ? ' · live' : ''}</text></g>`; })}</svg>`;
}
/* ── focus clock ── */
export function hourRadial(s, from, to, now) {
  const hours = studyByHour(s, from, to, now), max = Math.max(...hours), peak = hours.indexOf(max);
  return html`<svg class="radial" viewBox="0 0 340 340" role="img" aria-label="${max ? `Peak study hour ${pad(peak)}:00` : 'No study yet'}">${hours.map((v, h) => html`<path d="${wedgePath(170, 170, 52, 56 + (max ? v / max : 0) * 90, h * 15 + 1, (h + 1) * 15 - 1)}" fill="${v ? 'var(--accent)' : 'var(--track)'}" fill-opacity="${v ? (.3 + .7 * v / max).toFixed(2) : 1}" data-tip="${pad(h)}:00–${pad((h + 1) % 24)}:00 · ${hm(v)}"/>`)}${[0, 6, 12, 18].map(h => { const [x, y] = polar(170, 170, 160, h * 15); return html`<text x="${f1(x)}" y="${f1(y + 4)}" text-anchor="middle" class="val">${pad(h)}</text>`; })}
    <text x="170" y="163" text-anchor="middle" class="val">${max ? 'peak hour' : 'no study yet'}</text><text x="170" y="189" text-anchor="middle" class="radial-peak">${max ? `${pad(peak)}:00` : '—'}</text></svg>`;
}
/* ── consistency heatmap ── */
export const HEAT_WEEKS = 20;
export function heatmap(s, endKey, map, now) {
  const goal = s.settings.goalMin * MIN || 6 * HOUR, last = shiftKey(endKey, 6 - (keyDate(endKey).getDay() + 6) % 7), first = shiftKey(last, 1 - HEAT_WEEKS * 7), today = todayKey(s, now);
  return html`<div class="heat" role="img" aria-label="Study consistency over ${HEAT_WEEKS} weeks">${Array.from({ length: HEAT_WEEKS * 7 }, (_, i) => {
    const key = shiftKey(first, i), v = map[key]?.study || 0, level = v <= 0 ? 0 : v < goal * .25 ? 25 : v < goal * .5 ? 50 : v < goal ? 75 : 100;
    return html`<i class="${key === today ? 'today' : ''}${key > today ? ' future' : ''}" style="${level ? `background:color-mix(in srgb,var(--accent) ${level}%,var(--track))` : ''}" data-tip="${fmtKey(key)} · ${hm(v)}"></i>`;
  })}</div>`;
}
/* ── stopwatch face ── */
export function stopwatchFace() {
  const ticks = Array.from({ length: 120 }, (_, i) => { const major = i % 10 === 0, deg = i * 3, [x0, y0] = polar(200, 200, 186, deg), [x1, y1] = polar(200, 200, major ? 166 : i % 2 ? 180 : 175, deg), [tx, ty] = polar(200, 200, 146, deg); return html`<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="currentColor" stroke-opacity="${major ? .9 : .35}" stroke-width="${major ? 2.4 : 1.2}"/>${major ? html`<text x="${f1(tx)}" y="${f1(ty + 7)}" text-anchor="middle" font-size="20" fill="currentColor">${i ? i / 2 : 60}</text>` : ''}`; });
  return html`<svg class="sw-analog" viewBox="0 0 400 400" aria-hidden="true"><circle cx="200" cy="200" r="196" fill="var(--track)"/>${ticks}<circle cx="200" cy="132" r="38" fill="none" stroke="currentColor" stroke-opacity=".2"/><text x="200" y="155" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity=".8">30 min</text>
    <g data-hand="min" style="transform-origin:200px 132px"><line x1="200" y1="132" x2="200" y2="100" stroke="var(--timer)" stroke-width="2.5" stroke-linecap="round"/></g><text x="200" y="268" text-anchor="middle" class="sw-small" data-sw>00:00.00</text>
    <g data-hand="lap" style="transform-origin:200px 200px"><line x1="200" y1="224" x2="200" y2="20" stroke="var(--info)" stroke-width="2"/></g><g data-hand="sec" style="transform-origin:200px 200px"><line x1="200" y1="228" x2="200" y2="14" stroke="var(--timer)" stroke-width="2.5" stroke-linecap="round"/><circle cx="200" cy="200" r="7" fill="var(--timer)"/></g></svg>`;
}
export function analogFace(p) {
  const night = p.h < 6 || p.h >= 19, hand = (deg, y, w, color = 'currentColor') => html`<line x1="50" y1="54" x2="50" y2="${y}" stroke="${color}" stroke-width="${w}" stroke-linecap="round" transform="rotate(${f1(deg)} 50 50)"/>`;
  return html`<svg class="face ${night ? 'night' : ''}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="var(${night ? '--face-night' : '--face'})"/>${Array.from({ length: 12 }, (_, i) => { const [a, b] = polar(50, 50, 45, i * 30), [c, d] = polar(50, 50, i % 3 ? 42 : 38, i * 30); return html`<line x1="${f1(a)}" y1="${f1(b)}" x2="${f1(c)}" y2="${f1(d)}" stroke="currentColor" stroke-width="${i % 3 ? 1 : 2}"/>`; })}${hand((p.h % 12 + p.mi / 60) * 30, 27, 3.5)}${hand((p.mi + p.s / 60) * 6, 13, 2.4)}${hand(p.s * 6, 9, 1.2, 'var(--timer)')}<circle cx="50" cy="50" r="2.6" fill="var(--timer)"/></svg>`;
}
