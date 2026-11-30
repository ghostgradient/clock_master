import { html } from '../lib/html.js';
import { cityName, tzOffsetLabel } from '../lib/time.js';
import { nextAlarmIn } from '../core/timers.js';
import { uid } from '../core/state.js';
import { getState, update } from '../services/store.js';
import { soundName } from '../services/sound.js';
import { onAct, onChange, onInput } from '../ui/actions.js';
import { btn } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { closeSheet, drawSheet, openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { removeWithUndo } from '../ui/undo.js';
import { inText } from '../views/clock.js';
import { openSoundPicker } from './sounds.js';

const MAX_RESULTS = 40, WEEK = [[1, 'M', 'Monday'], [2, 'T', 'Tuesday'], [3, 'W', 'Wednesday'], [4, 'T', 'Thursday'], [5, 'F', 'Friday'], [6, 'S', 'Saturday'], [0, 'S', 'Sunday']];
let query = '', draft = null;
const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['UTC', 'Europe/London', 'Europe/Berlin', 'Europe/Istanbul', 'Europe/Moscow', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Seoul', 'Asia/Tokyo', 'Australia/Sydney', 'America/Sao_Paulo', 'America/New_York', 'America/Chicago', 'America/Los_Angeles'];

export function openCities() {
  query = '';
  openSheet({
    title: 'Add a city',
    view: s => {
      const q = query.trim().toLowerCase().replace(/\s+/g, '_'), found = zones.filter(z => !s.cities.includes(z) && z.toLowerCase().includes(q)).slice(0, MAX_RESULTS);
      return html`<input class="inp" id="cityQuery" data-input="city-query" type="search" placeholder="Search cities" autocomplete="off" aria-label="Search cities" value="${query}"><div class="list">${found.length ? found.map(z => html`<button type="button" class="li tap" data-key="${z}" data-act="city-pick" data-tz="${z}"><span class="lt">${cityName(z)}<small>${tzOffsetLabel(z, Date.now())}</small></span>${icon('plus')}</button>`) : html`<p class="note">No match.</p>`}</div>`;
    }
  });
}
export function openAlarm(existing) {
  draft = existing ? { ...existing } : { id: '', time: '07:00', label: '', days: [], sound: getState().settings.sounds.alarm };
  showAlarm();
}
function showAlarm() {
  openSheet({
    title: draft.id ? 'Edit alarm' : 'New alarm',
    view: () => html`<input class="inp time-big num" type="time" id="alarmTime" data-change="alarm-time" value="${draft.time}" aria-label="Time"><input class="inp" id="alarmLabel" data-input="alarm-label" maxlength="60" placeholder="Label" autocomplete="off" autocorrect="off" spellcheck="false" value="${draft.label}" aria-label="Label">
      <h3 class="list-h">Repeat</h3><div class="days">${WEEK.map(([d, t, name]) => html`<button type="button" class="${draft.days.includes(d) ? 'on' : ''}" data-act="alarm-day" data-day="${d}" aria-pressed="${draft.days.includes(d) ? 'true' : 'false'}" aria-label="${name}">${t}</button>`)}</div><p class="note">${draft.days.length ? '' : 'No days selected: rings once.'}</p>
      <h3 class="list-h">Sound</h3>${btn('alarm-sound', soundName(draft.sound), { ic: 'music', cls: 'sm' })}<div class="row end">${draft.id ? btn('alarm-remove', 'Delete', { cls: 'bad', buzz: 'warning' }) : ''}${btn('alarm-save', 'Save', { cls: 'pri', buzz: 'success' })}</div>`
  });
}
onInput({ 'city-query': v => { query = v; drawSheet(); }, 'alarm-label': v => { draft = { ...draft, label: v }; } });
onChange({ 'alarm-time': v => { draft = { ...draft, time: v }; } });
onAct({
  'city-pick': ({ tz }) => { update(s => s.cities.includes(tz) ? s : { ...s, cities: [...s.cities, tz] }); closeSheet(); },
  'alarm-day': ({ day }) => { const d = Number(day); draft = { ...draft, days: draft.days.includes(d) ? draft.days.filter(x => x !== d) : [...draft.days, d] }; drawSheet(); },
  'alarm-sound': () => openSoundPicker({ title: 'Alarm sound', current: draft.sound, onPick: id => { draft = { ...draft, sound: id }; }, back: showAlarm }),
  'alarm-remove': () => { const { id } = draft; closeSheet(); removeWithUndo('alarms', id, 'Alarm deleted'); },
  'alarm-save': () => {
    if (!draft.time) { toast('Pick a time'); return; }
    const now = Date.now(), alarm = { ...draft, id: draft.id || uid(), label: draft.label.trim(), on: draft.id ? draft.on : true, snooze: 0, since: now, rang: 0 };
    update(s => ({ ...s, alarms: [...s.alarms.filter(a => a.id !== alarm.id), alarm] }));
    closeSheet();
    toast(alarm.on ? `Rings in ${inText(nextAlarmIn(alarm, now))}` : 'Alarm saved. It is switched off');
  }
});
