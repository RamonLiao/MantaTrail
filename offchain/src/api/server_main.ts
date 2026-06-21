/**
 * HTTP entrypoint for the backtester API (`npm run serve`).
 *
 * Wires the real on-chain reader + Python backtester into `buildServer`, which
 * returns an UNSIGNED PTB. No signer here on purpose: the browser wallet signs
 * (non-custodial, PRD G3). So this process needs NO private key — only read
 * access (gRPC) + the backtester URL.
 *
 * Env: PACKAGE_ID, MEMBER_CAP, BACKTESTER_URL, [SUI_RPC], [API_PORT],
 *      [API_CORS_ORIGIN].
 */
import cors from '@fastify/cors';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { BacktesterClient } from '../backtester/client.ts';
import { runBacktestPipeline, type ArtifactReader } from '../pipeline/backtest.ts';
import { buildServer } from './server.ts';

function reqEnv(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
}

/** Walrus blob-id (URL-safe base64, 43 char) -> the 32 raw bytes stored on-chain. */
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
  const backtesterUrl = reqEnv('BACKTESTER_URL');

  const client = new SuiGrpcClient({
    network: 'testnet',
    baseUrl: process.env.SUI_RPC ?? 'https://fullnode.testnet.sui.io:443',
  });

  // gRPC `object.json` returns Move vector<u8> fields as STANDARD base64 strings
  // (confirmed testnet 2026-06-15). Decode to 32 bytes, re-encode blob-id as
  // URL-safe base64 (canonical Walrus id) + content-hash as hex. Fail loud on
  // bad lengths so a malformed artifact can't poison the pipeline silently.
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

  const backtester = new BacktesterClient({ baseUrl: backtesterUrl });

  const app = buildServer({
    packageId,
    memberCapId,
    runPipeline: (p) => runBacktestPipeline(p, { reader, backtester, walrusBlobIdToBytes }),
  });

  // Browser frontend is a separate origin -> must reflect it or preflight blocks
  // POST /backtest/run. No auth/cookies (wallet signs client-side) so reflecting
  // any origin is safe. Mirrors the indexer reader's CORS (lesson 2026-06-20).
  await app.register(cors, { origin: process.env.API_CORS_ORIGIN ?? true });

  const port = Number(process.env.API_PORT ?? '3001');
  await app.listen({ port, host: '127.0.0.1' });
  console.log(`backtester API listening on http://127.0.0.1:${port}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
