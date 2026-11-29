/* Full-screen alert queue for finished timers and alarms: nothing is lost if several ring at once. */
import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { startRinging, stopRinging } from '../services/sound.js';
import { notify } from '../services/system.js';
import { onAct } from './actions.js';
import { icon } from './icons.js';

let queue = [];
export const ringing = () => queue.length > 0;
function draw() {
  const a = queue[0], el = $('#ring');
  el.classList.toggle('on', !!a);
  el.inert = !a;
  if (!a) { stopRinging(); return; }
  morph(el, html`<div class="ring-bell">${icon(a.icon)}</div><p class="ring-title">${a.title}</p><p class="ring-big num">${a.big}</p>
    <div class="ring-actions">${a.actions.map((x, i) => html`<button type="button" class="btn xl ${x.cls || ''}" data-act="ring" data-i="${i}" data-buzz="medium"><span>${x.label}</span></button>`)}</div>${queue.length > 1 ? html`<p class="dim">+${queue.length - 1} more</p>` : ''}`);
}
function present() {
  draw();
  if (!queue.length) return;
  startRinging(queue[0].sound);
  $('#ring button')?.focus({ preventScroll: true });
}
export function ring(alert) {
  queue = [...queue, alert];
  notify(alert.title, alert.body);
  if (queue.length === 1) present();
  else draw();
}
export function dismissRing(index = 0) {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  first.actions[index]?.run?.();
  present();
}
onAct({ ring: ({ i }) => dismissRing(Number(i)) });
