/**
 * R4 check — does the real Seal key server enforce owned-object ownership during its
 * `onlyTransactionKind` dry-run of `signal_market::seal_approve`?
 *
 * `seal_approve(id, sub: &Subscription, listing, clock)` checks listing-binding, prefix
 * and expiry — but NOT `sub.subscriber == sender`. The Move test_scenario can't probe this
 * (take_from_sender enforces ownership off-policy). So we ask the live key servers directly:
 *
 *   - POSITIVE control: the legit owner of the Subscription decrypts → must SUCCEED.
 *   - R4 ATTACK: a different address references the victim's Subscription object id in its own
 *     seal_approve PTB and tries to decrypt → if it SUCCEEDS, R4 is exploitable (the policy alone
 *     is insufficient; key servers do not check owned-object ownership in dry-run). If it FAILS,
 *     the infra enforces ownership and R4 is mitigated at the key-server layer.
 *
 * Requires fixtures already on-chain (see tasks/progress.md) and DEPLOYER_SK in env
 * (the Subscription owner). Run:
 *   set -a; source .env; set +a
 *   DEPLOYER_SK=$(sui keytool export --key-identity $SENDER --json | python3 -c 'import sys,json;print(json.load(sys.stdin)["exportedPrivateKey"])') \
 *     node --import tsx src/seal_r4_check.ts
 */
import { SuiJsonRpcClient } from '@mysten/sui/jsonRpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { fromHex } from '@mysten/sui/utils';
import { SealClient, SessionKey } from '@mysten/seal';

// --- fixtures (testnet) ---
const PACKAGE_ID = reqEnv('PACKAGE_ID');
const LISTING_ID = process.env.LISTING_ID ?? '0x4b3cf58cd9afd55378094df3a6c183590e311246968143081d82d93a9f099129';
const SUBSCRIPTION_ID = process.env.SUBSCRIPTION_ID ?? '0xbdceea4888ff87ef8ea35ddce7f7c6cb1302612ba93717c061e9cef4fb5bfcf7';
const SEAL_PREFIX_HEX = '01020304'; // listing.seal_id_prefix
const DEPLOYER_SK = reqEnv('DEPLOYER_SK'); // Subscription owner (victim)

// Independent verified testnet key servers (docs/content/UsingSeal.mdx).
const KEY_SERVERS = [
  '0x73d05d62c18d9374e3ea529e8e0ed6161da1a141a94d3f76ae3fe4e99356db75',
  '0xf5d14a81a982144ae441cd7d64b09027f116a468bd36e7eca494f750591623c8',
];
const THRESHOLD = 1; // most sensitive: any single server releasing to the attacker = exploit

function reqEnv(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
}

const suiClient = new SuiJsonRpcClient({
  network: 'testnet',
  url: 'https://fullnode.testnet.sui.io:443',
});

// IMPORTANT: SealClient caches derived key shares per `id` in-process. Reusing one
// client across victim+attacker would let the attacker's decrypt hit the cache instead
// of re-running the on-chain policy — a false "exploit". Each party gets a fresh client.
function newSealClient() {
  return new SealClient({
    suiClient,
    serverConfigs: KEY_SERVERS.map((objectId) => ({ objectId, weight: 1 })),
    verifyKeyServers: true,
    timeout: 15_000,
  });
}
const encClient = newSealClient(); // used only to produce the ciphertext

// Build the seal_approve TransactionKind for a given Subscription object id.
async function approveTxBytes(idHex: string, subId: string): Promise<Uint8Array> {
  const tx = new Transaction();
  tx.moveCall({
    target: `${PACKAGE_ID}::signal_market::seal_approve`,
    arguments: [
      tx.pure.vector('u8', Array.from(fromHex(idHex))),
      tx.object(subId),
      tx.object(LISTING_ID),
      tx.object('0x6'),
    ],
  });
  return await tx.build({ client: suiClient, onlyTransactionKind: true });
}

async function trySession(label: string, signer: Ed25519Keypair, subId: string, idHex: string, blob: Uint8Array) {
  const address = signer.toSuiAddress();
  const sessionKey = await SessionKey.create({ address, packageId: PACKAGE_ID, ttlMin: 10, signer, suiClient });
  const txBytes = await approveTxBytes(idHex, subId);
  const sealClient = newSealClient(); // fresh cache per party — forces a real key-server round-trip
  try {
    const pt = await sealClient.decrypt({ data: blob, sessionKey, txBytes });
    console.log(`  [${label}] address=${address}`);
    console.log(`  [${label}] DECRYPT SUCCEEDED → plaintext="${new TextDecoder().decode(pt)}"`);
    return true;
  } catch (e: any) {
    console.log(`  [${label}] address=${address}`);
    console.log(`  [${label}] DECRYPT DENIED → ${e?.constructor?.name}: ${e?.message ?? e}`);
    return false;
  }
}

async function main() {
  const victim = Ed25519Keypair.fromSecretKey(DEPLOYER_SK);
  const attacker = Ed25519Keypair.generate();

  // Encrypt under id = prefix || nonce so is_prefix(prefix, id) holds.
  const idHex = SEAL_PREFIX_HEX + 'cafe';
  const { encryptedObject } = await encClient.encrypt({
    threshold: THRESHOLD,
    packageId: PACKAGE_ID,
    id: idHex,
    data: new TextEncoder().encode('quantlab-r4-secret'),
  });
  console.log(`Encrypted ${encryptedObject.length}B under id=0x${idHex}, threshold=${THRESHOLD}\n`);

  console.log('=== POSITIVE control: Subscription owner decrypts ===');
  const ownerOk = await trySession('owner', victim, SUBSCRIPTION_ID, idHex, encryptedObject);

  console.log('\n=== R4 ATTACK: non-owner references victim Subscription ===');
  const attackOk = await trySession('attacker', attacker, SUBSCRIPTION_ID, idHex, encryptedObject);

  console.log('\n=== VERDICT ===');
  if (!ownerOk) {
    console.log('INCONCLUSIVE: positive control failed — setup/liveness issue, not a security result.');
    process.exit(2);
  }
  if (attackOk) {
    console.log('R4 EXPLOITABLE: key servers released a share to a non-owner. seal_approve MUST bind requester.');
    process.exit(1);
  }
  console.log('R4 MITIGATED at key-server layer: non-owner was denied. Still recommend in-policy binding for defense-in-depth.');
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(3);
});
