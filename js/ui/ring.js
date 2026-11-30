/* Full-screen alert queue for finished timers and alarms: nothing is lost if several ring at once. */
import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { startRinging, stopRinging } from '../services/sound.js';
import { subscribe } from '../services/store.js';
import { notify } from '../services/system.js';
import { onAct } from './actions.js';
import { icon } from './icons.js';

let queue = [], channel = null, behind = null;
/* Everything behind the alert is out of reach while it rings, then exactly as before */
function cover(on) {
  if (on === !!behind) return;
  const parts = ['#shell', '#scrim', '#sheet', '#focus'].map(s => $(s));
  if (on) { behind = { focus: document.activeElement, inert: parts.map(x => x.inert) }; parts.forEach(x => { x.inert = true; }); return; }
  const { focus, inert } = behind;
  behind = null;
  parts.forEach((x, i) => { x.inert = inert[i]; });
  if (focus?.isConnected) focus.focus?.({ preventScroll: true });
}
export const ringing = () => queue.length > 0;
function draw() {
  const a = queue[0], el = $('#ring');
  el.classList.toggle('on', !!a);
  el.inert = !a;
  cover(!!a);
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
/* Ends alerts that were answered in another window or whose timer or alarm is gone */
function drop(gone) {
  const [first] = queue, rest = queue.filter(x => !gone(x));
  if (rest.length === queue.length) return;
  queue = rest;
  if (queue[0] === first) draw(); else present();
}
export function dismissRing(index = 0) {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  channel?.postMessage(first.key);
  first.actions[index]?.run?.();
  present();
}
export function initRing() {
  subscribe(s => drop(x => x.alive && !x.alive(s)));
  if (!('BroadcastChannel' in window)) return;
  channel = new BroadcastChannel('clockOfMaster.rings');
  channel.onmessage = e => drop(x => x.key === e.data);
}
onAct({ ring: ({ i }) => dismissRing(Number(i)) });
