import { html } from '../lib/html.js';
import { MIN, cityName, pad, tzOffsetLabel, tzParts } from '../lib/time.js';
import { nextAlarmIn, setAlarmOn } from '../core/timers.js';
import { removeById } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { onAct, onChange } from '../ui/actions.js';
import { analogFace } from '../ui/charts.js';
import { btn, empty, head } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { openAlarm, openCities } from '../sheets/clock.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const repeatText = days => !days.length ? 'Once' : days.length === 7 ? 'Every day' : [...days].sort().map(d => DAYS[d]).join(' ');
export function inText(ms) { const m = Math.max(1, Math.ceil(ms / MIN)), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m}m`; }
function city(tz, i, now) {
  const p = tzParts(tz, now);
  return html`<div class="city" data-key="${tz}">${analogFace(p)}<div class="grow"><small>${tzOffsetLabel(tz, now)}</small><b class="cut">${cityName(tz)}</b></div><span class="tm num">${pad(p.h)}:${pad(p.mi)}</span>${i ? html`<button type="button" class="dots" data-act="city-del" data-tz="${tz}" aria-label="Remove ${cityName(tz)}">${icon('x')}</button>` : ''}</div>`;
}
function alarm(a, now) {
  return html`<div class="alarm ${a.on ? '' : 'off'}" data-key="${a.id}"><button type="button" class="alarm-main" data-act="alarm-edit" data-id="${a.id}" aria-label="Edit alarm ${a.time}"><span class="tm num">${a.time}</span><small>${a.label || 'Alarm'} · ${repeatText(a.days)}${a.on ? ` · in ${inText(a.snooze ? a.snooze - now : nextAlarmIn(a, now))}` : ''}</small></button><input class="switch" type="checkbox" switch id="al-${a.id}" data-change="alarm-on" data-id="${a.id}" aria-label="Alarm ${a.time}" ${a.on ? html`checked` : ''}></div>`;
}
export const clockView = {
  needsTick: () => true,
  render(s, now) {
    return html`<div class="grid two"><section class="panel">${head('World clock', btn('city-add', 'Add', { ic: 'plus', cls: 'sm' }))}<div class="stack s">${s.cities.map((tz, i) => city(tz, i, now))}</div></section>
      <section class="panel">${head('Alarms', btn('alarm-add', 'Add', { ic: 'plus', cls: 'sm' }))}${s.alarms.length ? [...s.alarms].sort((a, b) => a.time < b.time ? -1 : 1).map(a => alarm(a, now)) : empty('No alarms', 'Add a wake-up or a start-studying alarm.')}<p class="note">Apple lets web apps ring only while they are open on screen. For a wake-up you must not miss, also set one in the Clock app.</p></section></div>`;
  }
};
onChange({
  'alarm-on': (on, { id }) => {
    const next = update(s => setAlarmOn(s, id, on, Date.now())), a = next.alarms.find(x => x.id === id);
    if (on && a) toast(`Rings in ${inText(nextAlarmIn(a, Date.now()))}`);
  }
});
onAct({
  'city-add': openCities,
  'city-del': ({ tz }) => {
    const index = getState().cities.indexOf(tz);
    update(s => ({ ...s, cities: s.cities.filter(c => c !== tz) }));
    toast(`${cityName(tz)} removed`, { ms: 5000, label: 'Undo', run: () => update(s => s.cities.includes(tz) ? s : { ...s, cities: [...s.cities.slice(0, index), tz, ...s.cities.slice(index)] }) });
  },
  'alarm-add': () => openAlarm(null),
  'alarm-edit': ({ id }) => openAlarm(getState().alarms.find(a => a.id === id)),
  'alarm-del': ({ id }) => {
    const { state, undo } = removeById(getState(), 'alarms', id);
    update(() => state);
    toast('Alarm deleted', { ms: 5000, label: 'Undo', run: () => update(undo) });
  }
});
