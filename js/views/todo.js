import { html } from '../lib/html.js';
import { fmtKey, shiftKey } from '../lib/time.js';
import { colorOf, nameOf, todayKey } from '../core/sessions.js';
import { addTodo, carryTodos, removeById } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { onAct, onInput } from '../ui/actions.js';
import { btn, dateNav, empty, subjectChips } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderView } from '../ui/shell.js';
import { toast } from '../ui/toast.js';

const RING = 150.8;
let picked = null, draft = { text: '', sid: '' };
const dayKey = s => picked || todayKey(s);
export function todoRow(s, t) {
  return html`<div class="todo ${t.done ? 'done' : ''}" data-key="${t.id}"><button type="button" class="chk" role="checkbox" aria-checked="${t.done ? 'true' : 'false'}" data-act="todo-toggle" data-id="${t.id}" data-buzz="${t.done ? 'light' : 'success'}" aria-label="${t.text}">${icon('check')}</button>
    <span class="tx">${t.text}${t.sid ? html`<small><i class="dot" style="background:${colorOf(s, t.sid)}"></i>${nameOf(s, t.sid)}</small>` : ''}</span><button type="button" class="dots" data-act="todo-del" data-id="${t.id}" aria-label="Delete ${t.text}">${icon('x')}</button></div>`;
}
export function renderTodo(s) {
  const key = dayKey(s), items = s.todos.filter(t => t.day === key), open = items.filter(t => !t.done), done = items.filter(t => t.done), before = shiftKey(key, -1), carry = s.todos.filter(t => t.day === before && !t.done).length;
  return html`<div class="toolbar">${dateNav('todo-nav', fmtKey(key), key === todayKey(s))}</div><section class="panel narrow">
    <div class="row gap-l"><svg class="todo-ring" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="24" class="rt"/><circle cx="30" cy="30" r="24" class="rp" stroke-dasharray="${RING}" stroke-dashoffset="${(RING * (1 - (items.length ? done.length / items.length : 0))).toFixed(1)}" transform="rotate(-90 30 30)"/><text x="30" y="35" text-anchor="middle">${done.length}/${items.length}</text></svg>
      <div><b>${!items.length ? 'Plan the day' : open.length ? `${open.length} left` : 'All done'}</b><p class="dim small">${items.length ? 'Tasks are included in your Telegram report.' : 'Write the three things you must finish.'}</p></div></div>
    <div class="add-row"><input class="inp" id="todoText" data-input="todo-text" data-enter="todo-add" value="${draft.text}" maxlength="300" placeholder="Add a task" enterkeyhint="done" autocomplete="off" aria-label="New task">${btn('todo-add', '', { ic: 'plus', cls: 'pri icon', aria: 'Add task', buzz: 'success' })}</div>
    ${subjectChips(s, 'todo-sid', draft.sid, { none: 'No subject' })}
    ${carry ? btn('todo-carry', `Bring ${carry} unfinished from ${fmtKey(before)}`, { cls: 'sm' }) : ''}
    ${open.map(t => todoRow(s, t))}${done.length ? html`<h3 class="list-h">Done</h3>${done.map(t => todoRow(s, t))}` : ''}${items.length ? '' : empty('Nothing here yet')}</section>`;
}
onInput({ 'todo-text': value => { draft = { ...draft, text: value }; } });
onAct({
  'todo-nav': ({ dir }) => { const s = getState(), n = Number(dir); picked = n ? shiftKey(dayKey(s), n) : null; renderView(); },
  'todo-sid': ({ sid }) => { draft = { ...draft, sid }; renderView(); },
  'todo-add': () => {
    const field = document.getElementById('todoText'), text = (field?.value ?? draft.text).trim();
    if (!text) { field?.focus(); return; }
    draft = { ...draft, text: '' };
    if (field) field.value = '';
    update(s => addTodo(s, { text, sid: draft.sid, day: dayKey(s) }));
  },
  'todo-carry': () => update(s => carryTodos(s, shiftKey(dayKey(s), -1), dayKey(s))),
  'todo-del': ({ id }) => {
    const { state, undo } = removeById(getState(), 'todos', id);
    update(() => state);
    toast('Task deleted', { ms: 5000, label: 'Undo', run: () => update(undo) });
  }
});
