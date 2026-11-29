/* Dock: tap a tab, or press and slide the glass lens across them like the iOS tab bar */
import { $, $$ } from '../lib/dom.js';
import { clamp } from '../lib/time.js';
import { dragHaptics } from '../services/dragHaptics.js';
import { tapSound, unlockAudio } from '../services/sound.js';
import { currentTab, moveIndicator, placeLens, showTab } from './shell.js';
import { finishSwipe } from './swipe.js';

const SLOP = 6, CLICK_AFTER_SLIDE = 400;
export function initDock() {
  const bar = $('.tabbar');
  let press = null, slidAt = -Infinity;
  const tabs = () => $$('.tab', bar);
  const nearest = (x, y) => tabs().reduce((best, el) => {
    const b = el.getBoundingClientRect(), d = Math.hypot(x - (b.left + b.right) / 2, y - (b.top + b.bottom) / 2);
    return d < best.d ? { el, d } : best;
  }, { el: null, d: Infinity }).el;
  const haptic = dragHaptics(bar, { onTap: (x, y) => nearest(x, y).click() });

  function mark(tab) { tabs().forEach(t => t.classList.toggle('hot', t === tab)); }
  function follow(x, y) {
    const all = tabs(), first = all[0], last = all.at(-1), box = bar.getBoundingClientRect();
    const left = clamp(x - box.left - first.offsetWidth / 2, first.offsetLeft, last.offsetLeft), top = clamp(y - box.top - first.offsetHeight / 2, first.offsetTop, last.offsetTop);
    placeLens(left, top);
    const tab = nearest(x, y);
    if (tab === press.hot) return;
    press = { ...press, hot: tab };
    mark(tab);
    haptic.tick();
    tapSound(1.1);
  }
  function reset() { press = null; bar.classList.remove('pressed', 'sliding'); mark(null); }
  bar.addEventListener('pointerdown', e => {
    if (press || (e.pointerType === 'mouse' && e.button)) return;
    slidAt = -Infinity;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, hot: $('.tab.active', bar), sliding: false };
    bar.classList.add('pressed');
  });
  bar.addEventListener('pointermove', e => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.sliding) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < SLOP) return;
      press = { ...press, sliding: true };
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('sliding');
      unlockAudio();
    }
    follow(e.clientX, e.clientY);
  });
  const end = e => {
    if (!press || e.pointerId !== press.id) return;
    const { sliding, hot } = press, id = hot?.dataset.tab;
    reset();
    if (!sliding) return;
    slidAt = performance.now();
    if (e.type === 'pointerup' && id !== currentTab()) { finishSwipe(); showTab(id); }
    else moveIndicator();
  };
  /* On window: a press that leaves the dock before the slide starts must still end */
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  /* Drops only the click that closes a slide; keyboard and VoiceOver clicks come later */
  bar.addEventListener('click', e => { if (e.isTrusted && performance.now() - slidAt < CLICK_AFTER_SLIDE) { e.stopPropagation(); e.preventDefault(); } }, true);
}
