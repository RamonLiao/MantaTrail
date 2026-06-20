import { it, expect } from 'vitest';
import { Transaction } from '@mysten/sui/transactions';
import { preSignValidate, buildAllowlist, type ValidationCtx } from './validate';

// Use a valid 64-hex Sui address as fake package ID (SDK validates addresses on toJSON)
const PKG = '0x00000000000000000000000000000000000000000000000000000000000000ab';

// Accept-case uses empty expectedInputs because the test PTB is built without real object inputs.
// The object-input presence check is covered separately (see 'REJECTS missing expected input').
const baseCtx = (over: Partial<ValidationCtx> = {}): ValidationCtx => ({
  expectedNetwork: 'testnet',
  allowlist: buildAllowlist(PKG),
  expectedInputs: {},
  gasCeilingMist: 100_000_000n,
  walletChains: ['sui:testnet'],
  backendSummary: 'commit_backtest run',
  ...over,
});

async function ptb(build: (tx: Transaction) => void): Promise<string> {
  const tx = new Transaction();
  build(tx);
  return tx.toJSON();
}

const goodPtb = () =>
  ptb((tx) => {
    tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
    tx.moveCall({ target: `${PKG}::lineage::add_edge`, arguments: [] });
    tx.moveCall({ target: `${PKG}::lineage::add_edge`, arguments: [] });
    tx.moveCall({
      target: '0x2::transfer::public_freeze_object',
      typeArguments: ['0x3::a::B'],
      arguments: [],
    });
  });

it('accepts the real commit_backtest PTB shape', async () => {
  const r = preSignValidate(await goodPtb(), baseCtx());
  expect(r.violations).toEqual([]);
  expect(r.ok).toBe(true);
});

// Red-team vector 1: backend cannot widen allowlist — foreign target must be rejected
it('REJECTS a foreign Move target (backend cannot widen allowlist)', async () => {
  const bad = await ptb((tx) =>
    tx.moveCall({ target: `${PKG}::evil::drain`, arguments: [] }),
  );
  const r = preSignValidate(bad, baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/target.*not in allowlist/i);
});

// Red-team vector 2: wallet-drain via injected SplitCoins+TransferObjects
it('REJECTS an injected coin transfer (wallet-drain vector)', async () => {
  const bad = await ptb((tx) => {
    tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
    const [c] = tx.splitCoins(tx.gas, [tx.pure.u64(1n)]);
    tx.transferObjects([c], tx.pure.address('0x00000000000000000000000000000000000000000000000000000000000000ff'));
  });
  const r = preSignValidate(bad, baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/non-MoveCall command not allowed|SplitCoins|TransferObjects/i);
});

// Deny-by-default: any non-MoveCall command (e.g. MakeMoveVec) must be rejected
it('REJECTS a non-MoveCall command (deny-by-default hardening)', async () => {
  const bad = await ptb((tx) => {
    tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
    tx.makeMoveVec({ elements: [] });
  });
  const r = preSignValidate(bad, baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/non-MoveCall command not allowed/i);
});

// Red-team vector 3: wrong network — mainnet wallet, testnet expected
it('REJECTS wrong network (mainnet wallet, testnet tx)', async () => {
  const r = preSignValidate(
    await goodPtb(),
    baseCtx({ walletChains: ['sui:mainnet'] }),
  );
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/network/i);
});

// Red-team vector 4: garbage PTB — must not throw, must reject with parse error
it('REJECTS malformed unsignedPtb loudly (monkey)', () => {
  const r = preSignValidate('not json', baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/parse|invalid/i);
});

// Red-team vector 5: gas over ceiling
it('REJECTS gas budget over ceiling', async () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
  tx.setGasBudget(500_000_000); // 500 MIST > ceiling
  const r = preSignValidate(await tx.toJSON(), baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/gas/i);
});

// Dedicated test: missing expected object input
it('REJECTS missing expected input (object input absent from tx)', async () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
  const r = preSignValidate(
    await tx.toJSON(),
    baseCtx({
      expectedInputs: { datasetId: '0xdeadbeef00000000000000000000000000000000000000000000000000000001' },
    }),
  );
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/datasetId.*missing/i);
});
