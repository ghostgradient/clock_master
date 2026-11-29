import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { onAct } from './actions.js';

let timer = 0, action = null, sticky = null;
/* A sticky toast (ms: 0) comes back after a normal one has had its time */
function hide() {
  clearTimeout(timer);
  $('#toast').classList.remove('on');
  if (sticky && action !== sticky.options.run) toast(sticky.message, sticky.options);
}
export function toast(message, options = {}) {
  const { ms = 2600, label, run } = options;
  if (!ms) sticky = { message, options };
  action = run || null;
  morph($('#toast'), html`<span>${message}</span>${label ? html`<button type="button" data-act="toast-run">${label}</button>` : ''}`);
  $('#toast').classList.add('on');
  clearTimeout(timer);
  if (ms) timer = setTimeout(hide, ms);
}
onAct({ 'toast-run': () => { const fn = action; if (sticky && fn === sticky.options.run) sticky = null; hide(); fn?.(); } });
