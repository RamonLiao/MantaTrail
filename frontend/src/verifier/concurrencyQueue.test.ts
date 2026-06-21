import { describe, it, expect } from 'vitest';
import { createQueue } from './concurrencyQueue';

describe('createQueue', () => {
  it('never runs more than `limit` tasks at once', async () => {
    const run = createQueue(4);
    let active = 0;
    let peak = 0;
    const release: Array<() => void> = [];
    const tasks = Array.from({ length: 10 }, () =>
      run(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>((res) => release.push(res));
        active--;
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
    // at most `limit` may have started before any release
    expect(peak).toBeLessThanOrEqual(4);
    // progressively drain: release whatever has queued, let the queue admit the next batch, repeat
    let i = 0;
    while (i < 10) {
      while (i < release.length) release[i++]();
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(tasks);
    // with 10 tasks and limit 4, the queue must have saturated at exactly 4 concurrent
    expect(peak).toBe(4);
  });
});
