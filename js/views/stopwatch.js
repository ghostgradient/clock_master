import { $, $$ } from '../lib/dom.js';
import { html } from '../lib/html.js';
import { MIN, swFmt } from '../lib/time.js';
import { lapTotal, swAction, swElapsed } from '../core/timers.js';
import { getState, update } from '../services/store.js';
import { onAct } from '../ui/actions.js';
import { stopwatchFace } from '../ui/charts.js';
import { btn, empty, head, seg, sub } from '../ui/components.js';

let frame = 0;
export function renderStopwatch(s, now) {
  const w = s.sw, { laps } = w, run = w.state === 'run', total = lapTotal(w), max = Math.max(1, ...laps), many = laps.length > 1, best = many ? laps.indexOf(Math.min(...laps)) : -1, worst = many ? laps.indexOf(Math.max(...laps)) : -1;
  const tone = i => i === best ? 'best' : i === worst ? 'worst' : '';
  return html`<div class="grid two"><section class="panel">${head('Stopwatch', seg('set', [['digital', 'Digital'], ['analog', 'Analog']], s.settings.swMode, { data: { path: 'settings.swMode' }, label: 'Face' }))}
      <div class="sw-face" data-key="face-${s.settings.swMode}" data-preserve>${s.settings.swMode === 'analog' ? stopwatchFace() : html`<div class="sw-digits num" data-sw>${swFmt(swElapsed(w, now))}</div>`}</div>
      <div class="timer-go">${run ? btn('sw', 'Lap', { cls: 'round', data: { move: 'lap' } }) : btn('sw', 'Reset', { cls: 'round', data: { move: 'reset' }, disabled: w.state === 'idle' })}${run ? btn('sw', 'Stop', { cls: 'round stop', data: { move: 'stop' }, buzz: 'medium' }) : btn('sw', w.state === 'pause' ? 'Resume' : 'Start', { cls: 'round go', data: { move: 'start' }, buzz: 'medium' })}</div></section>
    <section class="panel">${head('Laps', laps.length ? sub(`avg ${swFmt(total / laps.length)}`) : '')}${laps.length ? html`<div class="lapbars" aria-hidden="true">${laps.slice(-40).map((l, j) => { const i = Math.max(0, laps.length - 40) + j; return html`<i class="${tone(i)}" style="height:${(l / max * 100).toFixed(1)}%"></i>`; })}</div>` : ''}
      ${w.state !== 'idle' ? html`<div class="lap num"><span>Lap ${laps.length + 1}</span><span data-swlap>${swFmt(swElapsed(w, now) - total)}</span></div>` : ''}${laps.map((l, i) => html`<div class="lap num ${tone(i)}"><span>Lap ${i + 1}</span><span>${swFmt(l)}</span></div>`).reverse()}${laps.length ? '' : empty('', 'Tap Lap while running to time each problem.')}</section></div>`;
}
function paint(el) {
  const w = getState().sw, e = swElapsed(w, Date.now()), lap = e - lapTotal(w);
  $$('[data-sw]', el).forEach(n => { n.textContent = swFmt(e); });
  const current = $('[data-swlap]', el), turn = (name, deg) => { const h = $(`[data-hand=${name}]`, el); if (h) h.style.transform = `rotate(${deg % 360}deg)`; };
  if (current) current.textContent = swFmt(lap);
  turn('sec', e / MIN * 360);
  turn('lap', lap / MIN * 360);
  turn('min', e / (30 * MIN) * 360);
  const hand = $('[data-hand=lap]', el);
  if (hand) hand.style.display = w.laps.length ? '' : 'none';
}
export function mountStopwatch(el) {
  cancelAnimationFrame(frame);
  const loop = () => {
    paint(el);
    const { sw, settings } = getState();
    if (sw.state === 'run' && settings.timerMode === 'stopwatch' && el.classList.contains('active') && !document.hidden) frame = requestAnimationFrame(loop);
  };
  loop();
}
onAct({ sw: ({ move }) => update(s => swAction(s, move, Date.now())) });
