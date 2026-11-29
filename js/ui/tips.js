/* Tooltips for chart marks: hover on desktop, tap on touch */
import { $ } from '../lib/dom.js';
import { clamp } from '../lib/time.js';

const TAP_MS = 2200;
let timer = 0;
export function initTips() {
  const tip = $('#tip');
  const hide = () => tip.classList.remove('on');
  const show = e => {
    const mark = e.target.closest?.('[data-tip]');
    clearTimeout(timer);
    if (!mark) { hide(); return; }
    tip.textContent = mark.dataset.tip;
    tip.classList.add('on');
    tip.style.left = `${clamp(e.clientX - tip.offsetWidth / 2, 8, Math.max(8, innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, e.clientY - 46)}px`;
    if (e.type === 'click') timer = setTimeout(hide, TAP_MS);
  };
  document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') show(e); });
  document.addEventListener('click', show);
  document.addEventListener('scroll', hide, { capture: true, passive: true });
}
