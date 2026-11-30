/* Full-screen focus mode */
import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { clockHM, hms, mmss } from '../lib/time.js';
import { activeSubjects, dayAgg, kindOf, startSubject, stopRunning, subjectOf, todayKey } from '../core/sessions.js';
import { cycleRound, stopCycle } from '../core/timers.js';
import { getState, subscribe, update } from '../services/store.js';
import { keepAwake } from '../services/system.js';
import { onAct } from './actions.js';
import { btn } from './components.js';

let open = false, opener = null;
export const focusOpen = () => open;
export function drawFocus() {
  if (!open) return;
  const s = getState(), now = Date.now(), r = s.running, subject = r && subjectOf(s, r.sid), p = s.pomo;
  $('#focus').style.setProperty('--c', subject?.color || 'var(--accent)');
  morph($('#focus'), html`<div class="glow"></div><div class="f-clock num">${clockHM(now)}</div><div class="f-name">${subject?.name || (p.on ? 'Break' : 'Pick a subject to start')}</div><div class="f-big num">${r ? hms(now - r.start) : '0:00:00'}</div>
    <div class="f-sub num">${p.on ? `${p.phase === 'work' ? 'Focus' : 'Break'} ends in ${mmss(p.endAt - now)} · round ${cycleRound(p)} · ` : ''}Today ${hms(dayAgg(s, todayKey(s, now), now).study)}</div>
    <div class="row center wrapf">${r ? btn('live-stop', p.on ? 'End cycle' : 'Pause', { ic: p.on ? 'stop' : 'pause', cls: 'xl', buzz: 'medium' }) : ''}${r && kindOf(s, r.sid) !== 'break' && activeSubjects(s).some(x => x.kind === 'break') ? btn('focus-break', 'Break', { ic: 'coffee', cls: 'xl', buzz: 'medium' }) : ''}${btn('focus-close', 'Exit', { ic: 'x', cls: 'xl' })}</div>
    <div class="chips center">${activeSubjects(s).map(x => html`<button type="button" class="chip ${r?.sid === x.id ? 'on' : ''}" data-act="focus-go" data-sid="${x.id}" data-buzz="medium"><i class="dot" style="background:${x.color}"></i><span>${x.name}</span></button>`)}</div>`);
}
export function openFocus() {
  open = true;
  opener = document.activeElement;
  $('#focus').classList.add('on');
  $('#focus').inert = false;
  $('#shell').inert = true;
  keepAwake(true);
  drawFocus();
  $('#focus button')?.focus({ preventScroll: true });
}
export function closeFocus() {
  open = false;
  $('#focus').classList.remove('on');
  $('#focus').inert = true;
  $('#shell').inert = false;
  keepAwake(false);
  if (opener?.isConnected) opener.focus?.({ preventScroll: true });
}
const endCycle = s => s.pomo.on ? { ...s, pomo: { ...s.pomo, on: false } } : s;
export function initFocus() { subscribe(drawFocus); }
onAct({
  'focus-open': openFocus,
  'focus-close': closeFocus,
  'focus-go': ({ sid }) => update(s => startSubject(endCycle(s), sid, Date.now())),
  'focus-break': () => update(s => startSubject(endCycle(s), activeSubjects(s).find(x => x.kind === 'break').id, Date.now())),
  'live-stop': () => update(s => s.pomo.on ? stopCycle(s, Date.now()) : stopRunning(s, Date.now()))
});
