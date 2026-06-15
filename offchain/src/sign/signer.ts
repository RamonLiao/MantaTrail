import type { Transaction } from '@mysten/sui/transactions';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { SuiGrpcClient } from '@mysten/sui/grpc';

export interface Signer {
  /** Production path: serialize an unsigned PTB; wallet fills gas + sender, then signs. */
  buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }>;
}

export interface SubmitSigner extends Signer {
  /** Dev/demo path: sign with the deployer key and submit. */
  signAndSubmit(tx: Transaction): Promise<{ digest: string; createdCount: number }>;
}

/** Non-custodial default — never touches keys, gas, or sender. */
export class UnsignedReturnSigner implements Signer {
  async buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }> {
    return { unsignedPtb: await tx.toJSON() };
  }
}

/** Dev/demo signer: deployer keypair signs + submits. NOT for production. */
export class DeployerKeySigner implements SubmitSigner {
  constructor(
    private readonly client: SuiGrpcClient,
    private readonly keypair: Ed25519Keypair,
  ) {}

  async buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }> {
    return { unsignedPtb: await tx.toJSON() };
  }

  async signAndSubmit(tx: Transaction): Promise<{ digest: string; createdCount: number }> {
    tx.setSenderIfNotSet(this.keypair.toSuiAddress());
    const bytes = await tx.build({ client: this.client });
    // keypair.signTransaction returns { bytes, signature }
    const { signature } = await this.keypair.signTransaction(bytes);
    // executeTransaction returns a discriminated union: { $kind, Transaction, FailedTransaction }
    // TODO(e2e): confirm gRPC shape — verify effects.changedObjects structure at runtime
    const res = await this.client.executeTransaction({
      transaction: bytes,
      signatures: [signature],
      include: { effects: true },
    });
    const txData = res.$kind === 'Transaction' ? res.Transaction : res.FailedTransaction!;
    const effects = txData.effects;
    const createdCount =
      effects?.changedObjects.filter((o) => o.idOperation === 'Created').length ?? 0;
    return { digest: txData.digest, createdCount };
  }
}
