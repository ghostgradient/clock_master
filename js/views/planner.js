import { html } from '../lib/html.js';
import { HOUR, MIN, clockHM, endOf, fmtKey, hm, pad, shiftKey, startOf } from '../lib/time.js';
import { activeSubjects, colorOf, dayAgg, kindOf, nameOf, todayKey } from '../core/sessions.js';
import { addManualSession } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { onAct, onChange } from '../ui/actions.js';
import { btn, dateNav, empty, head, sub, subjectChips } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderView } from '../ui/shell.js';
import { toast } from '../ui/toast.js';
import { removeWithUndo } from '../ui/undo.js';

const CELL = 10 * MIN;
let picked = null, draft = { sid: null, from: '', to: '' };
const dayKey = s => picked || todayKey(s);

function gridRow(s, rows, hourStart, label, now) {
  let study = 0;
  const cells = Array.from({ length: 6 }, (_, c) => {
    const from = hourStart + c * CELL, to = from + CELL, cover = {};
    for (const x of rows) {
      const o = Math.min(to, x.e0) - Math.max(from, x.s0);
      if (o <= 0) continue;
      cover[x.sid] = (cover[x.sid] || 0) + o;
      if (kindOf(s, x.sid) === 'study') study += o;
    }
    const top = Object.entries(cover).sort((a, b) => b[1] - a[1])[0], current = now >= from && now < to ? 'nowc' : '';
    return top ? html`<span class="c ${current}" data-tip="${clockHM(from)} · ${nameOf(s, top[0])} ${Math.max(1, Math.round(top[1] / MIN))}m"><i style="background:${colorOf(s, top[0])};opacity:${(.35 + .65 * Math.min(1, top[1] / CELL)).toFixed(2)}"></i></span>` : html`<span class="c ${current}"></span>`;
  });
  return html`<span class="h">${label}</span>${cells}<span class="t">${study >= MIN ? `${Math.round(study / MIN)}m` : ''}</span>`;
}
function missedForm(s, key, now) {
  if (key > todayKey(s, now)) return empty('', 'You can’t log time in the future.');
  const list = activeSubjects(s), sid = list.some(x => x.id === draft.sid) ? draft.sid : list[0]?.id ?? '';
  const from = draft.from || clockHM(Math.max(now - HOUR, startOf(todayKey(s, now), s.settings.dayStart))), to = draft.to || clockHM(now);
  return html`${subjectChips(s, 'missed-sid', sid, { none: '' })}<div class="two-fields"><label class="field" for="mFrom">From<input class="inp num" type="time" id="mFrom" data-change="missed-time" data-field="from" value="${from}"></label><label class="field" for="mTo">To<input class="inp num" type="time" id="mTo" data-change="missed-time" data-field="to" value="${to}"></label></div>
    <div class="row end">${btn('missed-add', 'Add session', { ic: 'plus', cls: 'pri', data: { sid, from, to }, buzz: 'success' })}</div><p class="note">Times before ${pad(s.settings.dayStart)}:00 belong to the night after this date.</p>`;
}
function sessionMain(s, x) {
  const body = html`<i class="dot" style="background:${colorOf(s, x.sid)}"></i><span class="grow cut">${nameOf(s, x.sid)}</span><span class="num dim">${clockHM(x.s0)}–${x.live ? 'now' : clockHM(x.e0)}</span><span class="num len">${hm(x.e0 - x.s0)}</span>`;
  return x.live ? body : html`<button type="button" class="sess-main" data-act="sess-edit" data-id="${x.id}" aria-label="Edit ${nameOf(s, x.sid)}, ${clockHM(x.s0)} to ${clockHM(x.e0)}">${body}</button>`;
}
export function renderPlanner(s, now) {
  const key = dayKey(s), a = dayAgg(s, key, now), start = startOf(key, s.settings.dayStart);
  return html`<div class="toolbar">${dateNav('plan-nav', fmtKey(key), key === todayKey(s, now))}</div><div class="grid two">
    <section class="panel">${head('10-minute grid', sub(`${hm(a.study)} study · ${hm(a.brk)} break`))}<div class="pgrid"><span></span>${[0, 10, 20, 30, 40, 50].map(m => html`<span class="hd">${pad(m)}</span>`)}<span></span>${Array.from({ length: Math.round((endOf(key, s.settings.dayStart) - start) / HOUR) }, (_, h) => gridRow(s, a.list, start + h * HOUR, pad(new Date(start + h * HOUR).getHours()), now))}</div></section>
    <div class="stack"><section class="panel">${head('Sessions', sub(String(a.list.length)))}${a.list.length ? a.list.map(x => html`<div class="sess" data-key="${x.id}">${sessionMain(s, x)}${x.live ? html`<span class="tag">live</span>` : html`<button type="button" class="dots" data-act="sess-del" data-id="${x.id}" aria-label="Delete session">${icon('trash')}</button>`}</div>`) : empty('No sessions', 'Forgot to press play? Add the time below.')}</section>
    <section class="panel">${head('Add missed time')}${missedForm(s, key, now)}</section></div></div>`;
}
onChange({ 'missed-time': (value, { field }) => { draft = { ...draft, [field]: value }; renderView(); } });
onAct({
  'plan-nav': ({ dir }) => { const s = getState(), n = Number(dir); const to = shiftKey(dayKey(s), n); picked = !n || to === todayKey(s) ? null : to; renderView(); },
  'missed-sid': ({ sid }) => { draft = { ...draft, sid }; renderView(); },
  'missed-add': ({ sid, from, to }) => {
    const r = addManualSession(getState(), { key: dayKey(getState()), sid, from, to }, Date.now());
    update(() => r.state);
    toast(r.error || r.message);
  },
  'sess-del': ({ id }) => removeWithUndo('sessions', id, 'Session deleted')
});
