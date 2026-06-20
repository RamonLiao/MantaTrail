import { it, expect, vi } from 'vitest';
import { runClosedLoop } from './useBacktestRun';

it('drives run→sign→poll→focus and ends indexed with the new artifactId', async () => {
  const stages: string[] = [];
  const deps = {
    runBacktest: vi.fn(async () => ({ unsignedPtb: '{}', network: 'testnet', expectedTargets: [], summary: 'backtest', stats: {} })),
    signAndExecute: vi.fn(async () => ({ digest: '0xDIG' })),
    pollIndexed: vi.fn(async () => '0xNEW'),
    onStage: (s: string) => stages.push(s),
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
    onStage: () => {},
    packageId: '0xpkg', workspaceId: '0xws', memberCapId: '0xm',
  };
  await expect(runClosedLoop(deps as any, { datasetId: '0xd', strategyId: '0xs', params: {} })).rejects.toThrow(/pre-sign/);
  expect(deps.pollIndexed).not.toHaveBeenCalled();
});
