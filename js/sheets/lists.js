/* Subject editor and countdown manager */
import { html } from '../lib/html.js';
import { fmtKey, shiftKey } from '../lib/time.js';
import { activeSubjects, removeSubject, subjectOf, todayKey } from '../core/sessions.js';
import { ddayLabel } from '../core/plan.js';
import { COLORS, uid } from '../core/state.js';
import { getState, update } from '../services/store.js';
import { onAct, onChange } from '../ui/actions.js';
import { btn, iconBtn, seg, stepper } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { confirmSheet, openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { removeWithUndo } from '../ui/undo.js';

const KINDS = [['study', 'Study'], ['break', 'Break'], ['other', 'Not counted']];
const patch = (id, change) => update(s => ({ ...s, subjects: s.subjects.map(x => x.id === id ? { ...x, ...change } : x) }));
export function openSubjects() {
  openSheet({
    title: 'Subjects',
    view: s => html`<p class="note">Only Study subjects add to your total, streak and goal.</p><div class="list">${activeSubjects(s).map(x => html`<button type="button" class="li tap" data-key="${x.id}" data-act="subject-edit" data-sid="${x.id}"><i class="dot l" style="background:${x.color}"></i><span class="lt">${x.name}</span>${icon('right')}</button>`)}</div>
      <div class="add-row"><input class="inp" id="newSubject" data-enter="subject-add" maxlength="80" placeholder="New subject" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="New subject">${btn('subject-add', '', { ic: 'plus', cls: 'pri icon', aria: 'Add subject', buzz: 'success' })}</div>`
  });
}
export function openSubject(id) {
  openSheet({
    title: 'Edit subject',
    view: s => {
      const x = subjectOf(s, id);
      if (!x) return '';
      const index = s.subjects.indexOf(x);
      return html`<input class="inp" id="subjectName" data-change="subject-name" data-sid="${id}" maxlength="80" value="${x.name}" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Name">
      <h3 class="list-h">Color</h3><div class="swatches">${COLORS.map((c, i) => html`<button type="button" class="${c === x.color ? 'on' : ''}" style="background:${c}" data-act="subject-color" data-sid="${id}" data-color="${c}" aria-label="Color ${i + 1}" aria-pressed="${c === x.color ? 'true' : 'false'}"></button>`)}</div>
      <h3 class="list-h">Counts as</h3>${seg('subject-kind', KINDS, x.kind, { data: { sid: id }, label: 'Counts as' })}
      <div class="list gap-t"><div class="li"><span class="lt">Daily goal</span>${stepper(`subjects.${index}.goal`, x.goal, x.goal ? `${x.goal} min` : 'None', { step: 15, max: 960, label: 'Daily goal' })}</div></div>
      <div class="row spread">${btn('subject-del', 'Remove', { ic: 'trash', cls: 'bad', data: { sid: id }, buzz: 'warning' })}${btn('subjects-open', 'All subjects', {})}</div>`;
    }
  });
}
export function openDdays() {
  openSheet({
    title: 'Countdowns',
    view: s => {
      const key = todayKey(s), list = [...s.ddays].sort((a, b) => a.date < b.date ? -1 : 1);
      return html`<div class="list">${list.length ? list.map(d => html`<div class="li" data-key="${d.id}"><span class="dd-n num">${ddayLabel(d, key)}</span><span class="lt">${d.name}<small>${fmtKey(d.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</small></span>${iconBtn('dday-del', 'trash', `Delete ${d.name}`, { data: { id: d.id } })}</div>`) : html`<p class="note">None yet. Add an exam, a contest, or a trip.</p>`}</div>
      <h3 class="list-h">Add a countdown</h3><input class="inp" id="ddName" data-enter="dday-add" maxlength="80" placeholder="Name" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Name"><div class="add-row"><input class="inp" id="ddDate" type="date" aria-label="Date" value="${shiftKey(key, 7)}" data-preserve>${btn('dday-add', 'Add', { ic: 'plus', cls: 'pri', buzz: 'success' })}</div>`;
    }
  });
}
onChange({ 'subject-name': (value, { sid }) => { if (value.trim()) patch(sid, { name: value.trim() }); } });
onAct({
  'subjects-open': openSubjects,
  'subject-edit': ({ sid }) => openSubject(sid),
  'subject-color': ({ sid, color }) => patch(sid, { color }),
  'subject-kind': ({ sid, value }) => patch(sid, { kind: JSON.parse(value) }),
  'subject-add': () => {
    const field = document.getElementById('newSubject'), name = field?.value.trim();
    if (!name) { field?.focus(); return; }
    field.value = '';
    update(s => ({ ...s, subjects: [...s.subjects, { id: uid(), name, color: COLORS[s.subjects.length % COLORS.length], kind: 'study', goal: 60, archived: false }] }));
  },
  'subject-del': ({ sid }) => {
    const x = subjectOf(getState(), sid), used = getState().sessions.some(y => y.sid === sid), { pomo, running } = getState();
    const stops = pomo.on && [pomo.sid, pomo.breakSid].includes(sid) ? ' The focus cycle that uses it ends now.' : running?.sid === sid ? ' Its running session ends now.' : '';
    confirmSheet({ title: `Remove ${x.name}?`, body: (used ? 'It disappears from your lists. Its recorded time stays in your statistics.' : 'It has no recorded time yet.') + stops, ok: 'Remove', danger: true, back: () => openSubject(sid), run: () => { update(s => removeSubject(s, sid, Date.now())); openSubjects(); } });
  },
  'ddays-open': openDdays,
  'dday-add': () => {
    const name = document.getElementById('ddName'), date = document.getElementById('ddDate');
    if (!name.value.trim() || !date.value) { toast('Add a name and a date'); return; }
    update(s => ({ ...s, ddays: [...s.ddays, { id: uid(), name: name.value.trim(), date: date.value }] }));
    name.value = '';
  },
  'dday-del': ({ id }) => removeWithUndo('ddays', id, 'Countdown deleted')
});
