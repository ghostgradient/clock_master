/* One delegated registry for every control: <button data-act="name"> and <input data-change="name">.
   Click handlers run one task later so the browser can finish the tap (and its haptic) before the DOM changes. */
import { buzz } from '../services/haptics.js';
import { tapSound, unlockAudio } from '../services/sound.js';

const clicks = new Map(), changes = new Map(), inputs = new Map();
export const onAct = map => Object.entries(map).forEach(([k, fn]) => clicks.set(k, fn));
export const onChange = map => Object.entries(map).forEach(([k, fn]) => changes.set(k, fn));
export const onInput = map => Object.entries(map).forEach(([k, fn]) => inputs.set(k, fn));

/* A second quick tap usually lands on the row that moved up into the deleted one's place, or on the button that
   replaced the first (Start turns into Stop) */
const DESTRUCTIVE = /-(del|remove)$|^confirm-yes$/, ONCE = /^(timer-(start|preset|recent)|missed-add|alarm-save)$/, REPEAT_MS = 400;
function guardKey({ act, move, dur }) {
  if (act === 'cycle-start' || act === 'cycle-stop') return 'cycle';
  if (act === 'sw' && (move === 'start' || move === 'stop')) return 'sw';
  if (ONCE.test(act)) return `${act}:${dur || ''}`;
  return DESTRUCTIVE.test(act) || move === 'cancel' ? `${act}:${move || ''}` : '';
}
const lastTap = new Map();
function isRepeat(data) {
  const key = guardKey(data);
  if (!key) return false;
  const now = performance.now(), repeat = now - (lastTap.get(key) ?? -Infinity) < REPEAT_MS;
  if (!repeat) lastTap.set(key, now);
  return repeat;
}
function feedback(el) { buzz(el.dataset.buzz || 'light'); tapSound(el.dataset.buzz === 'medium' ? .75 : 1); }
function handleClick(e) {
  const el = e.target.closest?.('[data-act]');
  if (!el || el.disabled) return;
  const fn = clicks.get(el.dataset.act);
  if (!fn || isRepeat(el.dataset)) return;
  unlockAudio();
  feedback(el);
  const data = { ...el.dataset }, point = { x: e.clientX, y: e.clientY };
  setTimeout(() => fn(data, point), 0);
}
function handleField(map, e) {
  const el = e.target, name = el.dataset?.[map === changes ? 'change' : 'input'], fn = name && map.get(name);
  if (!fn) return;
  if (el.type === 'checkbox') feedback(el);
  const value = el.type === 'checkbox' ? el.checked : el.type === 'file' ? el.files[0] : el.value, data = { ...el.dataset };
  if (el.type === 'file') el.value = '';
  setTimeout(() => fn(value, data, el), 0);
}
export function initActions() {
  document.addEventListener('click', handleClick);
  document.addEventListener('change', e => handleField(changes, e));
  document.addEventListener('input', e => handleField(inputs, e));
  document.addEventListener('keydown', e => {
    const enter = e.key === 'Enter' && !e.isComposing && e.target.dataset?.enter;
    if (enter && clicks.has(enter)) { e.preventDefault(); clicks.get(enter)({ ...e.target.dataset }, { x: 0, y: 0 }); }
  });
}
