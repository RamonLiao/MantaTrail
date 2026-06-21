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
    // let microtasks schedule
    await new Promise((r) => setTimeout(r, 0));
    expect(peak).toBeLessThanOrEqual(4);
    release.forEach((r) => r());
    await Promise.all(tasks);
    expect(peak).toBe(4);
  });
});
