/* Haptics.
   iPhone: Safari has no vibration API and, since iOS 26.5, ignores scripted switch toggles. The one thing that
   still plays a haptic is a real touch: a tap on a <label> wired to a native <input switch>, or a drag that starts on a switch (dragHaptics.js). So every button gets a
   transparent label; the tap is forwarded natively and bubbles to the button as usual. (Technique: ios-haptics, MIT.)
   Android: navigator.vibrate. iPad has no haptic motor, so it gets soft tap sounds instead (see sound.js). */
import { getState } from './store.js';

const TARGETS = 'button:not([data-no-haptic])';
const PATTERNS = { tick: 8, light: 8, medium: 16, success: [12, 60, 18], warning: [25, 50, 25], alarm: [300, 150, 300] };
export const isIOS = () => CSS.supports('-webkit-touch-callout', 'none');
export const isIPad = () => isIOS() && (/iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
export const isIPhone = () => isIOS() && !isIPad();

function attach(button) {
  if (button.querySelector(':scope > [data-hx]')) return;
  const label = document.createElement('label'), input = document.createElement('input');
  label.setAttribute('data-hx', '');
  label.setAttribute('aria-hidden', 'true');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  /* The label re-sends the click to the switch; that copy must not reach app handlers a second time. */
  input.addEventListener('click', e => e.stopPropagation());
  input.addEventListener('change', e => e.stopPropagation());
  label.append(input);
  button.append(label);
}
function decorate(root) {
  if (root.matches?.(TARGETS)) attach(root);
  root.querySelectorAll?.(TARGETS).forEach(attach);
}
export function initHaptics() {
  if (!isIOS()) return;
  decorate(document.body);
  new MutationObserver(records => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1 && !n.hasAttribute('data-hx')) decorate(n);
  }).observe(document.body, { childList: true, subtree: true });
}
/* Vibration for devices that support it. Alarms follow their own "vibrate" setting. */
export function buzz(kind = 'light') {
  const { haptics, sounds } = getState().settings;
  if (!navigator.vibrate || !(kind === 'alarm' ? sounds.vibrate : haptics)) return;
  navigator.vibrate(PATTERNS[kind]);
}
export const stopBuzz = () => { if (navigator.vibrate) navigator.vibrate(0); };
