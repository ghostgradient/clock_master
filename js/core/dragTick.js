/* Plans haptic ticks for one finger drag on iPhone (see js/services/dragHaptics.js).
   WebKit follows a touch that starts on a native switch and plays a haptic whenever the finger crosses the
   middle of the switch. Moving the switch to the other side of the finger makes the next movement cross it.
   side: -1 puts the switch left of the finger, 1 right of it, 0 leaves it alone. */
export const ARM_MS = 250;      /* WebKit starts following 200 ms after touchstart */
const GAP_MS = 28, GAP_MOVES = 2;

/* An unchecked switch has its thumb on the left, so the finger must be on its right to flip it. */
const flipSide = on => on ? 1 : -1;
export const beginDrag = (now, on) => ({ on, armedAt: now + ARM_MS, pending: false, parked: false, played: 0, moves: GAP_MOVES, last: -Infinity });
export const requestTick = d => ({ ...d, pending: true });
/* Call once per finger movement, after the app has had its chance to request a tick. */
export function moveDrag(d, now) {
  const next = { ...d, moves: d.moves + 1 };
  if (now < d.armedAt) return { drag: next, side: 0 };
  if (d.pending && next.moves >= GAP_MOVES && now - d.last >= GAP_MS) {
    return { drag: { ...next, on: !d.on, pending: false, parked: true, played: d.played + 1, moves: 0, last: now }, side: flipSide(d.on) };
  }
  return d.parked ? { drag: next, side: 0 } : { drag: { ...next, parked: true }, side: -flipSide(d.on) };
}
/* A flick can end before WebKit is ready. Its waiting tick then plays as the release of a normal tap. */
export const tickOnRelease = d => d.pending && d.played === 0;
