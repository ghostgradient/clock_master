/* Maths for the picker wheel. Positions are in rows and may be fractional; every column loops. */
export const STEP_DEG = 20;
const COAST_TAU = .32, SETTLE_TAU = .075, COAST_FROM = 2, MAX_COAST = 60;

export const wrap = (i, n) => ((i % n) + n) % n;
/* The closest position to `from` that shows `value` */
export function nearestTurn(value, from, n) {
  const delta = wrap(value - from, n);
  return from + (delta > n / 2 ? delta - n : delta);
}
/* Where a wheel released at `p` with `v` rows per second comes to rest, and how slowly it gets there */
export function release(p, v) {
  if (Math.abs(v) < COAST_FROM) return { target: Math.round(p), tau: SETTLE_TAU };
  const run = Math.max(-MAX_COAST, Math.min(MAX_COAST, v * COAST_TAU));
  return { target: Math.round(p + run), tau: COAST_TAU };
}
export const coastAt = (from, target, tau, seconds) => target - (target - from) * Math.exp(-seconds / tau);
/* Rows between the centre line and a tap `dy` px away on a wheel of this radius */
export function rowsFromTap(dy, radius) { return Math.round(Math.asin(Math.max(-1, Math.min(1, dy / radius))) * 180 / Math.PI / STEP_DEG); }
/* Speed in rows per second from recent { t, p } samples */
export function speed(samples, now, span = 90) {
  const recent = samples.filter(s => now - s.t <= span), a = recent[0], b = recent.at(-1);
  return recent.length < 2 || b.t === a.t ? 0 : (b.p - a.p) / (b.t - a.t) * 1000;
}
