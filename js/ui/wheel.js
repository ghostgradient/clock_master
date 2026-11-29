/* Looping time wheel. Driven by pointer events instead of native scrolling, because a scroll takes the touch away
   from the page and with it every haptic. */
import { $$, reducedMotion } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { STEP_DEG, coastAt, nearestTurn, release, rowsFromTap, speed, wrap } from '../core/wheel.js';
import { dragHaptics } from '../services/dragHaptics.js';

const ROW = 36, RADIUS = 104, SLOTS = 9, HALF = 4, SLOP = 6, REST = .004;
const KEYS = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };

/* columns: [{ id, size, unit, name }] */
export const wheelMarkup = (columns, values) => html`<div class="wheel" id="wheel" data-preserve data-noswipe>${columns.map(c =>
  html`<div class="wcol" data-unit="${c.id}" data-size="${c.size}" role="spinbutton" tabindex="0" aria-label="${c.name}" aria-valuemin="0" aria-valuemax="${c.size - 1}" aria-valuenow="${values[c.id]}"><div class="drum" aria-hidden="true">${Array.from({ length: SLOTS }, () => html`<div class="it"></div>`)}</div><span aria-hidden="true">${c.unit}</span></div>`)}</div>`;

function createColumn(el, value, onDetent) {
  const size = Number(el.dataset.size), slots = $$('.it', el);
  let pos = value, frame = 0, shown = value, motion = null;
  function paint() {
    const centre = Math.round(pos);
    slots.forEach((slot, k) => {
      const row = centre + k - HALF, off = row - pos, text = String(wrap(row, size));
      if (slot.textContent !== text) slot.textContent = text;
      slot.style.transform = `rotateX(${(-off * STEP_DEG).toFixed(2)}deg) translateZ(${RADIUS}px)`;
      slot.style.opacity = Math.abs(off) < .5 ? 1 : Math.max(0, .5 - Math.abs(off) * .1).toFixed(2);
    });
  }
  function moveTo(next) {
    pos = next;
    paint();
    const now = wrap(Math.round(pos), size);
    if (now === shown) return;
    shown = now;
    el.setAttribute('aria-valuenow', now);
    onDetent();
  }
  function stop() { cancelAnimationFrame(frame); const moving = !!motion; motion = null; return moving; }
  function run(target, tau) {
    stop();
    if (reducedMotion()) { moveTo(target); return; }
    motion = { from: pos, target, tau, t0: performance.now() };
    const step = now => {
      if (!motion || !el.isConnected) return;
      const next = coastAt(motion.from, target, tau, Math.max(0, now - motion.t0) / 1000);
      if (Math.abs(target - next) < REST) { motion = null; moveTo(target); return; }
      moveTo(next);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }
  paint();
  return {
    el, stop, moveTo, run,
    get pos() { return pos; }, get value() { return shown; }, get aim() { return motion ? motion.target : Math.round(pos); },
    set(v) { run(nearestTurn(v, pos, size), .12); }
  };
}
/* onDetent(values) runs each time a column passes a number. Returns { set(values) }. */
export function mountWheel(root, values, onDetent, onTick) {
  const read = () => Object.fromEntries(columns.map(c => [c.el.dataset.unit, c.value]));
  const haptic = dragHaptics(root, { onTap: () => { /* the tap itself is handled on pointerup */ } });
  let quiet = false, grab = null;
  const columns = $$('.wcol', root).map(el => createColumn(el, values[el.dataset.unit], () => {
    if (quiet) return;
    onDetent(read());
    haptic.tick();
    onTick();
  }));
  const columnAt = x => columns.reduce((best, c) => {
    const b = c.el.getBoundingClientRect(), d = Math.abs(x - (b.left + b.right) / 2);
    return d < best.d ? { c, d } : best;
  }, { c: columns[0], d: Infinity }).c;

  root.addEventListener('pointerdown', e => {
    if (grab || (e.pointerType === 'mouse' && e.button)) return;
    quiet = false;
    const col = columnAt(e.clientX), caught = col.stop();
    root.setPointerCapture(e.pointerId);
    grab = { id: e.pointerId, col, caught, y: e.clientY, pos: col.pos, moved: false, samples: [{ t: e.timeStamp, p: col.pos }] };
  });
  root.addEventListener('pointermove', e => {
    if (!grab || e.pointerId !== grab.id) return;
    const dy = e.clientY - grab.y;
    if (!grab.moved && Math.abs(dy) < SLOP) return;
    /* Start from the slop edge so the wheel does not jump */
    if (!grab.moved) grab = { ...grab, moved: true, y: grab.y + Math.sign(dy) * SLOP };
    const p = grab.pos - (e.clientY - grab.y) / ROW;
    grab = { ...grab, samples: [...grab.samples.slice(-7), { t: e.timeStamp, p }] };
    grab.col.moveTo(p);
  });
  const end = e => {
    if (!grab || e.pointerId !== grab.id) return;
    const { col, moved, caught, samples } = grab, box = root.getBoundingClientRect();
    grab = null;
    if (moved) { const { target, tau } = release(col.pos, e.type === 'pointerup' ? speed(samples, e.timeStamp) : 0); col.run(target, tau); }
    else col.run(Math.round(col.pos) + (caught || e.type !== 'pointerup' ? 0 : rowsFromTap(e.clientY - (box.top + box.bottom) / 2, RADIUS)), .1);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  let carry = 0;
  root.addEventListener('wheel', e => {
    e.preventDefault();
    quiet = false;
    carry += e.deltaMode ? e.deltaY * ROW : e.deltaY;
    const rows = Math.trunc(carry / ROW), col = columnAt(e.clientX);
    if (!rows) return;
    carry -= rows * ROW;
    col.run(col.aim + rows, .06);
  }, { passive: false });
  root.addEventListener('keydown', e => {
    const col = columns.find(c => c.el === e.target), by = KEYS[e.key];
    if (!col || !by) return;
    e.preventDefault();
    quiet = false;
    col.run(col.aim + by, .06);
  });
  return { set(next) { quiet = true; columns.forEach(c => c.set(next[c.el.dataset.unit])); } };
}
