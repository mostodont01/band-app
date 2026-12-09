import { describe, expect, it } from 'vitest';
import { ClockSync } from './clock';

describe('ClockSync', () => {
  it('finds the offset and ignores slow, asymmetric samples', () => {
    const c = new ClockSync();
    const trueOffset = 5_000;
    // [send delay, return delay] in ms; the slow ones are Wi-Fi hiccups.
    const trips = [[2, 2], [3, 3], [80, 5], [2, 3], [5, 120], [3, 2], [2, 2], [60, 60]];
    let t = 0;
    for (const [up, down] of trips) {
      t += 100;
      c.addSample(t, t + up + trueOffset, t + up + down);
    }
    expect(Math.abs(c.offset - trueOffset)).toBeLessThan(1);
    expect(c.bestRtt).toBe(4);
  });
});
