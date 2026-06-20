import { Transaction } from '@mysten/sui/transactions';
import { useSignAndExecuteTransaction, useCurrentAccount } from '@mysten/dapp-kit';
import { preSignValidate } from './validate';
import { signWithGuard, type SignerAdapter, type SignResult } from './SignerAdapter';

export { PreSignRejection } from './SignerAdapter';

export function useWalletSigner(): SignerAdapter {
  const account = useCurrentAccount();
  const { mutateAsync } = useSignAndExecuteTransaction();
  return {
    kind: 'wallet',
    async signAndExecute(unsignedPtb, ctx) {
      const execute = async (ptb: string): Promise<SignResult> => {
        const res = await mutateAsync({
          transaction: Transaction.from(ptb),
        });
        return { digest: res.digest, rawEffects: (res as any).rawEffects };
      };
      // Override walletChains with live wallet chains for the network check
      const liveCtx = { ...ctx, walletChains: account?.chains ?? [] };
      return signWithGuard(unsignedPtb, liveCtx, preSignValidate, execute);
    },
  };
}
