import { $ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { HOUR, MIN, SEC, clamp, durLabel, mmss } from '../lib/time.js';
import { removeById } from '../core/plan.js';
import { nameOf, subjectOf } from '../core/sessions.js';
import { MAX_PICK, PRESETS, cycleRound, fracToMs, isTracking, msToFrac, phaseMs, remaining, skipPhase, startCycle, startTimer, stopCycle, timerAction, uncancel } from '../core/timers.js';
import { getState, update } from '../services/store.js';
import { dragHaptics } from '../services/dragHaptics.js';
import { soundName, wheelClick } from '../services/sound.js';
import { onAct, onInput } from '../ui/actions.js';
import { btn, empty, head, iconBtn, seg, stepper, sub, subjectChips } from '../ui/components.js';
import { renderView } from '../ui/shell.js';
import { toast } from '../ui/toast.js';
import { offerUndo } from '../ui/undo.js';
import { mountWheel, wheelMarkup } from '../ui/wheel.js';
import { openSoundPicker } from '../sheets/sounds.js';
import { mountStopwatch, renderStopwatch } from './stopwatch.js';

const RING = 175.9, CYCLE_RING = 2 * Math.PI * 64, COARSE = 5;
const RULER_MARKS = [[0, '0'], [5, '5m'], [10, '10m'], [15, '15m'], [60, '1h'], [120, '2h'], [180, '3h']];
const mounted = new WeakSet();
let pick = null, draft = { label: '', sid: '', sound: '' }, wheel = null, rulerHaptic = null;

/* ── pickers ── */
function ruler() {
  const f = msToFrac(pick) * 100;
  return html`<div class="ruler" id="ruler" role="slider" tabindex="0" aria-label="Duration" aria-valuemin="0" aria-valuemax="180" aria-valuenow="${Math.min(180, Math.round(pick / MIN))}" aria-valuetext="${durLabel(pick)}"><div class="track"><div class="fill" style="width:${f.toFixed(2)}%"></div></div><div class="knob" style="left:${f.toFixed(2)}%"></div><div class="marks">${RULER_MARKS.map(([m, t]) => html`<span style="left:${(msToFrac(m * MIN) * 100).toFixed(2)}%">${t}</span>`)}</div></div>
    <div class="row center nudge" data-noswipe>${[-5, -1, 1, 5].map(n => btn('pick-nudge', `${n > 0 ? '+' : '−'}${Math.abs(n)}m`, { cls: 'sm', data: { min: n }, aria: `${n > 0 ? 'Add' : 'Remove'} ${Math.abs(n)} minutes` }))}</div>`;
}
const COLUMNS = [{ id: 'h', size: 24, unit: 'hours', one: 'hour', name: 'Hours' }, { id: 'm', size: 60, unit: 'min', name: 'Minutes' }, { id: 's', size: 60, unit: 'sec', name: 'Seconds' }];
const wheelParts = ms => ({ h: Math.floor(ms / HOUR), m: Math.floor(ms % HOUR / MIN), s: Math.floor(ms % MIN / SEC) });
function showPick(el) {
  const out = $('#pickOut', el), f = `${(msToFrac(pick) * 100).toFixed(2)}%`;
  out.textContent = mmss(pick);
  $('[data-act=timer-start]', el).disabled = pick < SEC;
  const r = $('#ruler', el);
  if (!r) return;
  $('.fill', r).style.width = $('.knob', r).style.left = f;
  r.setAttribute('aria-valuenow', Math.min(180, Math.round(pick / MIN)));
  r.setAttribute('aria-valuetext', durLabel(pick));
}
/* A click per minute, then every five minutes on the tighter second half */
function detent(ms) { const m = Math.floor(ms / MIN); return m <= 15 ? m : 15 + Math.floor((m - 15) / COARSE); }
function setPick(el, ms) {
  if (ms === pick) return;
  const before = detent(pick);
  pick = ms;
  showPick(el);
  if (detent(ms) !== before) { rulerHaptic?.tick(); wheelClick(); }
}
function mountRuler(el) {
  const r = $('#ruler', el);
  if (!r || mounted.has(r)) return;
  mounted.add(r);
  rulerHaptic = dragHaptics(r, { onTap: () => { /* pointerdown already moved the knob */ } });
  let dragging = false;
  const at = e => { const b = r.getBoundingClientRect(); return fracToMs((e.clientX - b.left) / b.width); };
  r.addEventListener('pointerdown', e => { dragging = true; r.setPointerCapture(e.pointerId); setPick(el, at(e)); });
  r.addEventListener('pointermove', e => { if (dragging) setPick(el, at(e)); });
  const stop = () => { dragging = false; };
  r.addEventListener('pointerup', stop);
  r.addEventListener('pointercancel', stop);
  r.addEventListener('keydown', e => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    setPick(el, clamp(pick + dir * (pick + Math.min(dir, 0) < 15 * MIN ? 15 * SEC : MIN), 0, MAX_PICK));
  });
}
function mountPicker(el) {
  const w = $('#wheel', el);
  if (!w || mounted.has(w)) return;
  mounted.add(w);
  wheel = mountWheel(w, wheelParts(pick), v => { pick = v.h * HOUR + v.m * MIN + v.s * SEC; showPick(el); }, wheelClick);
}
/* ── sections ── */
function timerCard(s, t, now) {
  const left = remaining(t, now), act = (a, label, opt = {}) => btn('timer-act', label, { cls: `sm ${opt.cls || ''}`, data: { id: t.id, move: a }, ...opt.rest });
  return html`<div class="tcard ${t.state}" data-key="${t.id}"><svg class="tring" viewBox="0 0 70 70" aria-hidden="true"><circle cx="35" cy="35" r="28"/><circle class="p" cx="35" cy="35" r="28" stroke-dasharray="${RING}" stroke-dashoffset="${(RING * (1 - clamp(left / t.dur, 0, 1))).toFixed(1)}" transform="rotate(-90 35 35)"/></svg>
    <div class="grow"><div class="big num">${t.state === 'done' ? 'Done' : mmss(left)}</div><div class="dim small cut">${t.label || durLabel(t.dur)}${t.sid ? ` · ${nameOf(s, t.sid)}` : ''}</div></div>
    <div class="tbtns">${t.state === 'done' ? act('repeat', 'Repeat') : html`${act('plus', '+1m')}${act(t.state === 'run' ? 'pause' : 'resume', '', { cls: 'icon', rest: { ic: t.state === 'run' ? 'pause' : 'play', aria: t.state === 'run' ? 'Pause' : 'Resume', buzz: 'medium' } })}`}${act('cancel', '', { cls: 'icon bad', rest: { ic: 'x', aria: 'Remove timer' } })}</div></div>`;
}
function renderTimers(s, now) {
  const sound = draft.sound || s.settings.sounds.timer, sid = subjectOf(s, draft.sid)?.archived === false ? draft.sid : '';
  return html`<div class="grid two"><section class="panel">${head('New timer', seg('set', [['wheel', 'Wheel'], ['slider', 'Slider']], s.settings.timePicker, { data: { path: 'settings.timePicker' }, label: 'Picker style' }))}
      <div class="readout num" id="pickOut">${mmss(pick)}</div>${s.settings.timePicker === 'wheel' ? wheelMarkup(COLUMNS, wheelParts(pick)) : ruler()}
      <div class="timer-go">${btn('pick-clear', 'Clear', { cls: 'round' })}${btn('timer-start', 'Start', { cls: 'round go2', buzz: 'medium', disabled: pick < SEC })}</div>
      <input class="inp" id="timerLabel" data-input="timer-label" value="${draft.label}" maxlength="60" placeholder="Label (optional)" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Timer label">
      <h3 class="list-h">Track time to</h3>${subjectChips(s, 'timer-sid', sid, { none: 'Don’t track' })}
      <h3 class="list-h">Sound</h3>${btn('timer-sound', soundName(sound), { ic: 'music', cls: 'sm' })}
      <h3 class="list-h">Presets</h3><div class="chips" data-noswipe>${PRESETS.map(d => html`<button type="button" class="pre" data-act="timer-preset" data-dur="${d}" data-buzz="medium" aria-label="Start ${durLabel(d)}"><b class="num">${d >= HOUR ? d / HOUR : d / MIN}</b><small>${d >= HOUR ? 'hr' : 'min'}</small></button>`)}</div></section>
    <div class="stack"><section class="panel">${head('Running', sub(String(s.timers.length)))}${s.timers.length ? s.timers.map(t => timerCard(s, t, now)) : empty('No timers', 'You can run several at once.')}</section>
    ${s.recents.length ? html`<section class="panel">${head('Recent')}${s.recents.map(r => html`<div class="recent"><span class="big num">${mmss(r.dur)}</span><span class="dim grow cut">${r.label || durLabel(r.dur)}</span>${iconBtn('timer-recent', 'play', `Start ${r.label || durLabel(r.dur)}`, { data: { dur: r.dur, label: r.label } })}</div>`)}</section>` : ''}</div></div>`;
}
function renderCycle(s, now) {
  const p = s.pomo, left = p.on ? Math.max(0, p.endAt - now) : phaseMs(p, 'work'), frac = p.on ? 1 - left / phaseMs(p) : 0;
  const field = (label, key, text, opt) => html`<div class="li"><span class="lt">${label}</span>${stepper(`pomo.${key}`, p[key], text, { ...opt, label, disabled: p.on })}</div>`;
  return html`<div class="grid two"><section class="panel cycle">${head('Focus cycle', sub(p.on ? `Round ${cycleRound(p)} · ${p.phase === 'work' ? 'focus' : `${p.phase} break`}` : 'Focus and break, on repeat'))}
      <svg class="cycle-ring" viewBox="0 0 150 150" role="img" aria-label="${mmss(left)} left"><circle cx="75" cy="75" r="64" class="rt"/><circle class="rp" style="stroke:var(${p.on && p.phase !== 'work' ? '--info' : '--accent'})" cx="75" cy="75" r="64" stroke-dasharray="${CYCLE_RING.toFixed(1)}" stroke-dashoffset="${(CYCLE_RING * frac).toFixed(1)}" transform="rotate(-90 75 75)"/><text x="75" y="85" text-anchor="middle" class="num">${mmss(left)}</text></svg>
      <div class="row center">${p.on ? html`${btn('cycle-skip', 'Skip')}${btn('cycle-stop', 'End cycle', { ic: 'stop', cls: 'bad', buzz: 'medium' })}` : btn('cycle-start', 'Start cycle', { ic: 'play', cls: 'pri', buzz: 'medium' })}</div></section>
    <section class="panel">${head('Setup', p.on ? sub('locked while running') : '')}<h3 class="list-h">Focus on</h3>${subjectChips(s, 'cycle-sid', p.sid, { none: '', disabled: p.on, data: { field: 'sid' } })}<h3 class="list-h">Breaks go to</h3>${subjectChips(s, 'cycle-sid', p.breakSid, { none: 'Don’t track', disabled: p.on, data: { field: 'breakSid' } })}
      <div class="list">${field('Focus', 'work', `${p.work} min`, { step: 5, min: 5, max: 180 })}${field('Short break', 'short', `${p.short} min`, { min: 1, max: 60 })}${field('Long break', 'long', `${p.long} min`, { step: 5, min: 5, max: 90 })}${field('Long break every', 'every', `${p.every} rounds`, { min: 1, max: 12 })}</div></section></div>`;
}
const SECTIONS = { timer: renderTimers, cycle: renderCycle, stopwatch: renderStopwatch };
export const timerView = {
  needsTick: s => s.settings.timerMode !== 'stopwatch' && (s.pomo.on || s.timers.some(t => t.state === 'run')),
  render(s, now) {
    const mode = s.settings.timerMode;
    pick ??= s.settings.lastPick;
    return html`<div class="view-seg">${seg('set', [['timer', 'Timers'], ['cycle', 'Cycle'], ['stopwatch', 'Stopwatch']], mode, { data: { path: 'settings.timerMode' }, label: 'Timer section' })}</div><div data-key="timer-${mode}-${s.settings.timePicker}">${SECTIONS[mode](s, now)}</div>`;
  },
  mount(el, s) {
    if (s.settings.timerMode === 'timer') { mountRuler(el); mountPicker(el); }
    else if (s.settings.timerMode === 'stopwatch') mountStopwatch(el);
  }
};
function begin(opts) {
  if (opts.dur < SEC) { toast('Pick a duration first'); return; }
  update(s => startTimer(s, { ...opts, sound: draft.sound }, Date.now()));
  toast(`${opts.label || durLabel(opts.dur)} started`);
}
function removeTimer(id) {
  const s = getState(), t = s.timers.find(x => x.id === id);
  if (!t) return;
  const tracked = isTracking(s, t), { undo } = removeById(s, 'timers', id);
  update(x => timerAction(x, id, 'cancel', Date.now()));
  offerUndo('Timer removed', x => uncancel(x, undo, t, tracked, Date.now()));
}
onInput({ 'timer-label': value => { draft = { ...draft, label: value }; } });
onAct({
  'pick-nudge': ({ min }) => { pick = clamp(pick + Number(min) * MIN, 0, Math.max(MAX_PICK, pick)); renderView(); },
  'pick-clear': () => { pick = 0; draft = { label: '', sid: '', sound: '' }; wheel?.set(wheelParts(0)); renderView(); },
  'timer-start': () => {
    if (getState().settings.timePicker === 'wheel') wheel?.finish();
    update(s => s.settings.lastPick === pick ? s : { ...s, settings: { ...s.settings, lastPick: pick } });
    begin({ dur: pick, label: draft.label.trim(), sid: draft.sid });
  },
  'timer-preset': ({ dur }) => begin({ dur: Number(dur), label: '', sid: draft.sid }),
  'timer-recent': ({ dur, label }) => begin({ dur: Number(dur), label, sid: '' }),
  'timer-sid': ({ sid }) => { draft = { ...draft, sid }; renderView(); },
  'timer-sound': () => openSoundPicker({ title: 'Timer sound', current: draft.sound || getState().settings.sounds.timer, onPick: id => { draft = { ...draft, sound: id }; renderView(); } }),
  'timer-act': ({ id, move }) => { if (move === 'cancel') removeTimer(id); else update(s => timerAction(s, id, move, Date.now())); },
  'cycle-sid': ({ sid, field }) => update(s => ({ ...s, pomo: { ...s.pomo, [field]: sid } })),
  'cycle-start': () => { const next = update(s => startCycle(s, Date.now())); toast(next.pomo.on ? `Focus for ${next.pomo.work} min` : 'Choose a subject first'); },
  'cycle-stop': () => update(s => stopCycle(s, Date.now())),
  'cycle-skip': () => update(s => skipPhase(s, Date.now()))
});
