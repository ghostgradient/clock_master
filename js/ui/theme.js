import { $, reducedMotion } from '../lib/dom.js';
import { THEMES } from '../core/state.js';
import { getState, update } from '../services/store.js';

export function applyAppearance(s = getState()) {
  const root = document.documentElement, { theme, ga, haptics } = s.settings, info = THEMES.find(t => t.id === theme);
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  root.dataset.scheme = info.scheme;
  root.classList.toggle('no-haptics', !haptics);
  root.style.setProperty('--ga', ga.toFixed(2));
  root.style.setProperty('--gb', `${Math.round(10 + (1 - ga) * 26)}px`);
  $('meta[name=theme-color]').content = info.chrome;
}
export function setTheme(id, point) {
  const apply = () => { update(s => ({ ...s, settings: { ...s.settings, theme: id } })); applyAppearance(); };
  if (!document.startViewTransition || reducedMotion()) { apply(); return; }
  const x = point?.x || innerWidth - 40, y = point?.y || 40, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  let vt;
  try { vt = document.startViewTransition(apply); } catch (error) { console.warn(error); apply(); return; }
  root.classList.add('vt-theme');
  vt.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => { /* transition skipped */ });
  vt.finished.catch(() => { /* skipped */ }).finally(() => root.classList.remove('vt-theme'));
}
export function cycleTheme(point) {
  const i = THEMES.findIndex(t => t.id === getState().settings.theme), next = THEMES[(i + 1) % THEMES.length];
  setTheme(next.id, point);
  return next.name;
}
