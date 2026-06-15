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
import { Transaction } from '@mysten/sui/transactions';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { BacktesterClient } from './backtester/client.ts';
import { DeployerKeySigner } from './sign/signer.ts';
import { runBacktestPipeline, type ArtifactReader } from './pipeline/backtest.ts';

function reqEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env: ${name}`);
  return v;
}

// TODO(e2e): confirm canonical Walrus blob-id encoding via the sui-walrus skill on the real run.
// Best-guess: Walrus blob ids are 256-bit, base64url-encoded. Decode to 32 raw bytes.
function walrusBlobIdToBytes(blobId: string): Uint8Array {
  const b64 = blobId.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = new Uint8Array(Buffer.from(b64, 'base64'));
  if (bytes.length !== 32) {
    throw new Error(`expected 32-byte Walrus blob id, got ${bytes.length} from "${blobId}" (confirm encoding)`);
  }
  return bytes;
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
  // CONFIRMED on testnet (2026-06-15): gRPC `object.json` returns the Move
  // vector<u8> fields as STANDARD base64 strings (with `=` padding), not number[].
  // Decode to 32 raw bytes, then re-encode: blob-id as URL-safe base64 (the
  // canonical Walrus id the aggregator serves), content-hash as hex.
  const reader: ArtifactReader = {
    async read(objectId) {
      const res = await client.core.getObject({ objectId, include: { json: true } });
      const fields = (res.object.json ?? {}) as Record<string, string | undefined>;
      const blobIdB64 = fields.walrus_blob_id;
      const hashB64 = fields.content_hash;
      if (!blobIdB64 || !hashB64) {
        throw new Error(`artifact ${objectId} missing walrus_blob_id/content_hash`);
      }
      const blobIdBytes = Buffer.from(blobIdB64, 'base64');
      const hashBytes = Buffer.from(hashB64, 'base64');
      if (blobIdBytes.length !== 32 || hashBytes.length !== 32) {
        throw new Error(
          `artifact ${objectId} bad field lengths: blobId=${blobIdBytes.length} hash=${hashBytes.length} (expected 32/32)`,
        );
      }
      return {
        walrusBlobId: blobIdBytes.toString('base64url'),
        contentHash: hashBytes.toString('hex'),
      };
    },
  };

  const backtester = new BacktesterClient({ baseUrl: reqEnv('BACKTESTER_URL') });
  const signer = new DeployerKeySigner(client, keypair);

  const result = await runBacktestPipeline(
    { packageId, memberCapId, datasetId, strategyId, params: { fast: 3, slow: 8 }, seed: 42 },
    {
      reader,
      backtester,
      walrusBlobIdToBytes,
    },
  );

  // Submit the exact tx the pipeline built + validated (byte-identical), not a rebuild.
  const tx = Transaction.from(result.unsignedPtb);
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
