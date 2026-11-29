/* Haptic ticks while a finger drags: the time wheel, the slider, the stopwatch face and the dock.
   Android vibrates. iPhone has one web route: an invisible native switch covers the surface, the touch starts on
   it, and the switch is moved from side to side under the finger (planned in js/core/dragTick.js). It relies on
   CheckboxInputType pointer tracking in WebKit, which needs no click. Nothing can tick after the finger lifts.
   Approach adapted from haptick and vibration (both MIT). */
import { ARM_MS, beginDrag, moveDrag, requestTick, tickOnRelease } from '../core/dragTick.js';
import { buzz, isIPhone } from './haptics.js';

const PARK = 1e4, SLOP = 6, MIN_GAP = 28, CLICK_AFTER_TOUCH = 700;
const ANDROID = () => {
  let last = -Infinity;
  return { tick() { const now = performance.now(); if (now - last < MIN_GAP) return; last = now; buzz('tick'); } };
};

function createSwitch(surface) {
  const cover = document.createElement('div'), input = document.createElement('input');
  cover.className = 'hx-drag';
  cover.setAttribute('data-hx', '');
  cover.setAttribute('aria-hidden', 'true');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  ['change', 'input'].forEach(type => input.addEventListener(type, e => e.stopPropagation()));
  cover.append(input);
  surface.append(cover);
  return input;
}
function place(input, side) {
  if (!side) return;
  input.style.transform = `translateX(${side * PARK}px)`;
  void input.offsetWidth; /* WebKit reads the new position as soon as listeners return */
}
/* onTap(x, y): the surface handles taps itself, so a tap gets its own tick. Without it taps stay silent. */
export function dragHaptics(surface, { onTap } = {}) {
  if (!isIPhone()) return ANDROID();
  const input = createSwitch(surface);
  let drag = null, touch = null, restore = 0, lastTouch = -Infinity;

  /* Unrendering the switch makes WebKit drop the touch without a closing click or tick. It returns once the
     200 ms hold timer has certainly fired. */
  const drop = startedAt => {
    input.style.display = 'none';
    void input.offsetWidth;
    clearTimeout(restore);
    restore = setTimeout(() => { input.style.display = input.style.transform = ''; }, Math.max(0, startedAt + ARM_MS + 50 - performance.now()));
  };
  /* A click with no touch behind it comes from a mouse or an assistive tool */
  input.addEventListener('click', e => {
    e.stopPropagation();
    if (onTap && performance.now() - lastTouch > CLICK_AFTER_TOUCH) onTap(e.clientX, e.clientY);
  });
  input.addEventListener('touchstart', e => {
    lastTouch = performance.now();
    if (e.targetTouches.length !== 1) return;
    const { identifier, clientX: x, clientY: y } = e.changedTouches[0], now = performance.now();
    drag = beginDrag(now, input.checked);
    touch = { identifier, x, y, now, moved: false };
  }, { passive: true });
  input.addEventListener('touchmove', e => {
    const t = drag && [...e.changedTouches].find(c => c.identifier === touch.identifier);
    if (!t) return;
    if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > SLOP) touch = { ...touch, moved: true };
    const step = moveDrag(drag, performance.now());
    drag = step.drag;
    place(input, step.side);
  }, { passive: true });
  const end = e => {
    if (!drag || [...e.touches].some(t => t.identifier === touch.identifier)) return;
    const d = drag, { now, moved, x, y } = touch, tapped = e.type === 'touchend' && !moved && !!onTap;
    drag = touch = null;
    lastTouch = performance.now();
    if (tapped || (e.type === 'touchend' && tickOnRelease(d))) setTimeout(() => { input.style.transform = ''; }, 0);
    else drop(now);
    if (tapped) setTimeout(() => onTap(x, y), 0);
  };
  input.addEventListener('touchend', end);
  input.addEventListener('touchcancel', end);
  return { tick() { if (drag) drag = requestTick(drag); } };
}
