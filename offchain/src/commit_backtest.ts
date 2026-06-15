/**
 * One-PTB `commit_backtest` builder.
 *
 * Composes, atomically in a single Programmable Transaction Block:
 *   1. artifact::mint        -> a KIND_RESULT artifact (the backtest result)
 *   2. lineage::add_edge     -> dataset  --TF_BACKTEST--> result
 *   3. lineage::add_edge     -> strategy --TF_BACKTEST--> result
 *   4. public_freeze_object  -> freeze result + both edges (immutable, globally readable)
 *
 * Why off-chain PTB and not an on-chain entry fn: `mint`/`add_edge` already enforce
 * every invariant (workspace match, look-ahead temporal guard, kind/length ranges).
 * An entry fn would add zero safety and only hardcode the shape. The Move modules
 * are explicitly designed to return *owned* objects and let the PTB freeze them
 * (see artifact.move / lineage.move module docs). This is that PTB.
 *
 * Ordering note (PTB hot-potato): the two edges borrow `&result`, so both
 * `add_edge` calls MUST precede `public_freeze_object(result)`, which consumes it.
 */
import { Transaction } from '@mysten/sui/transactions';

// Mirror of the on-chain constants (artifact.move / lineage.move).
const KIND_RESULT = 2; // artifact::KIND_RESULT
const TF_BACKTEST = 1; // lineage::TF_BACKTEST

const HASH_LEN = 32; // artifact::HASH_LEN (content_hash & walrus_blob_id)
const MAX_METADATA_BYTES = 512; // artifact::MAX_METADATA_BYTES

export interface CommitBacktestParams {
  /** Published quantlab package id (0x...). */
  packageId: string;
  /** Caller's MemberCap object id (owned). Authorizes mint + both edges. */
  memberCapId: string;
  /** Frozen dataset Artifact object id (the `from` of edge 1). */
  datasetId: string;
  /** Frozen strategy Artifact object id (the `from` of edge 2). */
  strategyId: string;
  /** 32-byte Walrus blob id of the result blob. */
  walrusBlobId: Uint8Array;
  /** 32-byte sha256 of the canonical result blob bytes. */
  contentHash: Uint8Array;
  /** ≤512-byte JSON metadata (name, run id, seed, ...). */
  metadata: string;
  /** True if the result blob is Seal ciphertext. */
  encrypted: boolean;
  /** Seal identity bytes; MUST be empty when `encrypted` is false. */
  sealId: Uint8Array;
}

function assertLen(name: string, bytes: Uint8Array, len: number): void {
  if (bytes.length !== len) {
    throw new Error(`${name} must be exactly ${len} bytes, got ${bytes.length}`);
  }
}

/**
 * Append the commit_backtest commands to `tx` (or a fresh tx) and return it.
 * Pass an existing `tx` to compose with other commands; omit to get a standalone one.
 *
 * Client-side validation fails fast on length/range so a bad call never reaches
 * the chain; the contract re-checks identically (defense in depth).
 */
export function buildCommitBacktest(
  params: CommitBacktestParams,
  tx: Transaction = new Transaction(),
): Transaction {
  const {
    packageId,
    memberCapId,
    datasetId,
    strategyId,
    walrusBlobId,
    contentHash,
    metadata,
    encrypted,
    sealId,
  } = params;

  // --- fail-fast guards (mirror artifact::mint asserts) ---
  assertLen('walrusBlobId', walrusBlobId, HASH_LEN);
  assertLen('contentHash', contentHash, HASH_LEN);
  if (new TextEncoder().encode(metadata).length > MAX_METADATA_BYTES) {
    throw new Error(`metadata exceeds ${MAX_METADATA_BYTES} bytes`);
  }
  if (!encrypted && sealId.length !== 0) {
    throw new Error('sealId must be empty when encrypted is false');
  }
  if (datasetId === strategyId) {
    throw new Error('datasetId and strategyId must be distinct artifacts');
  }

  const cap = tx.object(memberCapId);
  const clock = tx.object.clock();
  const artifactType = `${packageId}::artifact::Artifact`;
  const edgeType = `${packageId}::lineage::LineageEdge`;

  // 1. mint the result artifact (owned, returned by value)
  const result = tx.moveCall({
    target: `${packageId}::artifact::mint`,
    arguments: [
      cap,
      tx.pure.vector('u8', Array.from(walrusBlobId)),
      tx.pure.vector('u8', Array.from(contentHash)),
      tx.pure.u8(KIND_RESULT),
      tx.pure.string(metadata),
      tx.pure.bool(encrypted),
      tx.pure.vector('u8', Array.from(sealId)),
      clock,
    ],
  });

  // 2. dataset --TF_BACKTEST--> result
  const edgeFromDataset = tx.moveCall({
    target: `${packageId}::lineage::add_edge`,
    arguments: [cap, tx.object(datasetId), result, tx.pure.u8(TF_BACKTEST), clock],
  });

  // 3. strategy --TF_BACKTEST--> result
  const edgeFromStrategy = tx.moveCall({
    target: `${packageId}::lineage::add_edge`,
    arguments: [cap, tx.object(strategyId), result, tx.pure.u8(TF_BACKTEST), clock],
  });

  // 4. freeze all three (result last among its borrowers — edges already created above)
  tx.moveCall({
    target: '0x2::transfer::public_freeze_object',
    typeArguments: [artifactType],
    arguments: [result],
  });
  tx.moveCall({
    target: '0x2::transfer::public_freeze_object',
    typeArguments: [edgeType],
    arguments: [edgeFromDataset],
  });
  tx.moveCall({
    target: '0x2::transfer::public_freeze_object',
    typeArguments: [edgeType],
    arguments: [edgeFromStrategy],
  });

  return tx;
}
