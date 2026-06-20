export type TxStage =
  | 'idle' | 'building' | 'awaiting-signature' | 'submitted'
  | 'finalized' | 'indexed' | 'focused' | 'error' | 'timeout';

export interface TxState {
  stage: TxStage; idempotencyKey: string;
  digest?: string; artifactId?: string; error?: string;
}
export type TxEvent =
  | { type: 'build' } | { type: 'request-signature' }
  | { type: 'submitted'; digest: string } | { type: 'finalized' }
  | { type: 'indexed'; artifactId: string } | { type: 'focus' }
  | { type: 'error'; error: string } | { type: 'timeout'; error: string };

export function createTxMachine(idempotencyKey: string): TxState {
  return { stage: 'idle', idempotencyKey };
}

// Double-mint re-entrancy guard: a fresh closed-loop run may ONLY start from a
// terminal/idle stage. Returning false for any in-flight stage is the sole
// protection against a second signAndExecute → second commit_backtest mint
// (the on-chain side has no dedup). See useBacktestRun.run.
export function canStartRun(stage: TxStage): boolean {
  return stage === 'idle' || stage === 'indexed' || stage === 'focused'
    || stage === 'error' || stage === 'timeout';
}

export function transition(s: TxState, ev: TxEvent): TxState {
  if (ev.type === 'error') return { ...s, stage: 'error', error: ev.error };
  if (ev.type === 'timeout') return { ...s, stage: 'timeout', error: ev.error };
  switch (ev.type) {
    case 'build':
      return s.stage === 'idle' ? { ...s, stage: 'building' } : s;
    case 'request-signature':
      // single-flight: only from building; ignore once submitted (double-click guard)
      return s.stage === 'building' ? { ...s, stage: 'awaiting-signature' } : s;
    case 'submitted':
      return s.stage === 'awaiting-signature' ? { ...s, stage: 'submitted', digest: ev.digest } : s;
    case 'finalized':
      return s.stage === 'submitted' ? { ...s, stage: 'finalized' } : s;
    case 'indexed':
      return s.stage === 'finalized' ? { ...s, stage: 'indexed', artifactId: ev.artifactId } : s;
    case 'focus':
      return s.stage === 'indexed' ? { ...s, stage: 'focused' } : s;
    default:
      return s;
  }
}

const KEY = 'quantlab.pendingTx';
export function persist(s: TxState): void {
  if (s.digest) localStorage.setItem(KEY, JSON.stringify(s));
}
export function loadPending(): TxState | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as TxState; } catch { return null; }
}
export function clearPending(): void { localStorage.removeItem(KEY); }
