import { useState, useEffect, useRef } from 'react';
import { buildAllowlist } from '../signing/validate';
import { createTxMachine, transition, persist, loadPending, clearPending, canStartRun, type TxState } from '../signing/txLifecycle';
import { useWalletSigner } from '../signing/useWalletSigner';
import { pollIndexedArtifact } from '../signing/pollIndexed';
import { runBacktest as apiRunBacktest, getArtifactsByDigest } from '../api/indexer';
import type { RunParams } from './BacktestForm';

export interface LoopDeps {
  runBacktest: (b: { datasetId: string; strategyId: string; params: Record<string, unknown> }) => Promise<any>;
  signAndExecute: (unsignedPtb: string, ctx: any) => Promise<{ digest: string }>;
  pollIndexed: (digest: string) => Promise<string>;
  onState: (s: TxState) => void;
  packageId: string;
  workspaceId: string;
  memberCapId: string;
}

export async function runClosedLoop(
  deps: LoopDeps,
  params: { datasetId: string; strategyId: string; params: Record<string, unknown> },
): Promise<{ artifactId: string; digest: string }> {
  let s = createTxMachine(`${params.datasetId}:${params.strategyId}:${Object.values(params.params).join(',')}`);
  const advance = (ev: any) => { s = transition(s, ev); deps.onState(s); };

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
  const lastParamsRef = useRef<RunParams | null>(null);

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
        clearPending();
      }).catch((err) => {
        const msg = String(err);
        setState((s) =>
          /timeout/i.test(msg)
            ? transition(s, { type: 'timeout', error: msg })
            : transition(s, { type: 'error', error: msg }),
        );
      });
    }
  }, []);

  async function run(params: RunParams) {
    // Double-mint re-entrancy guard: ignore the call unless we're at a
    // terminal/idle stage. A second click mid-flight would otherwise run a
    // second full loop → second mint (no on-chain dedup).
    if (!canStartRun(state.stage)) return;
    lastParamsRef.current = params;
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
          onState: setState,
          packageId: PKG_ID,
          workspaceId: WS_ID,
          memberCapId: MEMBER_CAP_ID,
        },
        params,
      );
      clearPending();
    } catch (err) {
      const msg = String(err);
      setState((s) =>
        /timeout/i.test(msg)
          ? transition(s, { type: 'timeout', error: msg })
          : transition(s, { type: 'error', error: msg }),
      );
    }
  }

  return { state, run, lastParams: lastParamsRef.current };
}
