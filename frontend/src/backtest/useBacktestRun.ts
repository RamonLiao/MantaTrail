import { useState, useEffect } from 'react';
import { buildAllowlist } from '../signing/validate';
import { createTxMachine, transition, persist, loadPending, type TxState } from '../signing/txLifecycle';
import { useWalletSigner } from '../signing/useWalletSigner';
import { pollIndexedArtifact } from '../signing/pollIndexed';
import { runBacktest as apiRunBacktest, getArtifactsByDigest } from '../api/indexer';
import type { RunParams } from './BacktestForm';

export interface LoopDeps {
  runBacktest: (b: { datasetId: string; strategyId: string; params: Record<string, unknown> }) => Promise<any>;
  signAndExecute: (unsignedPtb: string, ctx: any) => Promise<{ digest: string }>;
  pollIndexed: (digest: string) => Promise<string>;
  onStage: (stage: string) => void;
  packageId: string;
  workspaceId: string;
  memberCapId: string;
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
    walletChains: [] as string[],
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

const PKG_ID = import.meta.env.VITE_PACKAGE_ID ?? '';
const WS_ID = import.meta.env.VITE_WORKSPACE_ID ?? '';
const MEMBER_CAP_ID = import.meta.env.VITE_MEMBER_CAP_ID ?? '';

export function useBacktestRun() {
  const signer = useWalletSigner();
  const [state, setState] = useState<TxState>(() => createTxMachine(''));

  useEffect(() => {
    const pending = loadPending();
    if (pending?.stage === 'submitted' && pending.digest) {
      const digest = pending.digest;
      setState(pending);
      pollIndexedArtifact(digest, {
        fetchByDigest: getArtifactsByDigest,
        intervalMs: 3000,
        timeoutMs: 120_000,
      }).then((artifactId) => {
        setState((s) => transition(s, { type: 'indexed', artifactId }));
      }).catch((err) => {
        setState((s) => transition(s, { type: 'error', error: String(err) }));
      });
    }
  }, []);

  async function run(params: RunParams) {
    setState(createTxMachine(`${params.datasetId}:${params.strategyId}`));
    try {
      await runClosedLoop(
        {
          runBacktest: apiRunBacktest,
          signAndExecute: (ptb, ctx) => signer.signAndExecute(ptb, ctx),
          pollIndexed: (digest) =>
            pollIndexedArtifact(digest, {
              fetchByDigest: getArtifactsByDigest,
              intervalMs: 3000,
              timeoutMs: 120_000,
            }),
          onStage: (stage) => setState((s) => ({ ...s, stage: stage as any })),
          packageId: PKG_ID,
          workspaceId: WS_ID,
          memberCapId: MEMBER_CAP_ID,
        },
        params,
      );
    } catch (err) {
      setState((s) => transition(s, { type: 'error', error: String(err) }));
    }
  }

  return { state, run };
}
