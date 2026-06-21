# Frontend P2 — Wallet-Path Closed Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the backtest→commit→index→DAG loop with a browser wallet: backend returns an unsigned PTB + validation hints, the frontend independently validates and signs it (never blind-sign), then resolves the new artifact via the indexer and focuses it in the DAG.

**Architecture:** Non-custodial. Backend (`offchain/`) only extends the existing `tx.toJSON()` PTB response and adds an indexer `by-digest` lookup — no Move changes, no submit endpoint. Frontend (`frontend/`) owns the security boundary (`preSignValidate`), a `SignerAdapter` (WalletSigner via dapp-kit 1.1.1), a tx-lifecycle state machine, and the finalized→indexed→focus flow. New-artifact discovery is via indexer `GET /artifacts/by-digest/:digest`, not tx effects.

**Tech Stack:** TS. Backend: Fastify + `pg` + `node --test`/tsx. Frontend: React 19 + Vite + `@mysten/dapp-kit` **1.1.1** + `@mysten/sui` **2.19.0** + `@xyflow/react` v12 + Vitest 4.

## Global Constraints

- **No Move changes.** P2 uses the existing `commit_backtest` PTB. Generic reviewer OK (no Move dual-review override needed).
- **Never blind-sign.** Backend `summary`/`expectedTargets` are untrusted hints; the client enforces its own hardcoded Move-target allowlist and re-derives the summary. A compromised backend must not be able to widen the allowlist.
- **Move-target allowlist (hardcoded client-side):** `${PKG}::artifact::mint`, `${PKG}::lineage::add_edge`, `0x2::transfer::public_freeze_object`. Package ids compared after `normalizeSuiAddress` (sui v2 `getData()` normalizes `package` to 64-hex).
- **Command inspection API:** `Transaction.from(unsignedPtb).getData()` → `.commands[]` (each `{ $kind, MoveCall?: { package, module, function, typeArguments, arguments } }`) and `.inputs[]`.
- **Fail loud (Rule 12):** every stage timeout surfaces an error, never a silent hang. Malformed input → loud throw, not a crash.
- **Tests encode WHY (Rule 9) + Monkey (test.md):** each `preSignValidate` rejection maps to a named red-team vector and must fail if the allowlist logic regresses.
- **Test commands:** backend `cd offchain && npm test` (or single file `node --import tsx --test src/<path>.test.ts`); frontend `cd frontend && npx vitest run <path>`. Typecheck: each package `npm run typecheck` (`tsc --noEmit`).
- **Demo seed anchors:** `DATASET 0xf78316d264225dd85541fe44e31d00faf905bd79090dd1c936eb31c8d33fa193` (kind 0), `STRATEGY 0x7611151bf7c5bf874505442c6720d3690c6fc66b7829416e257ed71e2398956b` (kind 1). DAG workspace `0xd4cf36…`.

---

## Task 0 (SPIKE — gating, not TDD): prove the wallet exec transport

**Why:** dapp-kit 1.1.1 `useSignAndExecuteTransaction` submits via `client.executeTransactionBlock` (JSON-RPC Quorum Driver). Protocol 124 dates JSON-RPC removal April 2026 — already past. If exec is dead, the whole loop fails. Decide the transport BEFORE building Tasks 4–8.

**Files:**
- Create (throwaway probe, delete after): `frontend/scripts/spike-wallet-exec.md` (notes only)

- [ ] **Step 1:** Stand up the stack (reuse P1 infra): `quantlab-pg` docker postgres, drain writer vs `graphql.testnet.sui.io`, start reader `:8742`, `cd frontend && npm run dev`.
- [ ] **Step 2:** In the running app, connect a testnet browser wallet (Slush/Sui Wallet) holding test SUI, and trigger ONE minimal `useSignAndExecuteTransaction` on a trivial PTB (e.g. a `0x2::transfer::public_transfer` of a tiny coin to self), with `options: { showRawEffects: true }`.
- [ ] **Step 3:** Observe the result. Record in `frontend/scripts/spike-wallet-exec.md`:
  - **PASS:** returns `{ digest, rawEffects }`, tx visible on suiscan testnet → proceed with dapp-kit 1.1.1 path (Tasks 4–8 as written).
  - **FAIL (JSON-RPC dead / Quorum Driver disabled):** pick a fallback and annotate Task 4 accordingly:
    - (a) `npm i @mysten/dapp-kit-react` and use its gRPC `useSignAndExecuteTransaction`, or
    - (b) wallet `useSignTransaction` (sign only) + self-submit via gRPC `client.core.executeTransaction({ transaction: bytes, signatures })` (the `client.core` path the off-chain stack already uses — `offchain/src/run_backtest_e2e.ts`).
- [ ] **Step 4: Commit the decision note**

```bash
git add frontend/scripts/spike-wallet-exec.md
git commit -m "spike(frontend): P2 wallet exec transport decision (dapp-kit 1.1.1 vs gRPC fallback)"
```

**Gate:** Do not start Task 4 until this note exists and records PASS or a chosen fallback.

---

## Task 1: Indexer `getArtifactsByDigest` + `GET /artifacts/by-digest/:digest`

**Files:**
- Modify: `offchain/src/indexer/store/types.ts` (add method to `Store`)
- Modify: `offchain/src/indexer/store/mem.ts` (impl + digest index)
- Modify: `offchain/src/indexer/store/pg.ts` (impl)
- Modify: `offchain/src/indexer/store/schema.sql` (add `artifacts_digest` index)
- Modify: `offchain/src/indexer/reader/routes.ts` (new route)
- Test: `offchain/src/indexer/store/mem.test.ts`, `offchain/src/indexer/reader/routes.test.ts`, `offchain/src/indexer/store/pg.test.ts`

**Interfaces:**
- Produces: `Store.getArtifactsByDigest(digest: string): Promise<ArtifactRow[]>` (empty array when none); reader route `GET /artifacts/by-digest/:digest` → `200 { artifacts: ArtifactRow[] }` when non-empty, `404 { error }` when empty.
- Consumes: existing `ArtifactRow` (no `txDigest` field — digest tracked internally), existing `commitBatch` flow.

- [ ] **Step 1: Write the failing MemStore test**

In `offchain/src/indexer/store/mem.test.ts` add:

```ts
test('getArtifactsByDigest returns artifacts created in that tx digest', async () => {
  const s = new MemStore();
  await s.commitBatch(
    [
      { kind: 'artifact', artifactId: '0xa1', workspaceId: '0xw', kind_: 2,
        walrusBlobId: 'aa', contentHash: 'bb', creator: '0xc', createdAtMs: '1',
        encrypted: false, txDigest: 'DIG1', eventSeq: '0' } as any,
      { kind: 'artifact', artifactId: '0xa2', workspaceId: '0xw', kind_: 0,
        walrusBlobId: 'cc', contentHash: 'dd', creator: '0xc', createdAtMs: '1',
        encrypted: false, txDigest: 'DIG2', eventSeq: '0' } as any,
    ],
    'cur1',
  );
  const got = await s.getArtifactsByDigest('DIG1');
  assert.equal(got.length, 1);
  assert.equal(got[0].artifactId, '0xa1');
  assert.deepEqual(await s.getArtifactsByDigest('NOPE'), []);
});
```

> Note: match the exact `IndexedRow` artifact-variant field names already in `offchain/src/indexer/types.ts` (the `as any` above is a placeholder — replace with the real field names, including the artifact `kind` numeric field as that file spells it). Read that file first.

- [ ] **Step 2: Run it to verify failure**

Run: `cd offchain && node --import tsx --test src/indexer/store/mem.test.ts`
Expected: FAIL — `getArtifactsByDigest is not a function`.

- [ ] **Step 3: Add the method to the `Store` interface**

In `offchain/src/indexer/store/types.ts`, inside `interface Store`, after `getArtifact`:

```ts
  getArtifactsByDigest(digest: string): Promise<ArtifactRow[]>;
```

- [ ] **Step 4: Implement in MemStore with a digest index**

In `offchain/src/indexer/store/mem.ts`: add `artifactDigests: Map<string, string[]>` to the state factory and the snapshot clone (mirror how `artifacts` is cloned). In `commitBatch`, where an artifact row is set, also append its `artifactId` to `st.artifactDigests` under its `txDigest`. Then:

```ts
async getArtifactsByDigest(digest: string): Promise<ArtifactRow[]> {
  const ids = this.state.artifactDigests.get(digest) ?? [];
  return ids.map((id) => this.state.artifacts.get(id)!).filter(Boolean);
}
```

(Use the same `this.state`/snapshot accessor pattern the other read methods use.)

- [ ] **Step 5: Run MemStore test to verify pass**

Run: `cd offchain && node --import tsx --test src/indexer/store/mem.test.ts`
Expected: PASS.

- [ ] **Step 6: Implement in PgStore + add index**

In `offchain/src/indexer/store/schema.sql`, after `artifacts_ws`:

```sql
CREATE INDEX IF NOT EXISTS artifacts_digest ON artifacts (tx_digest);
```

In `offchain/src/indexer/store/pg.ts`, mirror `getArtifact`'s row→`ArtifactRow` mapping:

```ts
async getArtifactsByDigest(digest: string): Promise<ArtifactRow[]> {
  const { rows } = await this.pool.query(
    `SELECT artifact_id, workspace_id, kind, walrus_blob_id, content_hash,
            creator, created_at_ms, encrypted
       FROM artifacts WHERE tx_digest = $1`,
    [digest],
  );
  return rows.map(rowToArtifact); // reuse the same mapper getArtifact uses
}
```

(If `getArtifact` maps inline rather than via a helper, extract a small `rowToArtifact(r)` and use it in both — DRY.)

- [ ] **Step 7: Write the failing reader-route test**

In `offchain/src/indexer/reader/routes.test.ts` (follow the existing FakeStore/inject pattern):

```ts
test('GET /artifacts/by-digest/:digest 200 with artifacts, 404 when none', async () => {
  const app = buildApp(); // existing helper that registers routes with a fake store
  const ok = await app.inject({ method: 'GET', url: '/artifacts/by-digest/DIG1' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().artifacts[0].artifactId, '0xa1');
  const miss = await app.inject({ method: 'GET', url: '/artifacts/by-digest/NOPE' });
  assert.equal(miss.statusCode, 404);
});
```

> Make the fake store's `getArtifactsByDigest` return `[{artifactId:'0xa1',...}]` for `'DIG1'`, `[]` otherwise. Mirror the existing fake-store shape in that test file.

- [ ] **Step 8: Run it to verify failure**

Run: `cd offchain && node --import tsx --test src/indexer/reader/routes.test.ts`
Expected: FAIL — 404 (route not registered).

- [ ] **Step 9: Register the route**

In `offchain/src/indexer/reader/routes.ts`, after the `/artifacts/:id` route:

```ts
app.get<{ Params: { digest: string } }>('/artifacts/by-digest/:digest', async (req, reply) => {
  const arts = await store.getArtifactsByDigest(req.params.digest);
  if (arts.length === 0) return reply.code(404).send({ error: 'not indexed' });
  return { artifacts: arts };
});
```

- [ ] **Step 10: Run route + full suite**

Run: `cd offchain && node --import tsx --test src/indexer/reader/routes.test.ts` → PASS.
Run: `cd offchain && npm test && npm run typecheck`
Expected: all green, tsc clean. (PgStore by-digest test runs only with `DATABASE_URL`; loud-skips otherwise — mirror existing gated pg tests.)

- [ ] **Step 11: Commit**

```bash
git add offchain/src/indexer
git commit -m "feat(indexer): getArtifactsByDigest + GET /artifacts/by-digest/:digest (P2 T1)"
```

---

## Task 2: Extend `POST /backtest/run` response with `network`/`expectedTargets`/`summary`

**Files:**
- Modify: `offchain/src/api/server.ts`
- Test: `offchain/src/api/server.test.ts`

**Interfaces:**
- Produces: `/backtest/run` 200 body now additionally carries `network: 'testnet'`, `expectedTargets: string[]` (derived from the bound `packageId`), `summary: string`. Existing fields (`unsignedPtb`, `resultBlobId`, `resultContentHash`, `stats`) unchanged.
- Consumes: existing `ServerDeps` (`packageId`), existing `runPipeline` result.

- [ ] **Step 1: Write the failing test**

In `offchain/src/api/server.test.ts` (follow the existing injected-`runPipeline` pattern):

```ts
test('POST /backtest/run includes network, expectedTargets, summary', async () => {
  const app = buildServer({
    packageId: '0xPKG',
    runPipeline: async () => ({
      unsignedPtb: '{}', resultBlobId: 'b', resultContentHash: 'h',
      stats: { sharpe: 1, totalReturn: 0, maxDrawdown: 0, nTrades: 0 } as any,
    }),
  });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: '0xd', strategyId: '0xs' },
  });
  assert.equal(res.statusCode, 200);
  const b = res.json();
  assert.equal(b.network, 'testnet');
  assert.deepEqual(b.expectedTargets, [
    '0xPKG::artifact::mint',
    '0xPKG::lineage::add_edge',
    '0x2::transfer::public_freeze_object',
  ]);
  assert.equal(typeof b.summary, 'string');
  assert.equal(b.unsignedPtb, '{}'); // existing fields preserved
});
```

- [ ] **Step 2: Run it to verify failure**

Run: `cd offchain && node --import tsx --test src/api/server.test.ts`
Expected: FAIL — `b.network` undefined.

- [ ] **Step 3: Implement the response extension**

In `offchain/src/api/server.ts`, replace the success send (`return reply.code(200).send(result);`) with:

```ts
const pkg = deps.packageId ?? process.env.PACKAGE_ID ?? '';
return reply.code(200).send({
  ...result,
  network: 'testnet' as const,
  expectedTargets: [
    `${pkg}::artifact::mint`,
    `${pkg}::lineage::add_edge`,
    '0x2::transfer::public_freeze_object',
  ],
  summary: `Commit backtest result (sharpe ${result.stats.sharpe}) — mints 1 result artifact + 2 lineage edges, all frozen.`,
});
```

> Use the exact `BacktestStats` field name for sharpe as defined in `offchain/src/backtester/types.ts` — read it first.

- [ ] **Step 4: Run it to verify pass**

Run: `cd offchain && node --import tsx --test src/api/server.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck + full suite + commit**

Run: `cd offchain && npm test && npm run typecheck` → all green.

```bash
git add offchain/src/api/server.ts offchain/src/api/server.test.ts
git commit -m "feat(api): /backtest/run returns network/expectedTargets/summary hints (P2 T2)"
```

---

## Task 3: `preSignValidate` — the security boundary (frontend, pure fn)

**Files:**
- Create: `frontend/src/signing/validate.ts`
- Test: `frontend/src/signing/validate.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface ValidationCtx {
    expectedNetwork: 'testnet';
    allowlist: string[];               // hardcoded client-side, e.g. buildAllowlist(pkgId)
    expectedInputs: { datasetId: string; strategyId: string; memberCapId: string };
    gasCeilingMist: bigint;
    walletChains: readonly string[];   // from useCurrentAccount().chains, e.g. ['sui:testnet']
    backendSummary: string;
  }
  interface ValidationResult { ok: boolean; derivedSummary: string; violations: string[] }
  function preSignValidate(unsignedPtb: string, ctx: ValidationCtx): ValidationResult
  function buildAllowlist(pkgId: string): string[]  // normalized targets
  ```
- Consumes: `@mysten/sui/transactions` `Transaction.from`, `@mysten/sui/utils` `normalizeSuiAddress`.

- [ ] **Step 1: Write the failing tests (one per red-team vector)**

Create `frontend/src/signing/validate.test.ts`. Build a valid PTB fixture in-test from the real builder shape (mint + 2 add_edge + freeze targets), then assert accept + each rejection:

```ts
import { describe, it, expect } from 'vitest';
import { Transaction } from '@mysten/sui/transactions';
import { preSignValidate, buildAllowlist, type ValidationCtx } from './validate';

const PKG = '0xpkg';
const baseCtx = (over: Partial<ValidationCtx> = {}): ValidationCtx => ({
  expectedNetwork: 'testnet',
  allowlist: buildAllowlist(PKG),
  expectedInputs: { datasetId: '0xd', strategyId: '0xs', memberCapId: '0xm' },
  gasCeilingMist: 100_000_000n,
  walletChains: ['sui:testnet'],
  backendSummary: 'ok',
  ...over,
});

async function ptb(build: (tx: Transaction) => void): Promise<string> {
  const tx = new Transaction();
  build(tx);
  return tx.toJSON();
}

const goodPtb = () => ptb((tx) => {
  tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
  tx.moveCall({ target: `${PKG}::lineage::add_edge`, arguments: [] });
  tx.moveCall({ target: `${PKG}::lineage::add_edge`, arguments: [] });
  tx.moveCall({ target: '0x2::transfer::public_freeze_object', typeArguments: ['0x3::a::B'], arguments: [] });
});

it('accepts the real commit_backtest PTB shape', async () => {
  const r = preSignValidate(await goodPtb(), baseCtx());
  expect(r.violations).toEqual([]);
  expect(r.ok).toBe(true);
});

it('REJECTS a foreign Move target (backend cannot widen allowlist)', async () => {
  const bad = await ptb((tx) => tx.moveCall({ target: `${PKG}::evil::drain`, arguments: [] }));
  const r = preSignValidate(bad, baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/target.*not in allowlist/i);
});

it('REJECTS an injected coin transfer (wallet-drain vector)', async () => {
  const bad = await ptb((tx) => {
    tx.moveCall({ target: `${PKG}::artifact::mint`, arguments: [] });
    const [c] = tx.splitCoins(tx.gas, [tx.pure.u64(1n)]);
    tx.transferObjects([c], tx.pure.address('0xattacker'));
  });
  const r = preSignValidate(bad, baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/coin|transfer|split/i);
});

it('REJECTS wrong network (mainnet wallet, testnet tx)', async () => {
  const r = preSignValidate(await goodPtb(), baseCtx({ walletChains: ['sui:mainnet'] }));
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/network/i);
});

it('REJECTS malformed unsignedPtb loudly (monkey)', () => {
  const r = preSignValidate('not json', baseCtx());
  expect(r.ok).toBe(false);
  expect(r.violations.join()).toMatch(/parse|invalid/i);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/signing/validate.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `validate.ts`**

```ts
import { Transaction } from '@mysten/sui/transactions';
import { normalizeSuiAddress } from '@mysten/sui/utils';

export interface ValidationCtx {
  expectedNetwork: 'testnet';
  allowlist: string[];
  expectedInputs: { datasetId: string; strategyId: string; memberCapId: string };
  gasCeilingMist: bigint;
  walletChains: readonly string[];
  backendSummary: string;
}
export interface ValidationResult { ok: boolean; derivedSummary: string; violations: string[] }

const norm = (target: string) => {
  const [pkg, mod, fn] = target.split('::');
  return `${normalizeSuiAddress(pkg)}::${mod}::${fn}`;
};

export function buildAllowlist(pkgId: string): string[] {
  return [
    `${pkgId}::artifact::mint`,
    `${pkgId}::lineage::add_edge`,
    '0x2::transfer::public_freeze_object',
  ].map(norm);
}

export function preSignValidate(unsignedPtb: string, ctx: ValidationCtx): ValidationResult {
  const violations: string[] = [];

  // network first (cheap, independent of parse)
  if (!ctx.walletChains.includes(`sui:${ctx.expectedNetwork}`)) {
    violations.push(`network mismatch: wallet ${ctx.walletChains.join()} != sui:${ctx.expectedNetwork}`);
  }

  let data: ReturnType<Transaction['getData']>;
  try {
    data = Transaction.from(unsignedPtb).getData();
  } catch (e) {
    violations.push(`could not parse unsignedPtb: invalid transaction`);
    return { ok: false, derivedSummary: '', violations };
  }

  const allow = new Set(ctx.allowlist);
  let mints = 0, edges = 0, freezes = 0;
  for (const cmd of data.commands) {
    if (cmd.$kind === 'MoveCall' && cmd.MoveCall) {
      const t = `${normalizeSuiAddress(cmd.MoveCall.package)}::${cmd.MoveCall.module}::${cmd.MoveCall.function}`;
      if (!allow.has(t)) violations.push(`Move target not in allowlist: ${t}`);
      if (cmd.MoveCall.function === 'mint') mints++;
      else if (cmd.MoveCall.function === 'add_edge') edges++;
      else if (cmd.MoveCall.function === 'public_freeze_object') freezes++;
    } else if (cmd.$kind === 'SplitCoins' || cmd.$kind === 'TransferObjects' || cmd.$kind === 'MergeCoins') {
      // commit_backtest never moves coins; any coin op is a drain vector
      violations.push(`unexpected coin command: ${cmd.$kind}`);
    }
  }

  // gas ceiling (budget may be absent in an unsigned toJSON — only check if present)
  const budget = data.gasData?.budget;
  if (budget != null && BigInt(budget) > ctx.gasCeilingMist) {
    violations.push(`gas budget ${budget} exceeds ceiling ${ctx.gasCeilingMist}`);
  }

  // expected object inputs present
  const inputBlob = JSON.stringify(data.inputs);
  for (const [label, id] of Object.entries(ctx.expectedInputs)) {
    if (!inputBlob.includes(normalizeSuiAddress(id))) {
      violations.push(`expected ${label} input ${id} missing from tx`);
    }
  }

  const derivedSummary = `mint ${mints} result artifact(s), ${edges} lineage edge(s), freeze ${freezes} object(s)`;
  if (ctx.backendSummary && !ctx.backendSummary.toLowerCase().includes('backtest') && violations.length === 0) {
    // backend summary is a hint; flag only obvious disagreement, never trust it as the basis
    violations.push(`backend summary does not match derived action`);
  }

  return { ok: violations.length === 0, derivedSummary, violations };
}
```

> The `expectedInputs` check uses normalized-id substring matching against serialized inputs (object ids appear in `inputs[].Object` / pure-address bytes). If the test fixture (built with no real object inputs) trips this, relax the inputs assertion in the test to a dedicated "missing input" case with a PTB that does carry inputs — keep the accept-case focused on targets+coins+network. Adjust so the accept test passes with the real input shape.

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/signing/validate.test.ts`
Expected: PASS (all cases). If the accept case fails on the inputs check, move object-input assertions to their own test with a PTB carrying `tx.object(...)` inputs and keep accept-case inputs satisfied or `expectedInputs` empty.

- [ ] **Step 5: Typecheck + commit**

Run: `cd frontend && npm run typecheck` → clean.

```bash
git add frontend/src/signing/validate.ts frontend/src/signing/validate.test.ts
git commit -m "feat(frontend): preSignValidate security boundary — allowlist/coin/network/summary (P2 T3)"
```

---

## Task 4: `SignerAdapter` + `WalletSigner`

**Files:**
- Create: `frontend/src/signing/SignerAdapter.ts` (interface + types)
- Create: `frontend/src/signing/useWalletSigner.ts` (dapp-kit-backed hook)
- Test: `frontend/src/signing/useWalletSigner.test.ts`

> If Task 0 chose a gRPC fallback, swap the dapp-kit hook used in Step 3 accordingly (the adapter interface and the `preSignValidate` gate are unchanged).

**Interfaces:**
- Produces:
  ```ts
  interface SignResult { digest: string; rawEffects?: number[] }
  interface SignerAdapter {
    readonly kind: 'wallet' | 'zklogin';
    signAndExecute(unsignedPtb: string, ctx: ValidationCtx): Promise<SignResult>;
  }
  class PreSignRejection extends Error { violations: string[] }
  function useWalletSigner(): SignerAdapter
  ```
- Consumes: `preSignValidate` (Task 3); dapp-kit `useSignAndExecuteTransaction`, `useCurrentAccount`.

- [ ] **Step 1: Write the failing test (validation gates before signing)**

`frontend/src/signing/useWalletSigner.test.ts` — test the pure gating helper, not the React hook wiring:

```ts
import { describe, it, expect, vi } from 'vitest';
import { signWithGuard, PreSignRejection } from './SignerAdapter';

it('throws PreSignRejection and never calls execute when validation fails', async () => {
  const execute = vi.fn();
  const validate = () => ({ ok: false, derivedSummary: '', violations: ['bad target'] });
  await expect(signWithGuard('{}', {} as any, validate as any, execute)).rejects.toBeInstanceOf(PreSignRejection);
  expect(execute).not.toHaveBeenCalled();
});

it('calls execute with the PTB when validation passes', async () => {
  const execute = vi.fn(async () => ({ digest: '0xDIG', rawEffects: [1, 2] }));
  const validate = () => ({ ok: true, derivedSummary: 's', violations: [] });
  const r = await signWithGuard('{json}', {} as any, validate as any, execute);
  expect(execute).toHaveBeenCalledWith('{json}');
  expect(r.digest).toBe('0xDIG');
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/signing/useWalletSigner.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `SignerAdapter.ts` + `useWalletSigner.ts`**

`SignerAdapter.ts`:

```ts
import type { ValidationCtx, ValidationResult } from './validate';

export interface SignResult { digest: string; rawEffects?: number[] }
export interface SignerAdapter {
  readonly kind: 'wallet' | 'zklogin';
  signAndExecute(unsignedPtb: string, ctx: ValidationCtx): Promise<SignResult>;
}

export class PreSignRejection extends Error {
  constructor(public violations: string[]) {
    super(`pre-sign validation failed: ${violations.join('; ')}`);
    this.name = 'PreSignRejection';
  }
}

/** Pure, testable gate: validate → (only if ok) execute. Never blind-sign. */
export async function signWithGuard(
  unsignedPtb: string,
  ctx: ValidationCtx,
  validate: (ptb: string, ctx: ValidationCtx) => ValidationResult,
  execute: (ptb: string) => Promise<SignResult>,
): Promise<SignResult> {
  const v = validate(unsignedPtb, ctx);
  if (!v.ok) throw new PreSignRejection(v.violations);
  return execute(unsignedPtb);
}
```

`useWalletSigner.ts`:

```ts
import { Transaction } from '@mysten/sui/transactions';
import { useSignAndExecuteTransaction, useCurrentAccount } from '@mysten/dapp-kit';
import { preSignValidate } from './validate';
import { signWithGuard, PreSignRejection, type SignerAdapter, type SignResult } from './SignerAdapter';

export function useWalletSigner(): SignerAdapter {
  const account = useCurrentAccount();
  const { mutateAsync } = useSignAndExecuteTransaction();
  return {
    kind: 'wallet',
    async signAndExecute(unsignedPtb, ctx) {
      const execute = async (ptb: string): Promise<SignResult> => {
        const res = await mutateAsync({
          transaction: Transaction.from(ptb),
          // request raw effects so the digest+effects come back
        });
        return { digest: res.digest, rawEffects: (res as any).rawEffects };
      };
      // ensure ctx carries the live wallet chains for the network check
      const liveCtx = { ...ctx, walletChains: account?.chains ?? [] };
      return signWithGuard(unsignedPtb, liveCtx, preSignValidate, execute);
    },
  };
}
export { PreSignRejection };
```

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/signing/useWalletSigner.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck + commit**

Run: `cd frontend && npm run typecheck` → clean.

```bash
git add frontend/src/signing/SignerAdapter.ts frontend/src/signing/useWalletSigner.ts frontend/src/signing/useWalletSigner.test.ts
git commit -m "feat(frontend): SignerAdapter + WalletSigner with pre-sign guard (P2 T4)"
```

---

## Task 5: Tx lifecycle state machine

**Files:**
- Create: `frontend/src/signing/txLifecycle.ts`
- Test: `frontend/src/signing/txLifecycle.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type TxStage = 'idle'|'building'|'awaiting-signature'|'submitted'|'finalized'|'indexed'|'focused'|'error'|'timeout';
  interface TxState { stage: TxStage; idempotencyKey: string; digest?: string; artifactId?: string; error?: string }
  function createTxMachine(idempotencyKey: string): TxState
  function transition(s: TxState, ev: TxEvent): TxState   // guards double-submit
  function persist(s: TxState): void / loadPending(): TxState | null  // localStorage by digest
  ```
- Consumes: nothing (pure + a thin localStorage wrapper).

- [ ] **Step 1: Write the failing tests**

`frontend/src/signing/txLifecycle.test.ts`:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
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
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/signing/txLifecycle.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `txLifecycle.ts`**

```ts
export type TxStage =
  | 'idle' | 'building' | 'awaiting-signature' | 'submitted'
  | 'finalized' | 'indexed' | 'focused' | 'error' | 'timeout';

export interface TxState {
  stage: TxStage; idempotencyKey: string;
  digest?: string; artifactId?: string; error?: string;
}
export type TxEvent =
  | { type: 'build' } | { type: 'request-signature' }
  | { type: 'submitted'; digest: string } | { type: 'finalized' }
  | { type: 'indexed'; artifactId: string } | { type: 'focus' }
  | { type: 'error'; error: string } | { type: 'timeout'; error: string };

export function createTxMachine(idempotencyKey: string): TxState {
  return { stage: 'idle', idempotencyKey };
}

export function transition(s: TxState, ev: TxEvent): TxState {
  if (ev.type === 'error') return { ...s, stage: 'error', error: ev.error };
  if (ev.type === 'timeout') return { ...s, stage: 'timeout', error: ev.error };
  switch (ev.type) {
    case 'build':
      return s.stage === 'idle' ? { ...s, stage: 'building' } : s;
    case 'request-signature':
      // single-flight: only from building; ignore once submitted (double-click guard)
      return s.stage === 'building' ? { ...s, stage: 'awaiting-signature' } : s;
    case 'submitted':
      return s.stage === 'awaiting-signature' ? { ...s, stage: 'submitted', digest: ev.digest } : s;
    case 'finalized':
      return s.stage === 'submitted' ? { ...s, stage: 'finalized' } : s;
    case 'indexed':
      return s.stage === 'finalized' ? { ...s, stage: 'indexed', artifactId: ev.artifactId } : s;
    case 'focus':
      return s.stage === 'indexed' ? { ...s, stage: 'focused' } : s;
  }
}

const KEY = 'quantlab.pendingTx';
export function persist(s: TxState): void {
  if (s.digest) localStorage.setItem(KEY, JSON.stringify(s));
}
export function loadPending(): TxState | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as TxState; } catch { return null; }
}
export function clearPending(): void { localStorage.removeItem(KEY); }
```

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/signing/txLifecycle.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck + commit**

```bash
cd frontend && npm run typecheck
git add frontend/src/signing/txLifecycle.ts frontend/src/signing/txLifecycle.test.ts
git commit -m "feat(frontend): tx lifecycle state machine + idempotency + persist/resume (P2 T5)"
```

---

## Task 6: Indexer client `getArtifactByDigest` + targeted-poll

**Files:**
- Modify: `frontend/src/api/indexer.ts`
- Create: `frontend/src/signing/pollIndexed.ts`
- Test: `frontend/src/signing/pollIndexed.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // in indexer.ts
  getArtifactsByDigest(digest: string): Promise<{ artifacts: ArtifactRow[] }>  // 404 → throws/empty
  // in pollIndexed.ts
  pollIndexedArtifact(digest: string, opts: { fetchByDigest, intervalMs, timeoutMs, sleep? }): Promise<string>  // resolves artifactId or throws timeout
  ```
- Consumes: existing `fetchJson` in `frontend/src/api/client.ts`, existing `ArtifactRow` from `frontend/src/domain/types.ts`.

- [ ] **Step 1: Write the failing poll test**

`frontend/src/signing/pollIndexed.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import { pollIndexedArtifact } from './pollIndexed';

const noSleep = async () => {};

it('resolves the new artifactId once the indexer returns it', async () => {
  const fetchByDigest = vi.fn()
    .mockResolvedValueOnce({ artifacts: [] })           // not indexed yet
    .mockResolvedValueOnce({ artifacts: [{ artifactId: '0xNEW' }] });
  const id = await pollIndexedArtifact('0xD', { fetchByDigest, intervalMs: 1, timeoutMs: 1000, sleep: noSleep });
  expect(id).toBe('0xNEW');
  expect(fetchByDigest).toHaveBeenCalledTimes(2);
});

it('throws loudly on timeout (no silent hang)', async () => {
  const fetchByDigest = vi.fn().mockResolvedValue({ artifacts: [] });
  await expect(
    pollIndexedArtifact('0xD', { fetchByDigest, intervalMs: 1, timeoutMs: 5, sleep: noSleep, now: makeClock() }),
  ).rejects.toThrow(/timeout/i);
});

function makeClock() { let t = 0; return () => (t += 3); } // advances past timeoutMs
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/signing/pollIndexed.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement client method + poll**

In `frontend/src/api/indexer.ts` add (mirror existing `getGraph` style):

```ts
export const getArtifactsByDigest = (digest: string) =>
  fetchJson<{ artifacts: ArtifactRow[] }>(`/artifacts/by-digest/${digest}`);
```

> `fetchJson` should treat 404 as `{ artifacts: [] }` here, OR catch the 404 in the poll. Pick the catch-in-poll approach to avoid changing `fetchJson` semantics: wrap the call so a 404 yields `{ artifacts: [] }`.

`frontend/src/signing/pollIndexed.ts`:

```ts
interface PollOpts {
  fetchByDigest: (digest: string) => Promise<{ artifacts: { artifactId: string }[] }>;
  intervalMs: number;
  timeoutMs: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export async function pollIndexedArtifact(digest: string, opts: PollOpts): Promise<string> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const start = now();
  for (;;) {
    const { artifacts } = await opts.fetchByDigest(digest).catch(() => ({ artifacts: [] }));
    if (artifacts.length > 0) return artifacts[0].artifactId;
    if (now() - start >= opts.timeoutMs) {
      throw new Error(`indexer poll timeout: digest ${digest} not indexed in ${opts.timeoutMs}ms`);
    }
    await sleep(opts.intervalMs);
  }
}
```

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/signing/pollIndexed.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck + commit**

```bash
cd frontend && npm run typecheck
git add frontend/src/api/indexer.ts frontend/src/signing/pollIndexed.ts frontend/src/signing/pollIndexed.test.ts
git commit -m "feat(frontend): indexer by-digest client + targeted poll-until-indexed (P2 T6)"
```

---

## Task 7: BacktestForm — demo-seed dropdown + validated free-form input

**Files:**
- Create: `frontend/src/backtest/artifactInput.ts` (pure validation)
- Create: `frontend/src/backtest/BacktestForm.tsx`
- Test: `frontend/src/backtest/artifactInput.test.ts`

**Interfaces:**
- Produces:
  ```ts
  const SEED = {
    dataset: '0xf78316d264225dd85541fe44e31d00faf905bd79090dd1c936eb31c8d33fa193',
    strategy: '0x7611151bf7c5bf874505442c6720d3690c6fc66b7829416e257ed71e2398956b',
  };
  // pure validation reused by the free-form path before enabling Run
  function validateArtifactSelection(a: { artifactId: string; kind: number; workspaceId: string } | null,
    expect: { wantKind: number; workspaceId: string }): { ok: boolean; reason?: string }
  ```
- Consumes: `getArtifact` from `frontend/src/api/indexer.ts` (free-form fetch); `useWalletSigner`, `pollIndexedArtifact`, tx machine (wired in Task 8).

- [ ] **Step 1: Write the failing validation test**

`frontend/src/backtest/artifactInput.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { validateArtifactSelection } from './artifactInput';

const WS = '0xd4cf36';
it('accepts a dataset artifact in the active workspace', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 0, workspaceId: WS }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(true);
});
it('rejects a missing artifact (free-form id not found)', () => {
  expect(validateArtifactSelection(null, { wantKind: 0, workspaceId: WS }).ok).toBe(false);
});
it('rejects wrong kind (strategy id pasted into dataset slot)', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 1, workspaceId: WS }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/kind/i);
});
it('rejects artifact from a different workspace', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 0, workspaceId: '0xOTHER' }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/workspace/i);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/backtest/artifactInput.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `artifactInput.ts`**

```ts
export const SEED = {
  dataset: '0xf78316d264225dd85541fe44e31d00faf905bd79090dd1c936eb31c8d33fa193',
  strategy: '0x7611151bf7c5bf874505442c6720d3690c6fc66b7829416e257ed71e2398956b',
};

export function validateArtifactSelection(
  a: { artifactId: string; kind: number; workspaceId: string } | null,
  expect: { wantKind: number; workspaceId: string },
): { ok: boolean; reason?: string } {
  if (!a) return { ok: false, reason: 'artifact not found on the indexer' };
  if (a.kind !== expect.wantKind) return { ok: false, reason: `wrong kind: got ${a.kind}, want ${expect.wantKind}` };
  if (a.workspaceId !== expect.workspaceId) return { ok: false, reason: `artifact belongs to a different workspace` };
  return { ok: true };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/backtest/artifactInput.test.ts`
Expected: PASS.

- [ ] **Step 5: Build `BacktestForm.tsx` (UI; no new unit test — exercised in Task 8 e2e)**

A form with: dataset + strategy each rendered as a `<select>` of seed options PLUS an "other…" free-form `<input>`; `fast`/`slow` number inputs; a Run button disabled until both selections validate (seed entries are pre-validated; free-form entries call `getArtifact` then `validateArtifactSelection`). Follow existing component/token conventions in `frontend/src/shell/*` and `frontend/src/styles/tokens.css`. Emit an `onRun({ datasetId, strategyId, params })` callback; the wiring lives in Task 8.

- [ ] **Step 6: Typecheck + commit**

```bash
cd frontend && npm run typecheck
git add frontend/src/backtest
git commit -m "feat(frontend): BacktestForm with seed dropdown + validated free-form input (P2 T7)"
```

---

## Task 8: Wire the closed loop + manual real-data e2e gate

**Files:**
- Create: `frontend/src/backtest/useBacktestRun.ts` (orchestrates run→sign→poll→focus)
- Modify: `frontend/src/lineage/lineagePage.tsx` (mount form + focus the new node)
- Modify: `frontend/src/api/indexer.ts` (add `runBacktest` POST helper if not present)
- Test: `frontend/src/backtest/useBacktestRun.test.ts` (orchestration with all deps mocked)

**Interfaces:**
- Consumes: `useWalletSigner` (T4), `preSignValidate`/`buildAllowlist` (T3), `createTxMachine`/`transition`/`persist` (T5), `pollIndexedArtifact` (T6), `validateArtifactSelection`/`SEED` (T7), `runBacktest` POST (`/backtest/run`).
- Produces: `useBacktestRun()` returning `{ state: TxState, run(params): Promise<void> }`; on `indexed`, the lineage page invalidates the workspace graph query, keeps viewport, highlights `state.artifactId`.

- [ ] **Step 1: Write the failing orchestration test**

`frontend/src/backtest/useBacktestRun.test.ts` — test the pure orchestrator function `runClosedLoop(deps, params)` (extract logic out of the hook so it's unit-testable):

```ts
import { describe, it, expect, vi } from 'vitest';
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
```

- [ ] **Step 2: Run to verify failure**

Run: `cd frontend && npx vitest run src/backtest/useBacktestRun.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `runClosedLoop` + the `useBacktestRun` hook**

`useBacktestRun.ts` — pure orchestrator + thin hook wrapper:

```ts
import { buildAllowlist } from '../signing/validate';
import { createTxMachine, transition, persist, type TxState } from '../signing/txLifecycle';

interface LoopDeps {
  runBacktest: (b: { datasetId: string; strategyId: string; params: Record<string, unknown> }) => Promise<any>;
  signAndExecute: (unsignedPtb: string, ctx: any) => Promise<{ digest: string }>;
  pollIndexed: (digest: string) => Promise<string>;
  onStage: (stage: string) => void;
  packageId: string; workspaceId: string; memberCapId: string;
}

export async function runClosedLoop(
  deps: LoopDeps,
  params: { datasetId: string; strategyId: string; params: Record<string, unknown> },
): Promise<{ artifactId: string; digest: string }> {
  let s = createTxMachine(`${params.datasetId}:${params.strategyId}:${Object.values(params.params).join(',')}`);
  const advance = (ev: any) => { s = transition(s, ev); deps.onStage(s.stage); };

  advance({ type: 'build' });
  const res = await deps.runBacktest(params);

  advance({ type: 'request-signature' });
  const ctx = {
    expectedNetwork: 'testnet' as const,
    allowlist: buildAllowlist(deps.packageId),
    expectedInputs: { datasetId: params.datasetId, strategyId: params.strategyId, memberCapId: deps.memberCapId },
    gasCeilingMist: 100_000_000n,
    walletChains: [] as string[], // WalletSigner overrides with live chains
    backendSummary: res.summary,
  };
  const { digest } = await deps.signAndExecute(res.unsignedPtb, ctx);

  advance({ type: 'submitted', digest });
  persist(s);
  advance({ type: 'finalized' });

  const artifactId = await deps.pollIndexed(digest);
  advance({ type: 'indexed', artifactId });
  return { artifactId, digest };
}
```

The hook `useBacktestRun()` wires `runBacktest` (POST `/backtest/run`), `useWalletSigner().signAndExecute`, and `pollIndexedArtifact(digest, {...})` into `runClosedLoop`, exposing `{ state, run }`.

- [ ] **Step 4: Run to verify pass**

Run: `cd frontend && npx vitest run src/backtest/useBacktestRun.test.ts`
Expected: PASS.

- [ ] **Step 5: Mount in lineage page + focus the new node**

In `frontend/src/lineage/lineagePage.tsx`: render `<BacktestForm onRun={run} />` + a staged status strip from `state.stage` ("awaiting signature" / "on-chain confirming" / "waiting for indexer"). On `state.stage === 'indexed'`: invalidate the workspace-graph query (TanStack `queryClient.invalidateQueries`), keep the current React-Flow viewport (do NOT `fitView`), and highlight the node whose id === `state.artifactId` + show a "Focus new artifact" button that centers on it on click. On reload, call `loadPending()`; if a pending digest exists, resume `pollIndexedArtifact` from there.

- [ ] **Step 6: Full frontend suite + typecheck**

Run: `cd frontend && npx vitest run && npm run typecheck`
Expected: all green, tsc clean.

- [ ] **Step 7: Manual real-data e2e gate (browser, per test.md — curl is NOT enough)**

Stand up the full stack (P1 procedure): `quantlab-pg` docker → drain writer vs `graphql.testnet.sui.io` → reader `:8742` → `npm run serve` (backtester API + py-backtester) → `npm run dev`. Then in a real browser with a funded testnet wallet:
1. Pick the demo-seed dataset+strategy, `fast=3 slow=8`, Run.
2. Confirm the staged status: building → awaiting signature (wallet prompt) → on-chain confirming → waiting for indexer.
3. Confirm a NEW result Artifact node swims into the DAG (viewport kept) and "Focus new artifact" centers it.
4. **Tamper check:** temporarily point the form at a PTB with a foreign target (or stub the backend `unsignedPtb` to a coin-transfer PTB) → confirm `PreSignRejection` blocks BEFORE the wallet prompt, with the violation shown.
5. Cross-check the new artifact id on suiscan testnet + via `curl :8742/artifacts/by-digest/<digest>`.
Record results (digest, new artifact id, tamper-blocked screenshot) in `tasks/progress.md`.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/backtest/useBacktestRun.ts frontend/src/backtest/useBacktestRun.test.ts frontend/src/lineage/lineagePage.tsx frontend/src/api/indexer.ts
git commit -m "feat(frontend): wire backtest closed loop run->sign->poll->DAG focus + e2e gate (P2 T8)"
```

---

## Post-implementation

- **dual-review (兩輪制):** P2 is pure FE + backend TS (no Move) → R1 codex generic + R2 project rules (backend.md/test.md monkey coverage). The `preSignValidate` security boundary is the must-review unit. No Move dual-review override needed.
- Update `tasks/progress.md` + `tasks/lessons.md` with the Task 0 transport verdict and any SDK drift found.
- Suggest a fresh chat before P3 (zkLogin/Enoki + Verifier's Eye).
