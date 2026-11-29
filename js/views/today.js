import { html } from '../lib/html.js';
import { luminance } from '../lib/geometry.js';
import { MIN, clamp, clockHM, fmtKey, hm, hms } from '../lib/time.js';
import { activeSubjects, dayAgg, streakAt, todayKey, toggleSubject } from '../core/sessions.js';
import { ddayLabel, toggleTodo, upcomingDdays } from '../core/plan.js';
import { telegramReady } from '../services/telegram.js';
import { playSound } from '../services/sound.js';
import { getState, update } from '../services/store.js';
import { onAct } from '../ui/actions.js';
import { dayDial, timelineStrip } from '../ui/charts.js';
import { btn, empty, head, sub } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { todoRow } from './todo.js';

const KIND_TAG = { break: 'break', other: 'not counted' };
function subjectRow(s, x, ms) {
  const on = s.running?.sid === x.id, goal = x.goal * MIN;
  return html`<div class="subj ${on ? 'on' : ''}" data-key="${x.id}" style="--c:${x.color}">
    <button type="button" class="subj-main" data-act="toggle-subject" data-sid="${x.id}" data-buzz="medium" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? 'Pause' : 'Start'} ${x.name}">
      <span class="play ${luminance(x.color) > .6 ? 'light' : ''}">${icon(on ? 'pause' : 'play')}</span>
      <span class="meta"><span class="nm">${x.name}</span>${goal ? html`<span class="prog"><i style="width:${clamp(ms / goal * 100, 0, 100).toFixed(1)}%"></i></span>` : html`<span class="tag">${KIND_TAG[x.kind] || 'no goal'}</span>`}</span>
      <span class="tm num">${hms(ms)}${goal ? html`<small>of ${hm(goal)}</small>` : ''}</span></button>
    <button type="button" class="dots" data-act="subject-edit" data-sid="${x.id}" aria-label="Edit ${x.name}">${icon('dots')}</button></div>`;
}
function reportArea(s, key) {
  const sent = s.settings.sent[key], { tg } = s.settings;
  if (!telegramReady(s)) return '';
  return html`${btn('send-report', sent ? 'Send again' : 'Send report', { ic: 'send' })}<p class="mute small wide">${sent ? `Report sent at ${clockHM(sent)}` : tg.auto ? `Sends itself at ${tg.time} while the app is open` : 'Automatic report is off'}</p>`;
}
export const todayView = {
  needsTick: s => !!s.running,
  render(s, now) {
    const key = todayKey(s, now), a = dayAgg(s, key, now), todos = s.todos.filter(t => t.day === key), ddays = upcomingDdays(s, key).slice(0, 3), subjects = activeSubjects(s);
    return html`${s.sessions.some(x => x.demo) ? html`<div class="banner"><span>Demo data is showing.</span>${btn('demo-clear', 'Clear', { cls: 'sm' })}</div>` : ''}
    <div class="grid hero">
      <section class="panel dial-wrap">${dayDial(s, key, now)}
        <div class="facts"><span>Breaks <b class="num">${hm(a.brk)}</b></span><span>Other <b class="num">${hm(a.other)}</b></span><span>Streak <b class="num">${streakAt(s, key, now)}d</b></span></div>
        <div class="row center wrapf">${btn('focus-open', 'Focus mode', { ic: 'focus', cls: 'pri', buzz: 'medium' })}${reportArea(s, key)}</div></section>
      <div class="stack">
        <section class="panel">${head('Subjects', btn('subjects-open', 'Edit', { cls: 'sm' }))}${subjects.length ? subjects.map(x => subjectRow(s, x, a.by[x.id] || 0)) : empty('No subjects', 'Add one to start tracking.')}</section>
        <section class="panel">${head('Timeline', sub(a.first !== null ? `${clockHM(a.first)} – ${clockHM(a.last)}` : 'nothing yet'))}${timelineStrip(s, key, now)}</section>
      </div></div>
    <div class="grid two">
      <section class="panel">${head('To-do', btn('go', 'Open', { cls: 'sm', data: { tab: 'plan', mode: 'todo' } }))}${todos.length ? html`${todos.slice(0, 6).map(t => todoRow(s, t))}${todos.length > 6 ? html`<p class="mute small">+${todos.length - 6} more</p>` : ''}` : empty('Nothing planned', 'Add what you want to finish today.')}</section>
      <section class="panel">${head('Countdowns', btn('ddays-open', 'Manage', { cls: 'sm' }))}${ddays.length ? ddays.map(d => html`<div class="dd" data-key="${d.id}"><span class="big num">${ddayLabel(d, key)}</span><div class="grow"><b>${d.name}</b><small>${fmtKey(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}</small></div></div>`) : empty('No countdowns', 'Count down to an exam or a contest.')}</section></div>`;
  }
};
onAct({
  'toggle-subject': ({ sid }) => update(s => toggleSubject(s, sid, Date.now())),
  'todo-toggle': ({ id }) => {
    update(s => toggleTodo(s, id, Date.now()));
    if (getState().todos.find(t => t.id === id)?.done) playSound('blip');
  }
});
