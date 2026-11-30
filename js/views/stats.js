import { html } from '../lib/html.js';
import { MIN, endOf, fmtKey, hm, keyDate, plural, shiftKey, startOf } from '../lib/time.js';
import { activeSubjects, bucketByDay, colorOf, flowSummary, kindOf, nameOf, streakAt, subjectOf, todayKey } from '../core/sessions.js';
import { HABIT_AXES, habitScores, rangeOf, rangeSummary, stepAnchor } from '../core/ranges.js';
import { withDemo, withoutDemo } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { onAct } from '../ui/actions.js';
import { HEAT_WEEKS, barChart, dayGantt, flowChart, heatmap, hourRadial, legend, radarChart } from '../ui/charts.js';
import { btn, dateNav, empty, head, seg, sub } from '../ui/components.js';
import { renderView } from '../ui/shell.js';
import { toast } from '../ui/toast.js';

let mode = 'week', anchor = null;
const PANEL_PAD = 36, WRAP_MAX = 1180;
const kpi = (k, v, note) => html`<div class="panel kpi"><span class="k">${k}</span><span class="v num">${v}</span><span class="s">${note}</span></div>`;
const mix = c => `color-mix(in srgb,${c} 22%,transparent)`;

function subjectRadar(s, sm, prev) {
  const subjects = activeSubjects(s).filter(x => x.kind !== 'break');
  if (subjects.length < 3) return empty('', 'Add at least 3 subjects to draw this chart.');
  const goals = subjects.map(x => x.goal * MIN * sm.elapsed), now = subjects.map(x => sm.by[x.id] || 0), was = subjects.map(x => prev.by[x.id] || 0), max = Math.max(1, ...goals, ...now, ...was);
  const series = [{ name: `This ${mode}`, color: 'var(--accent)', fill: mix('var(--accent)'), values: now.map(v => v / max), raw: now.map(hm) }, { name: `Previous ${mode}`, color: 'var(--dim)', dash: '5 4', values: was.map(v => v / max), raw: was.map(hm) }, ...(goals.some(Boolean) ? [{ name: 'Goal so far', color: 'var(--gold)', dash: '2 4', values: goals.map(v => v / max), say: goals.map(hm) }] : [])];
  return html`${radarChart(subjects.map(x => x.name), series)}${legend(series)}`;
}
function habitRadar(s, sm, prev) {
  const a = habitScores(s, sm, hm), b = habitScores(s, prev, hm), series = [{ name: `This ${mode}`, color: 'var(--info)', fill: mix('var(--info)'), ...a }, { name: `Previous ${mode}`, color: 'var(--dim)', dash: '5 4', ...b }];
  return html`${radarChart(HABIT_AXES, series)}${legend(series)}<p class="note">Full marks: goal time met, 30 minutes every day, a 90 minute block, a start by 08:00, breaks near 20% of study, goal met daily.</p>`;
}
function breakdown(s, by) {
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]), max = rows[0]?.[1] || 1;
  return rows.length ? rows.map(([sid, ms]) => html`<div class="brk" data-key="${sid}"><i class="dot" style="background:${colorOf(s, sid)}"></i><span class="cut">${nameOf(s, sid)}</span><span class="prog"><i style="width:${(ms / max * 100).toFixed(1)}%;background:${colorOf(s, sid)}"></i></span><span class="num">${hm(ms)}</span></div>`) : empty('', 'Nothing tracked in this range.');
}
function barDays(s, range, map) {
  return Array.from({ length: range.days }, (_, i) => {
    const key = shiftKey(range.from, i), o = map[key] || { by: {}, study: 0 };
    const parts = Object.entries(o.by).filter(([sid]) => kindOf(s, sid) === 'study' && subjectOf(s, sid)).map(([sid, ms]) => ({ sid, ms }));
    return { key, total: o.study, parts, label: mode === 'week' ? keyDate(key).toLocaleDateString('en-US', { weekday: 'short' }) : String(keyDate(key).getDate()) };
  });
}
function kpis(s, sm, prev, flow, now) {
  const goal = s.settings.goalMin * MIN, delta = sm.study - prev.study, day = mode === 'day', streak = streakAt(s, todayKey(s, now), now);
  return html`<div class="grid four">${kpi('Studied', hm(sm.study), `${delta >= 0 ? '▲' : '▼'} ${hm(Math.abs(delta))} vs previous`)}${kpi(day ? 'Goal' : 'Daily average', day ? (goal ? `${Math.round(sm.study / goal * 100)}%` : '—') : hm(sm.study / sm.elapsed), goal ? `goal ${hm(goal)} a day` : 'no goal set')}${kpi('Longest focus', hm(sm.longest), day ? `${plural(flow.blocks, 'block')} · ${plural(flow.switches, 'switch', 'switches')}` : sm.best ? `best ${fmtKey(sm.best.key, { weekday: 'short', day: 'numeric' })} · ${hm(sm.best.ms)}` : 'no best day yet')}${kpi('Streak', plural(streak, 'day'), '30m+ of study')}</div>`;
}
export const statsView = {
  render(s, now, width) {
    const today = todayKey(s, now), key = anchor || today, range = rangeOf(mode, key), prevRange = rangeOf(mode, stepAnchor(mode, key, -1)), heatEnd = range.to > today ? today : range.to;
    const from = [prevRange.from, shiftKey(heatEnd, -HEAT_WEEKS * 7)].sort()[0], map = bucketByDay(s, from, range.to, now), sm = rangeSummary(s, range, map, now), prev = rangeSummary(s, prevRange, map, now);
    const flowKey = mode === 'day' ? key : heatEnd, flow = flowSummary(s, flowKey, now), ds = s.settings.dayStart, inner = Math.min(WRAP_MAX, width - 32) - PANEL_PAD;
    return html`${s.sessions.length || s.running ? '' : html`<div class="banner"><span>No history yet. Load a demo to preview the charts.</span>${btn('demo-load', 'Load demo', { cls: 'sm pri' })}</div>`}
    <div class="toolbar">${seg('stat-mode', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], mode, { label: 'Range' })}${dateNav('stat-nav', range.label, today >= range.from && today <= range.to)}</div>
    ${kpis(s, sm, prev, flow, now)}
    <section class="panel chart" data-key="bars-${mode}">${mode === 'day' ? html`${head('Sessions')}${dayGantt(s, key, now)}` : html`${head('Study per day', sub('tap a bar to open it'))}${barChart(s, barDays(s, range, map), s.settings.goalMin * MIN, now)}`}</section>
    <div class="grid two"><section class="panel chart">${head('Subject balance')}${subjectRadar(s, sm, prev)}</section><section class="panel chart">${head('Study habits')}${habitRadar(s, sm, prev)}</section></div>
    <section class="panel chart">${head(`Flow of ${flowKey === today ? 'today' : fmtKey(flowKey)}`, flow.blocks ? sub(`${plural(flow.switches, 'switch', 'switches')} · avg ${hm(flow.avg)}`) : '')}${flowChart(s, flowKey, inner, now)}</section>
    <div class="grid two"><section class="panel chart">${head('Focus clock', sub('by hour'))}${hourRadial(s, startOf(range.from, ds), endOf(range.to, ds), now)}</section><section class="panel chart">${head('Consistency', sub(`${HEAT_WEEKS} weeks`))}${heatmap(s, heatEnd, map, now)}<h3 class="list-h">Where the time went</h3>${breakdown(s, sm.by)}</section></div>`;
  }
};
onAct({
  'stat-mode': ({ value }) => { mode = JSON.parse(value); renderView(); },
  'stat-nav': ({ dir }) => { const n = Number(dir); const to = stepAnchor(mode, anchor || todayKey(getState()), n); anchor = !n || to === todayKey(getState()) ? null : to; renderView(); },
  'stat-day': ({ day }) => { mode = 'day'; anchor = day; renderView(); },
  'demo-load': () => { update(s => withDemo(withoutDemo(s), Date.now())); toast('Demo loaded. Reports ignore it'); },
  'demo-clear': () => { update(withoutDemo); toast('Demo data cleared'); }
});
