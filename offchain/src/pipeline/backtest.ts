import { buildCommitBacktest } from '../commit_backtest.ts';
import { hexToBytes } from '../hash/canonical.ts';
import type { BacktesterClient } from '../backtester/client.ts';
import type { BacktestStats } from '../backtester/types.ts';
import type { Signer } from '../sign/signer.ts';

export interface ArtifactRef {
  /** Walrus blob id string stored in the Artifact. */
  walrusBlobId: string;
  /** 32-byte content hash, hex. */
  contentHash: string;
}

export interface ArtifactReader {
  read(objectId: string): Promise<ArtifactRef>;
}

export interface PipelineParams {
  packageId: string;
  memberCapId: string;
  datasetId: string;
  strategyId: string;
  params: Record<string, unknown>;
  seed: number;
}

export interface PipelineDeps {
  reader: ArtifactReader;
  backtester: BacktesterClient;
  /** Convert a Walrus blob-id string into the 32-byte id the Move artifact stores. */
  walrusBlobIdToBytes: (blobId: string) => Uint8Array;
  /** Defaults to unsigned-return; injected for dev/demo. */
  signer?: Signer;
}

export interface PipelineResult {
  unsignedPtb: string;
  resultBlobId: string;
  resultContentHash: string;
  stats: BacktestStats;
}

export async function runBacktestPipeline(
  p: PipelineParams,
  deps: PipelineDeps,
): Promise<PipelineResult> {
  if (p.datasetId === p.strategyId) {
    throw new Error('datasetId and strategyId must be distinct');
  }

  const [dataset, strategy] = await Promise.all([
    deps.reader.read(p.datasetId),
    deps.reader.read(p.strategyId),
  ]);

  const run = await deps.backtester.run({
    datasetBlobId: dataset.walrusBlobId,
    datasetContentHash: dataset.contentHash,
    strategyBlobId: strategy.walrusBlobId,
    strategyContentHash: strategy.contentHash,
    params: p.params,
    seed: p.seed,
  });

  const tx = buildCommitBacktest({
    packageId: p.packageId,
    memberCapId: p.memberCapId,
    datasetId: p.datasetId,
    strategyId: p.strategyId,
    walrusBlobId: deps.walrusBlobIdToBytes(run.resultBlobId),
    contentHash: hexToBytes(run.resultContentHash),
    metadata: run.metadata,
    encrypted: false,
    sealId: new Uint8Array(0),
  });

  const signer = deps.signer ?? {
    async buildOnly(t: import('@mysten/sui/transactions').Transaction) {
      return { unsignedPtb: await t.toJSON() };
    },
  };
  const { unsignedPtb } = await signer.buildOnly(tx);

  return {
    unsignedPtb,
    resultBlobId: run.resultBlobId,
    resultContentHash: run.resultContentHash,
    stats: run.stats,
  };
}
