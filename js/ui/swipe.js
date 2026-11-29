/* Drag horizontally between tabs, following the finger */
import { $, reducedMotion } from '../lib/dom.js';
import { getState } from '../services/store.js';
import { buzz } from '../services/haptics.js';
import { tapSound } from '../services/sound.js';
import { TABS, currentTab, renderView, showTab, viewEl } from './shell.js';

const BLOCK = '[data-noswipe],input,textarea,.ruler,.wheel', EDGE = 22, SLOP = 10, COMMIT = .28, FLICK = .45, MS = 240, RUBBER = .25;
let drag = null, settling = null;

function neighbour(dir) { return TABS[TABS.findIndex(([id]) => id === currentTab()) + dir]?.[0]; }
function place(d, dx) {
  d.el.style.transform = `translate3d(${dx}px,0,0)`;
  if (d.next) viewEl(d.next).style.transform = `translate3d(${dx + d.dir * d.width}px,0,0)`;
}
function clear(d) {
  [d.el, d.next && viewEl(d.next)].forEach(v => { if (!v) return; v.style.transform = v.style.transition = ''; v.classList.remove('peek'); });
}
export function finishSwipe() { if (settling) { clearTimeout(settling.timer); const { done } = settling; settling = null; done(); } }
function start(e) {
  finishSwipe();
  const t = e.touches[0];
  if (e.touches.length !== 1 || !getState().settings.swipe || e.target.closest(BLOCK) || t.clientX < EDGE || t.clientX > innerWidth - EDGE) { cancel(); return; }
  drag = { x: t.clientX, y: t.clientY, t: e.timeStamp, el: viewEl(currentTab()), width: $('main').clientWidth, dx: 0, dir: 0, next: null, locked: false };
}
function aim(d, dir) {
  if (d.dir === dir) return;
  if (d.next) { const v = viewEl(d.next); v.classList.remove('peek'); v.style.transform = ''; }
  d.dir = dir;
  d.next = neighbour(dir) || null;
  if (d.next) { viewEl(d.next).classList.add('peek'); renderView(d.next); }
}
function move(e) {
  if (!drag) return;
  const t = e.touches[0], dx = t.clientX - drag.x, dy = t.clientY - drag.y;
  if (!drag.locked) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.4) { drag = null; return; }
    drag.locked = true;
  }
  if (e.cancelable) e.preventDefault();
  aim(drag, dx < 0 ? 1 : -1);
  drag.dx = drag.next ? dx : dx * RUBBER;
  place(drag, drag.dx);
}
function end(e) {
  const d = drag;
  drag = null;
  if (!d?.locked) return;
  const commit = !!d.next && e.type === 'touchend' && (Math.abs(d.dx) > d.width * COMMIT || Math.abs(d.dx) / Math.max(1, e.timeStamp - d.t) > FLICK);
  const done = () => { clear(d); if (commit) showTab(d.next, { animate: false }); };
  if (commit) { buzz(); tapSound(.9); }
  if (reducedMotion()) { done(); return; }
  [d.el, d.next && viewEl(d.next)].forEach(v => { if (v) v.style.transition = `transform ${MS}ms cubic-bezier(.22,1,.36,1)`; });
  place(d, commit ? -d.dir * d.width : 0);
  settling = { done, timer: setTimeout(finishSwipe, MS) };
}
function cancel() { if (drag) { clear(drag); drag = null; } }
export function initSwipe() {
  const main = $('main');
  main.addEventListener('touchstart', start, { passive: true });
  main.addEventListener('touchmove', move, { passive: false });
  main.addEventListener('touchend', end);
  main.addEventListener('touchcancel', end);
  $('#tabs').addEventListener('click', finishSwipe, true);
}
