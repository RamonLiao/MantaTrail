import { it, expect, vi } from 'vitest';
import { createTxMachine, transition, persist, loadPending } from './txLifecycle';

it('advances idle→building→awaiting-signature→submitted→finalized→indexed→focused', () => {
  let s = createTxMachine('k1');
  for (const ev of [
    { type: 'build' }, { type: 'request-signature' },
    { type: 'submitted', digest: '0xD' }, { type: 'finalized' },
    { type: 'indexed', artifactId: '0xA' }, { type: 'focus' },
  ] as const) s = transition(s, ev);
  expect(s.stage).toBe('focused');
  expect(s.digest).toBe('0xD');
  expect(s.artifactId).toBe('0xA');
});

it('blocks a second submit while one is in flight (idempotency, no double-mint)', () => {
  let s = transition(transition(createTxMachine('k1'), { type: 'build' }), { type: 'request-signature' });
  s = transition(s, { type: 'submitted', digest: '0xD' });
  const again = transition(s, { type: 'request-signature' }); // double-click
  expect(again.stage).toBe('submitted'); // unchanged, not re-submitted
});

it('a stage timeout surfaces error loudly, not a silent hang', () => {
  const s = transition(createTxMachine('k1'), { type: 'timeout', error: 'indexer poll timed out' });
  expect(s.stage).toBe('timeout');
  expect(s.error).toMatch(/timed out/);
});

it('persist + loadPending round-trips a submitted op by digest', () => {
  const store: Record<string, string> = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
  });
  let s = transition(transition(transition(createTxMachine('k1'), { type: 'build' }), { type: 'request-signature' }), { type: 'submitted', digest: '0xD' });
  persist(s);
  expect(loadPending()?.digest).toBe('0xD');
});
