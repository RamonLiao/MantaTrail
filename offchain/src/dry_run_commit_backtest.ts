/**
 * Dry-run the commit_backtest PTB against testnet (no signing, no gas spent).
 *
 * Required env (all real ids — package is not deployed yet, so this fails loud
 * until you publish quantlab and create a workspace/artifacts):
 *   PACKAGE_ID    published quantlab package id
 *   MEMBER_CAP    your MemberCap object id
 *   DATASET_ID    a frozen dataset Artifact id (older than the result)
 *   STRATEGY_ID   a frozen strategy Artifact id (older than the result)
 *   SENDER        the address that owns MEMBER_CAP (dry-run needs a sender)
 * Optional:
 *   SUI_RPC       gRPC base url (default testnet)
 */
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { buildCommitBacktest } from './commit_backtest.ts';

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
  const sender = reqEnv('SENDER');

  const client = new SuiGrpcClient({
    network: 'testnet',
    baseUrl: process.env.SUI_RPC ?? 'https://fullnode.testnet.sui.io:443',
  });

  // Deterministic placeholder blob/hash (32B) — replace with real Walrus output.
  const walrusBlobId = new Uint8Array(32).fill(0xab);
  const contentHash = new Uint8Array(32).fill(0xcd);

  const tx = buildCommitBacktest({
    packageId,
    memberCapId,
    datasetId,
    strategyId,
    walrusBlobId,
    contentHash,
    metadata: JSON.stringify({ name: 'dry-run backtest', seed: 42 }),
    encrypted: false,
    sealId: new Uint8Array(0),
  });
  tx.setSender(sender);

  const txBytes = await tx.build({ client });
  const sim = await client.core.simulateTransaction({
    transaction: txBytes,
    include: { effects: true, events: true },
  });

  // simulateTransaction returns a discriminated union on $kind.
  const txn = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
  const status = txn.effects.status;
  console.log('status:', JSON.stringify(status, null, 2));
  if (sim.$kind !== 'Transaction' || !status.success) {
    throw new Error(`dry-run aborted: ${JSON.stringify(status.error)}`);
  }
  const created = txn.effects.changedObjects.filter((o) => o.idOperation === 'Created');
  console.log('created objects:', created.length); // expect 3: result + 2 edges
  console.log('events:', txn.events.length); // expect 3: ArtifactCreated + 2 LineageEdgeCreated
  console.log('✅ dry-run passed');
}

main().catch((e) => {
  console.error('❌', e instanceof Error ? e.message : e);
  process.exit(1);
});
