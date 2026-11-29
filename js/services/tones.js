/* Synthesised alert tones. Each play() receives { ctx, out } and a start time. */
function voice({ ctx: a, out }, t, { f, dur, type = 'sine', peak = .3, to, curve = 'exp', detune = 0 }) {
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + (curve === 'pad' ? dur * .35 : .012));
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + .05);
}
function bell({ ctx: a, out }, t, f, dur, peak = .3) {
  const car = a.createOscillator(), mod = a.createOscillator(), mg = a.createGain(), g = a.createGain();
  car.frequency.value = f; mod.frequency.value = f * 2.41;
  mg.gain.setValueAtTime(f * 3.2, t); mg.gain.exponentialRampToValueAtTime(1, t + dur * .7);
  mod.connect(mg); mg.connect(car.frequency);
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + .008);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  car.connect(g); g.connect(out);
  mod.start(t); car.start(t); mod.stop(t + dur); car.stop(t + dur + .05);
}
const N = { C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568, A6: 1760, C4: 261.63, E4: 329.63, G4: 392, A4: 440 };
export const SOUNDS = [
  { id: 'chime', name: 'Chime', d: 1.3, play: (a, t) => [N.A5, N.D6, N.G6].forEach((f, i) => bell(a, t + i * .17, f, 1.1)) },
  { id: 'radar', name: 'Radar', d: 2.2, play: (a, t) => { for (let i = 0; i < 6; i++) voice(a, t + i * .32, { f: N.C6, dur: .28, type: 'triangle', peak: .12 + i * .035 }); voice(a, t, { f: 180, to: 320, dur: 1.9, type: 'sine', peak: .1 }); } },
  { id: 'beacon', name: 'Beacon', d: 1.8, play: (a, t) => { for (let i = 0; i < 4; i++) { voice(a, t + i * .42, { f: i % 2 ? N.E6 : N.A5, dur: .3, type: 'sine', peak: .3 }); voice(a, t + i * .42, { f: i % 2 ? N.E5 : N.A4, dur: .32, type: 'sine', peak: .14 }); } } },
  { id: 'marimba', name: 'Marimba', d: 1.4, play: (a, t) => [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => { voice(a, t + i * .13, { f, dur: .5, type: 'triangle', peak: .3 }); voice(a, t + i * .13, { f: f * 4, dur: .12, type: 'sine', peak: .08 }); }) },
  { id: 'bells', name: 'Bells', d: 2.6, play: (a, t) => { bell(a, t, N.G5, 2.4, .32); bell(a, t + .55, N.C6, 2, .26); bell(a, t + 1.2, N.E6, 1.6, .2); } },
  { id: 'harp', name: 'Harp', d: 1.7, play: (a, t) => [N.C5, N.E5, N.G5, N.C6, N.E6, N.G6].forEach((f, i) => voice(a, t + i * .075, { f, dur: 1.1 - i * .08, type: 'triangle', peak: .24 })) },
  { id: 'ripple', name: 'Ripple', d: 1.9, play: (a, t) => { voice(a, t, { f: N.G5, to: N.E6, dur: .9, type: 'sine', peak: .26, curve: 'pad' }); voice(a, t + .7, { f: N.E6, to: N.G5, dur: 1, type: 'sine', peak: .2, curve: 'pad' }); voice(a, t + .2, { f: N.C5, dur: 1.4, type: 'sine', peak: .1, curve: 'pad' }); } },
  { id: 'sonar', name: 'Sonar', d: 2.4, play: (a, t) => { for (let i = 0; i < 3; i++) { voice(a, t + i * .8, { f: 660, to: 300, dur: .7, type: 'sine', peak: .28 }); voice(a, t + i * .8 + .02, { f: 330, to: 150, dur: 1.1, type: 'sine', peak: .12 }); } } },
  { id: 'digital', name: 'Digital', d: 1.6, play: (a, t) => { for (let i = 0; i < 6; i++) voice(a, t + i * .22, { f: 1000, dur: .11, type: 'square', peak: .28 }); } },
  { id: 'ascend', name: 'Ascend', d: 1.5, play: (a, t) => [N.C5, N.E5, N.G5, N.B5, N.E6].forEach((f, i) => voice(a, t + i * .14, { f, dur: .8, type: 'sine', peak: .26 })) },
  { id: 'blip', name: 'Blip', d: .35, play: (a, t) => { voice(a, t, { f: N.G5, dur: .1, type: 'sine', peak: .26 }); voice(a, t + .09, { f: N.C6, dur: .18, type: 'sine', peak: .18 }); } },
  { id: 'none', name: 'Silent', d: 0, play: () => { } }
];
