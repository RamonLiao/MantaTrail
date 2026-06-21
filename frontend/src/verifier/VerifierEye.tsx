import { useVerify, type VerifyArtifact } from './useVerify';
import { VerifyBadge } from './VerifyBadge';
import { firstDiffIndex } from './hashDiff';

function HashChars({ hex, diffFrom }: { hex: string; diffFrom?: string }) {
  const d = diffFrom != null ? firstDiffIndex(hex, diffFrom) : -1;
  return (
    <span className="font-mono tabular-nums tracking-tight">
      {Array.from(hex, (c, i) => (
        <span key={i} data-diff={d >= 0 && i >= d ? String(i - d) : undefined}
          className={d >= 0 && i >= d ? 'text-red-400' : ''}>{c}</span>
      ))}
    </span>
  );
}

export function VerifierEye({ artifact }: { artifact: VerifyArtifact }) {
  const { outcome, reverify } = useVerify(artifact);
  const { state, recomputedHex, byteCount, verifiedAtMs } = outcome;
  const matched = state.blob === 'ok' && state.integrity === 'match';
  return (
    <div className="space-y-2 rounded-md border border-white/10 bg-black/30 p-3">
      <div className="flex items-center justify-between">
        <VerifyBadge verifyState={state} />
        <button onClick={reverify} className="rounded border border-cyan-400/40 px-2 py-0.5 text-xs text-cyan-300 hover:bg-cyan-400/10">
          Verify
        </button>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <span className="text-white/50">on-chain expected</span>
        <span data-testid="row-onchain"><HashChars hex={artifact.contentHashHex} /></span>
        <span className="text-white/50">walrus blob</span>
        <span data-testid="row-blob" className="font-mono text-white/70">
          {artifact.walrusBlobIdHex.slice(0, 12)}… ({byteCount} bytes)
        </span>
        <span className="text-white/50">recomputed in your browser</span>
        <span data-testid="row-recomputed">
          {recomputedHex
            ? <HashChars hex={recomputedHex} diffFrom={state.integrity === 'mismatch' ? artifact.contentHashHex : undefined} />
            : <span className="text-white/30">—</span>}
        </span>
      </div>
      {matched && <div className="h-px w-full bg-cyan-400/60" />}
      {verifiedAtMs && matched && <div className="text-[10px] text-white/40">verified just now</div>}
    </div>
  );
}
