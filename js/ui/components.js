/* Reusable controls. No <select> or <input type=range>: neither can give a haptic, chips and steppers can. */
import { html } from '../lib/html.js';
import { activeSubjects, subjectOf } from '../core/sessions.js';
import { icon } from './icons.js';

export const btn = (act, label, { cls = '', ic, data = {}, aria, disabled, buzz } = {}) =>
  html`<button type="button" class="btn ${cls}" data-act="${act}" ${attrs(data)} ${buzz ? html`data-buzz="${buzz}"` : ''} ${aria ? html`aria-label="${aria}"` : ''} ${disabled ? html`disabled` : ''}>${ic ? icon(ic) : ''}${label ? html`<span>${label}</span>` : ''}</button>`;
export const iconBtn = (act, ic, aria, { cls = '', data = {}, disabled } = {}) =>
  html`<button type="button" class="ibtn ${cls}" data-act="${act}" ${attrs(data)} aria-label="${aria}" ${disabled ? html`disabled` : ''}>${icon(ic)}</button>`;
export function attrs(data) {
  return Object.entries(data).map(([k, v]) => html`data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${v}" `);
}
export const seg = (act, options, value, { data = {}, label = '' } = {}) => html`<div class="seg" role="group" aria-label="${label}">${options.map(([v, text]) =>
  html`<button type="button" class="${v === value ? 'on' : ''}" data-act="${act}" ${attrs({ ...data, value: JSON.stringify(v) })} aria-pressed="${v === value ? 'true' : 'false'}">${text}</button>`)}</div>`;
export const toggle = (id, checked, label, { change = 'toggle-path', data = {}, small = '' } = {}) =>
  html`<label class="li" for="${id}"><span class="lt">${label}${small ? html`<small>${small}</small>` : ''}</span><input class="switch" type="checkbox" switch id="${id}" data-change="${change}" ${attrs(data)} ${checked ? html`checked` : ''}></label>`;
export const stepper = (path, value, text, { step = 1, min = 0, max = 999, label, disabled } = {}) => {
  const data = { path, step, min, max };
  return html`<div class="stepper" role="group" aria-label="${label}">
    <button type="button" data-act="step" ${attrs({ ...data, dir: -1 })} aria-label="Less: ${label}" ${disabled || value <= min ? html`disabled` : ''}>${icon('minus')}</button>
    <output class="num">${text}</output>
    <button type="button" data-act="step" ${attrs({ ...data, dir: 1 })} aria-label="More: ${label}" ${disabled || value >= max ? html`disabled` : ''}>${icon('plus')}</button></div>`;
};
export function subjectChips(s, act, selected, { none = 'None', disabled, data = {} } = {}) {
  const current = subjectOf(s, selected), list = current?.archived ? [...activeSubjects(s), current] : activeSubjects(s);
  const chip = (id, name, color) => html`<button type="button" class="chip ${id === selected ? 'on' : ''}" data-act="${act}" ${attrs({ ...data, sid: id })} aria-pressed="${id === selected ? 'true' : 'false'}" ${disabled ? html`disabled` : ''}>${color ? html`<i class="dot" style="background:${color}"></i>` : ''}<span>${name}</span></button>`;
  return html`<div class="chips" data-noswipe>${none ? chip('', none) : ''}${list.map(x => chip(x.id, x.name, x.color))}</div>`;
}
export const empty = (title, body = '') => html`<div class="empty">${title ? html`<b>${title}</b>` : ''}${body}</div>`;
export const head = (title, right = '') => html`<div class="ph"><h2>${title}</h2>${right}</div>`;
export const sub = text => html`<span class="sub">${text}</span>`;
export const dateNav = (act, label, isToday) => html`<div class="datenav">${iconBtn(act, 'left', 'Previous', { data: { dir: -1 } })}
  <button type="button" class="lbl" data-act="${act}" data-dir="0" aria-label="${label}, go to today">${label}${isToday ? '' : html`<small>Back to today</small>`}</button>${iconBtn(act, 'right', 'Next', { data: { dir: 1 } })}</div>`;
