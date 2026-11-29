/* Undo for deletions. Several in a row are kept and undone newest first. */
import { removeById } from '../core/plan.js';
import { getState, update } from '../services/store.js';
import { toast } from './toast.js';

const UNDO_MS = 6000;
let stack = [], until = 0;
function offer() {
  until = performance.now() + UNDO_MS;
  toast(stack.at(-1).message, { ms: UNDO_MS, label: 'Undo', run: undoLast });
}
function undoLast() {
  const last = stack.at(-1);
  stack = stack.slice(0, -1);
  if (!last) return;
  update(last.undo);
  if (stack.length) offer();
}
export function offerUndo(message, undo) {
  stack = [...(performance.now() < until ? stack : []), { message, undo }];
  offer();
}
export function removeWithUndo(field, id, message) {
  const { state, undo } = removeById(getState(), field, id);
  if (state === getState()) return;
  update(() => state);
  offerUndo(message, undo);
}
