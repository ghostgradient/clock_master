/* Edit a recorded session: subject, start and end */
import { html } from '../lib/html.js';
import { clockHM, fmtKey, keyOf } from '../lib/time.js';
import { editSession } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { onAct, onChange } from '../ui/actions.js';
import { btn, subjectChips } from '../ui/components.js';
import { closeSheet, drawSheet, openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { offerUndo, removeWithUndo } from '../ui/undo.js';

let draft = null;
export function openSession(id) {
  const x = getState().sessions.find(y => y.id === id);
  if (!x) return;
  draft = { id, sid: x.sid, from: clockHM(x.start), to: clockHM(x.end) };
  openSheet({
    title: 'Edit session',
    view: s => html`<p class="note">${fmtKey(keyOf(x.start, s.settings.dayStart))}</p>${subjectChips(s, 'sess-sid', draft.sid, { none: '' })}<div class="two-fields"><label class="field" for="sFrom">From<input class="inp num" type="time" id="sFrom" data-change="sess-time" data-field="from" value="${draft.from}"></label><label class="field" for="sTo">To<input class="inp num" type="time" id="sTo" data-change="sess-time" data-field="to" value="${draft.to}"></label></div>
      <div class="row spread">${btn('sess-remove', 'Delete', { ic: 'trash', cls: 'bad', buzz: 'warning' })}${btn('sess-save', 'Save', { cls: 'pri', buzz: 'success' })}</div>`
  });
}
onChange({ 'sess-time': (value, { field }) => { draft = { ...draft, [field]: value }; } });
onAct({
  'sess-edit': ({ id }) => openSession(id),
  'sess-sid': ({ sid }) => { draft = { ...draft, sid }; drawSheet(); },
  'sess-remove': () => { const { id } = draft; closeSheet(); removeWithUndo('sessions', id, 'Session deleted'); },
  'sess-save': () => {
    const { state, old, error, message } = editSession(getState(), draft.id, draft, Date.now());
    if (error) { toast(error, { ms: 4000 }); return; }
    update(() => state);
    closeSheet();
    offerUndo(message, s => ({ ...s, sessions: s.sessions.map(x => x.id === old.id ? old : x) }));
  }
});
