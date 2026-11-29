import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { onAct } from './actions.js';

const QUIET_RETRY = 2000;
let timer = 0, shown = null, sticky = [];
/* Sticky toasts (ms: 0) come back after a normal one has had its time, newest first */
function hide() {
  clearTimeout(timer);
  shown = null;
  $('#toast').classList.remove('on');
  if (sticky.length) show(sticky.at(-1));
}
function show(item) {
  const { message, ms, label } = item;
  shown = item;
  morph($('#toast'), html`<span>${message}</span>${label ? html`<button type="button" data-act="toast-run">${label}</button>` : ''}`);
  $('#toast').classList.add('on');
  clearTimeout(timer);
  if (ms) timer = setTimeout(hide, ms);
}
export function toast(message, { ms = 2600, label, run, key = message, stay = false } = {}) {
  const item = { message, ms, label, run, key, stay };
  if (!ms) sticky = [...sticky.filter(x => x.key !== key), item];
  show(item);
}
/* For tips that can wait: never takes the place of a message or an Undo button */
export function toastWhenQuiet(message, options, ms) {
  setTimeout(() => { if (shown) toastWhenQuiet(message, options, QUIET_RETRY); else { toast(message, options); options.onShow?.(); } }, ms);
}
export const hasSticky = key => sticky.some(x => x.key === key);
export function clearSticky(key) {
  sticky = sticky.filter(x => x.key !== key);
  if (shown && !shown.ms && shown.key === key) hide();
}
/* `stay` keeps a sticky toast up after its button: only clearSticky() ends it */
onAct({
  'toast-run': () => {
    const item = shown;
    if (item && !item.stay) sticky = sticky.filter(x => x !== item);
    hide();
    item?.run?.();
  }
});
