import { it, expect, vi, describe } from 'vitest';
import { runClosedLoop } from './useBacktestRun';
import { canStartRun } from '../signing/txLifecycle';
import type { TxStage, TxState } from '../signing/txLifecycle';

it('drives run→sign→poll→focus and ends indexed with the new artifactId', async () => {
  const stages: string[] = [];
  const deps = {
    runBacktest: vi.fn(async () => ({ unsignedPtb: '{}', network: 'testnet', expectedTargets: [], summary: 'backtest', stats: {} })),
    signAndExecute: vi.fn(async () => ({ digest: '0xDIG' })),
    pollIndexed: vi.fn(async () => '0xNEW'),
    onState: (s: TxState) => stages.push(s.stage),
    packageId: '0xpkg', workspaceId: '0xws', memberCapId: '0xm',
  };
  const out = await runClosedLoop(deps as any, { datasetId: '0xd', strategyId: '0xs', params: { fast: 3, slow: 8 } });
  expect(out.artifactId).toBe('0xNEW');
  expect(deps.signAndExecute).toHaveBeenCalled();
  expect(deps.pollIndexed).toHaveBeenCalledWith('0xDIG');
  expect(stages).toEqual(['building', 'awaiting-signature', 'submitted', 'finalized', 'indexed']);
});

it('stops at error stage if signing is rejected (never polls)', async () => {
  const deps = {
    runBacktest: vi.fn(async () => ({ unsignedPtb: '{}', expectedTargets: [], summary: 'backtest' })),
    signAndExecute: vi.fn(async () => { throw new Error('pre-sign validation failed: bad target'); }),
    pollIndexed: vi.fn(),
    onState: () => {},
    packageId: '0xpkg', workspaceId: '0xws', memberCapId: '0xm',
  };
  await expect(runClosedLoop(deps as any, { datasetId: '0xd', strategyId: '0xs', params: {} })).rejects.toThrow(/pre-sign/);
  expect(deps.pollIndexed).not.toHaveBeenCalled();
});

// Rule-9: this is the double-mint re-entrancy guard. If it ever returns true
// for an in-flight stage, a second run() click would fire a second mint
// (commit_backtest has no on-chain dedup). This test must FAIL on regression.
describe('canStartRun — double-mint re-entrancy guard', () => {
  const terminal: TxStage[] = ['idle', 'indexed', 'focused', 'error', 'timeout'];
  const inFlight: TxStage[] = ['building', 'awaiting-signature', 'submitted', 'finalized'];

  it('allows a fresh run only from terminal/idle stages', () => {
    for (const stage of terminal) expect(canStartRun(stage)).toBe(true);
  });
  it('blocks a fresh run from every in-flight stage', () => {
    for (const stage of inFlight) expect(canStartRun(stage)).toBe(false);
  });
});
