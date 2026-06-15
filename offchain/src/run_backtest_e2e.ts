/**
 * End-to-end: read NEW-package DATASET/STRATEGY fixtures, run the backtester,
 * commit the result with the deployer key, against real testnet.
 *
 * Required env (set -a; source offchain/.env; set +a):
 *   PACKAGE_ID MEMBER_CAP DATASET_ID STRATEGY_ID DEPLOYER_SK
 *   WALRUS_PUBLISHER_URL WALRUS_AGGREGATOR_URL BACKTESTER_URL
 * Optional: SUI_RPC (default testnet gRPC)
 *
 * NOTE: this is a deferred MANUAL gate — it hits live testnet + a live Python
 * backtester + Walrus. It is not run in CI/tests; it only needs to typecheck.
 */
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { BacktesterClient } from './backtester/client.ts';
import { DeployerKeySigner } from './sign/signer.ts';
import { runBacktestPipeline, type ArtifactReader } from './pipeline/backtest.ts';
import { buildCommitBacktest } from './commit_backtest.ts';
import { hexToBytes } from './hash/canonical.ts';

function reqEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env: ${name}`);
  return v;
}

async function main(): Promise<void> {
  const packageId = reqEnv('PACKAGE_ID');
  const memberCapId = reqEnv('MEMBER_CAP');
  const datasetId = reqEnv('DATASET_ID');
  const strategyId = reqEnv('STRATEGY_ID');

  const client = new SuiGrpcClient({
    network: 'testnet',
    baseUrl: process.env.SUI_RPC ?? 'https://fullnode.testnet.sui.io:443',
  });
  const { secretKey } = decodeSuiPrivateKey(reqEnv('DEPLOYER_SK'));
  const keypair = Ed25519Keypair.fromSecretKey(secretKey);

  // Real gRPC artifact reader — reads the Move Artifact fields.
  // gRPC exposes the struct as a JSON record under `object.json` (request it via
  // include). The exact key casing of the Move fields (walrus_blob_id / content_hash)
  // and whether bytes arrive as number[] vs base64 string is gRPC-impl-specific.
  // TODO(e2e): confirm `object.json` field names + byte encoding on real run.
  const reader: ArtifactReader = {
    async read(objectId) {
      const res = await client.core.getObject({ objectId, include: { json: true } });
      const fields = (res.object.json ?? {}) as Record<string, number[] | undefined>;
      const blobIdBytes = fields.walrus_blob_id;
      const hashBytes = fields.content_hash;
      if (!blobIdBytes || !hashBytes) {
        throw new Error(`artifact ${objectId} missing walrus_blob_id/content_hash`);
      }
      return {
        walrusBlobId: Buffer.from(blobIdBytes).toString('hex'),
        contentHash: Buffer.from(hashBytes).toString('hex'),
      };
    },
  };

  const backtester = new BacktesterClient({ baseUrl: reqEnv('BACKTESTER_URL') });
  const signer = new DeployerKeySigner(client, keypair);

  // TODO(e2e): confirm canonical Walrus blob-id -> 32B encoding on real run.
  const result = await runBacktestPipeline(
    { packageId, memberCapId, datasetId, strategyId, params: { fast: 3, slow: 8 }, seed: 42 },
    {
      reader,
      backtester,
      walrusBlobIdToBytes: (id) => hexToBytes(id.padEnd(64, '0').slice(0, 64)),
    },
  );

  // Re-build the same PTB and submit with the deployer key.
  const tx = buildCommitBacktest({
    packageId,
    memberCapId,
    datasetId,
    strategyId,
    walrusBlobId: hexToBytes(result.resultContentHash),
    contentHash: hexToBytes(result.resultContentHash),
    metadata: JSON.stringify({ seed: 42 }),
    encrypted: false,
    sealId: new Uint8Array(0),
  });
  const submitted = await signer.signAndSubmit(tx);
  console.log('digest:', submitted.digest);
  console.log('created objects:', submitted.createdCount); // expect 3
  console.log('stats:', result.stats);
  console.log('e2e passed');
}

main().catch((e) => {
  console.error('e2e failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
