/* One modal sheet. `view(state)` is re-rendered on every state change. */
import { $, reducedMotion } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { getState, subscribe } from '../services/store.js';
import { onAct } from './actions.js';
import { iconBtn } from './components.js';

const CLOSE_MS = 420, KEYBOARD_MIN = 80, DRAG_CLOSE = 90, DRAG_FLICK = .6;
let current = null, opener = null, clearTimer = 0;
export const sheetOpen = () => !!current;

export function drawSheet() {
  if (!current) return;
  morph($('#sheetBody'), html`<header class="sheet-head"><h2 id="sheetTitle">${current.title}</h2>${iconBtn('sheet-close', 'x', 'Close')}</header>${current.view(getState())}`);
}
export function openSheet({ title, view, onClose }) {
  clearTimeout(clearTimer);
  const replaced = current;
  if (!replaced) opener = document.activeElement;
  else replaced.onClose?.();
  current = { title, view, onClose };
  $('#sheetBody').replaceChildren();
  drawSheet();
  $('#sheetBody').scrollTop = 0;
  document.documentElement.classList.add('sheet-on');
  $('#shell').inert = true;
  $('#scrim').inert = false;
  $('#sheet').style.transform = '';
  $('#sheet').focus({ preventScroll: true });
}
export function closeSheet() {
  if (!current) return;
  document.activeElement?.blur?.();
  const { onClose } = current;
  current = null;
  document.documentElement.classList.remove('sheet-on');
  $('#shell').inert = false;
  $('#scrim').inert = true;
  $('#sheet').style.transform = '';
  clearTimer = setTimeout(() => $('#sheetBody').replaceChildren(), CLOSE_MS);
  if (opener?.isConnected) opener.focus?.({ preventScroll: true });
  onClose?.();
}
export function confirmSheet({ title, body, ok, danger, run, back }) {
  openSheet({
    title,
    view: () => html`<p class="note">${body}</p><div class="row end"><button type="button" class="btn" data-act="confirm-no"><span>Cancel</span></button><button type="button" class="btn ${danger ? 'bad' : 'pri'}" data-act="confirm-yes" data-buzz="${danger ? 'warning' : 'success'}"><span>${ok}</span></button></div>`
  });
  confirmRun = run;
  confirmBack = back;
}
let confirmRun = null, confirmBack = null;
onAct({
  'sheet-close': closeSheet,
  'confirm-no': () => { closeSheet(); confirmBack?.(); },
  'confirm-yes': () => { const run = confirmRun; confirmRun = null; closeSheet(); run?.(); }
});

/* Drag the grabber down to dismiss */
function initDrag() {
  const sheet = $('#sheet'), grip = $('#grabber');
  let start = null;
  grip.addEventListener('pointerdown', e => { start = { y: e.clientY, t: e.timeStamp }; grip.setPointerCapture(e.pointerId); sheet.style.transition = 'none'; });
  grip.addEventListener('pointermove', e => { if (start) sheet.style.transform = `translate(-50%, ${Math.max(0, e.clientY - start.y)}px)`; });
  const end = e => {
    if (!start) return;
    const dy = e.clientY - start.y, speed = dy / Math.max(1, e.timeStamp - start.t);
    start = null;
    sheet.style.transition = '';
    if (e.type === 'pointerup' && (dy > DRAG_CLOSE || speed > DRAG_FLICK)) closeSheet();
    else sheet.style.transform = '';
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}
/* Keeps the sheet above the on-screen keyboard, which covers the page without resizing it */
function watchKeyboard() {
  const v = window.visualViewport;
  if (!v) return;
  const fit = () => { const hidden = v.scale > 1.01 ? 0 : $('#shell').clientHeight - v.height - v.offsetTop; document.documentElement.style.setProperty('--kb', `${hidden > KEYBOARD_MIN ? Math.round(hidden) : 0}px`); };
  v.addEventListener('resize', fit);
  v.addEventListener('scroll', fit);
}
export function initSheet() {
  watchKeyboard();
  subscribe(drawSheet);
  $('#sheet').classList.toggle('still', reducedMotion());
  initDrag();
}
