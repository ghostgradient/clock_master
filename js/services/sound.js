import { clamp } from '../lib/time.js';
import { SOUNDS } from './tones.js';
import { getState } from './store.js';
import { customBytes } from './customSounds.js';
import { buzz, isIPad, stopBuzz } from './haptics.js';

const RING_LIMIT = 60000, RING_GAP = 700, RING_MIN = 1400, CUSTOM_SECONDS = 6, TAP_LEVEL = .05, CLICK_GAP = 28;
let ctx = null, master = null, playing = null, turn = 0, decoded = { id: '', buffer: null }, ringTimer = 0, ringStop = 0;
const settings = () => getState().settings.sounds;

/* 'ambient' mixes with music and respects the silent switch; alerts switch to 'playback' so they are heard. */
function setSession(type) { if (navigator.audioSession) navigator.audioSession.type = type; }
export function unlockAudio() {
  if (!ctx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    setSession('ambient');
    ctx = new Ctor();
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  master.gain.value = clamp(settings().volume, 0, 1);
  if (ctx.state !== 'running') ctx.resume().catch(() => { /* resumes on the next tap */ });
  return ctx;
}
export function soundName(id) {
  if (!id) return 'Default';
  return (getState().settings.customSounds.find(c => c.id === id) || SOUNDS.find(s => s.id === id) || SOUNDS[0]).name;
}
export const decodeSound = bytes => unlockAudio().decodeAudioData(bytes);
async function customBuffer(id) {
  if (decoded.id !== id) {
    const bytes = await customBytes(id);
    if (!bytes) return null;
    decoded = { id, buffer: await decodeSound(bytes) };
  }
  return decoded.buffer;
}
/* Played through the audio context the first tap unlocked. A file that is missing or broken falls back to the chime. */
async function playCustom(id) {
  const mine = ++turn, buffer = await customBuffer(id).catch(error => { console.warn('Custom sound could not play', error); return null; });
  if (mine !== turn) return;
  if (!buffer) { playTone(SOUNDS[0]); return; }
  stopCustom();
  playing = ctx.createBufferSource();
  playing.buffer = buffer;
  playing.connect(master);
  playing.start();
}
function stopCustom() { if (playing) { playing.stop(); playing.disconnect(); } playing = null; }
function playTone(tone) {
  if (!unlockAudio()) return 0;
  tone.play({ ctx, out: master }, ctx.currentTime + .02);
  return tone.d;
}
/* Returns the tone length in seconds (0 when silent) */
export function playSound(id) {
  if (!settings().on || !id || id === 'none') return 0;
  if (id.startsWith('custom:')) {
    if (!unlockAudio()) return 0;
    playCustom(id).catch(error => console.warn(error));
    return CUSTOM_SECONDS;
  }
  return playTone(SOUNDS.find(s => s.id === id) || SOUNDS[0]);
}
export function stopPreview() { turn++; stopCustom(); }
export function startRinging(id) {
  stopRinging();
  setSession('playback');
  const play = () => { buzz('alarm'); return playSound(id || settings().timer); };
  const seconds = play();
  if (!settings().repeat) return;
  ringTimer = setInterval(play, Math.max(RING_MIN, seconds * 1000 + RING_GAP));
  ringStop = setTimeout(stopRinging, RING_LIMIT);
}
export function stopRinging() {
  clearInterval(ringTimer);
  clearTimeout(ringStop);
  if (ringTimer) stopBuzz();
  ringTimer = 0;
  stopPreview();
  setSession('ambient');
}
/* Soft tick that stands in for haptics on iPad (no haptic motor) */
export const tapSoundsOn = () => { const { tapSounds } = getState().settings; return tapSounds ?? isIPad(); };
export function tapSound(pitch = 1) { if (tapSoundsOn()) click(pitch); }
/* Picker clicks: also heard while the wheel coasts, when an iPhone cannot play haptics */
let lastClick = 0;
export function wheelClick() {
  const now = performance.now();
  if (!getState().settings.wheelClicks || now - lastClick < CLICK_GAP) return;
  lastClick = now;
  click(1.15);
}
function click(pitch) {
  if (!unlockAudio() || ctx.state !== 'running') return;
  const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(1500 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(420 * pitch, t + .022);
  gain.gain.setValueAtTime(TAP_LEVEL, t);
  gain.gain.exponentialRampToValueAtTime(.0001, t + .028);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + .03);
}
