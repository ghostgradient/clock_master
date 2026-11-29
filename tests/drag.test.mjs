import test from 'node:test';
import assert from 'node:assert/strict';
import { ARM_MS, beginDrag, moveDrag, requestTick, tickOnRelease } from '../js/core/dragTick.js';
import { coastAt, nearestTurn, release, rowsFromTap, speed, wrap } from '../js/core/wheel.js';

/* WebKit's rule: thumb left while off; it flips when the finger is past the middle on the other side */
function finger(on) {
  let side = 0, state = on, ticks = 0;
  return { step(s) { side = s || side; const left = side === 1; if (side && left === state) { state = !state; ticks++; } return ticks; } };
}
for (const on of [false, true]) test(`each request flips the switch exactly once (starting ${on ? 'on' : 'off'})`, () => {
  const f = finger(on);
  let d = beginDrag(0, on), t = ARM_MS, ticks = 0;
  for (let i = 0; i < 5; i++) { const s = moveDrag(d, t += 16); d = s.drag; ticks = f.step(s.side); }
  assert.equal(ticks, 0, 'parking plays nothing');
  for (let n = 1; n <= 6; n++) {
    d = requestTick(d);
    for (let i = 0; i < 4; i++) { const s = moveDrag(d, t += 16); d = s.drag; ticks = f.step(s.side); }
    assert.equal(ticks, n);
  }
});
test('ticks wait until WebKit follows the touch, and rapid requests merge', () => {
  let d = requestTick(requestTick(beginDrag(0, false)));
  const early = moveDrag(d, ARM_MS - 1);
  assert.equal(early.side, 0);
  assert.equal(tickOnRelease(early.drag), true);
  const armed = moveDrag(early.drag, ARM_MS);
  assert.equal(armed.side, -1);
  assert.equal(tickOnRelease(armed.drag), false);
  d = requestTick(armed.drag);
  assert.equal(moveDrag(d, ARM_MS + 8).side, 0, 'too soon after the last one');
});
test('wheel wraps, takes the short way round and lands on whole rows', () => {
  assert.deepEqual([wrap(-1, 60), wrap(60, 60), wrap(5, 60)], [59, 0, 5]);
  assert.deepEqual([nearestTurn(59, 0, 60), nearestTurn(1, 59, 60), nearestTurn(0, 120, 60)], [-1, 61, 120]);
  assert.deepEqual(release(4.4, 0), { target: 4, tau: .075 });
  assert.ok(Number.isInteger(release(4.4, 20).target) && release(4.4, 20).target > 9);
  assert.equal(release(0, 1e6).target, 60);
  assert.equal(coastAt(2, 8, .3, 0), 2);
  assert.ok(Math.abs(coastAt(2, 8, .3, 5) - 8) < .001);
  assert.deepEqual([rowsFromTap(0, 104), rowsFromTap(36, 104), rowsFromTap(-36, 104), rowsFromTap(999, 104)], [0, 1, -1, 5]);
});
test('speed ignores old samples', () => {
  assert.equal(speed([{ t: 0, p: 0 }, { t: 50, p: 1 }], 60), 20);
  assert.equal(speed([{ t: 0, p: 0 }, { t: 50, p: 1 }], 400), 0);
  assert.equal(speed([{ t: 0, p: 0 }], 0), 0);
});
