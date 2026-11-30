/* App frame: header, tabs, live pill, and rendering of the active view */
import { $, $$, reducedMotion } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { morph } from '../lib/morph.js';
import { fmtKey, hms, mmss, pad, swFmt } from '../lib/time.js';
import { luminance } from '../lib/geometry.js';
import { remaining, swElapsed } from '../core/timers.js';
import { ddayLabel, upcomingDdays } from '../core/plan.js';
import { colorOf, nameOf, todayKey } from '../core/sessions.js';
import { getState, update } from '../services/store.js';
import { onAct } from './actions.js';
import { icon } from './icons.js';

export const TABS = [['today', 'Today'], ['timer', 'Timer'], ['clock', 'Clock'], ['plan', 'Plan'], ['stats', 'Stats']];
let views = {}, current = '';
export const currentTab = () => current;
export const viewEl = id => $(`#v-${id}`);

export function renderView(id = current) {
  const el = viewEl(id), view = views[id];
  if (!el || !view) return;
  try {
    morph(el, html`<div class="wrap">${view.render(getState(), Date.now(), el.clientWidth || $('main').clientWidth)}</div>`);
    view.mount?.(el, getState());
  } catch (error) {
    console.error(error);
    morph(el, html`<div class="wrap"><div class="panel">This screen hit a problem: ${error.message}. Your data is safe. Reopen the app, or export a backup in Settings.</div></div>`);
  }
}
/* The single live thing worth showing: a running subject, else a timer, else the stopwatch */
function liveItem(s, now) {
  const r = s.running, t = s.timers.filter(x => x.state === 'run').sort((a, b) => a.endAt - b.endAt)[0];
  if (r) return { tab: 'today', color: colorOf(s, r.sid), name: s.pomo.on ? `${s.pomo.phase === 'work' ? 'Focus' : 'Break'} ${mmss(s.pomo.endAt - now)} · ${nameOf(s, r.sid)}` : nameOf(s, r.sid), time: hms(now - r.start), stop: 'live-stop' };
  if (s.pomo.on) return { tab: 'timer', mode: 'cycle', color: '#8bc34a', name: 'Break', time: mmss(s.pomo.endAt - now), stop: 'live-stop' };
  if (t) return { tab: 'timer', mode: 'timer', color: '#ff9540', name: t.label || 'Timer', time: mmss(remaining(t, now)) };
  return s.sw.state === 'run' ? { tab: 'timer', mode: 'stopwatch', color: '#35f08a', name: 'Stopwatch', time: swFmt(swElapsed(s.sw, now)).replace(/\.\d+$/, '') } : null;
}
export function renderChrome() {
  const s = getState(), now = Date.now(), d = new Date(now), key = todayKey(s, now), dday = upcomingDdays(s, key)[0], live = liveItem(s, now);
  $('#tbDate').textContent = fmtKey(key);
  $('#tbClock').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  morph($('#ddChip'), dday ? html`<span class="cut">${dday.name}</span><b class="num">${ddayLabel(dday, key)}</b>` : html`${icon('flag')}<span>Countdown</span>`);
  const el = $('#live');
  el.classList.toggle('on', !!live);
  el.inert = !live;
  document.documentElement.classList.toggle('has-live', !!live);
  if (live) morph(el, html`<button type="button" class="live-main" data-act="go" data-tab="${live.tab}" data-mode="${live.mode || ''}" aria-label="${live.name}, open"><i class="live-dot" style="background:${live.color}"></i><span class="cut">${live.name}</span><b class="num">${live.time}</b></button>${live.stop ? html`<button type="button" class="live-stop" data-act="${live.stop}" data-buzz="medium" aria-label="Stop" style="background:${live.color};color:${luminance(live.color) > .5 ? '#111' : '#fff'}">${icon('pause')}</button>` : ''}`);
}
/* One transform holds both position and size: as separate properties, scale also scales the offset */
export function placeLens(x, y) { const { style } = $('#tabInd'); style.setProperty('--x', `${x}px`); style.setProperty('--y', `${y}px`); }
export function moveIndicator() {
  const tab = $('.tab.active'), ind = $('#tabInd');
  if (!tab) return;
  placeLens(tab.offsetLeft, tab.offsetTop);
  Object.assign(ind.style, { width: `${tab.offsetWidth}px`, height: `${tab.offsetHeight}px` });
}
export function showTab(id, { animate = true } = {}) {
  const changed = id !== current;
  current = views[id] ? id : 'today';
  $$('.view').forEach(v => { const on = v.id === `v-${current}`; v.classList.toggle('active', on); v.inert = !on; });
  $$('.tab').forEach(t => { const on = t.dataset.tab === current; t.classList.toggle('active', on); if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  moveIndicator();
  if (getState().settings.tab !== current) update(s => ({ ...s, settings: { ...s.settings, tab: current } }));
  renderView();
  if (!changed) { viewEl(current).scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); return; }
  if (animate && !reducedMotion()) viewEl(current).animate([{ opacity: .6, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
}
export function refresh() { renderChrome(); renderView(); }
export function initShell(map) {
  views = map;
  morph($('#tabs'), html`${TABS.map(([id, label]) => html`<button type="button" class="tab" data-act="go" data-tab="${id}">${icon(id)}<span>${label}</span></button>`)}`);
  morph($('#focusBtn'), icon('focus'));
  morph($('#setBtn'), icon('gear'));
  new ResizeObserver(() => { moveIndicator(); renderView(); }).observe($('main'));
}
onAct({
  go: ({ tab, mode }) => {
    if (mode) update(s => ({ ...s, settings: { ...s.settings, [`${tab}Mode`]: mode } }));
    showTab(tab);
  }
});
