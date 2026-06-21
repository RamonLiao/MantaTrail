import { useCallback, useEffect, useState } from 'react';
import { fetchBlob } from './walrusBlob';
import { hashInWorker } from './workerClient';
import { maybeTamperHex } from './tamperDemo';
import { INITIAL_VERIFY_STATE, type VerifyState } from './verifyState';

export interface VerifyOutcome {
  state: VerifyState;
  recomputedHex: string | null;
  byteCount: number;
  verifiedAtMs: number | null;
}

export interface VerifyArtifact {
  artifactId: string;
  walrusBlobIdHex: string;
  contentHashHex: string;
}

const INITIAL: VerifyOutcome = { state: INITIAL_VERIFY_STATE, recomputedHex: null, byteCount: 0, verifiedAtMs: null };

export function useVerify(artifact: VerifyArtifact) {
  const [outcome, setOutcome] = useState<VerifyOutcome>(INITIAL);

  const run = useCallback(async (bypassCache: boolean) => {
    setOutcome({ ...INITIAL, state: { blob: 'fetching', integrity: 'unknown' } });
    const res = await fetchBlob(artifact.walrusBlobIdHex, { bypassCache });
    if (res.status !== 'ok') {
      setOutcome({ ...INITIAL, state: { blob: res.status, integrity: 'unknown' } });
      return;
    }
    let recomputed = await hashInWorker(res.bytes);
    recomputed = maybeTamperHex(artifact.artifactId, recomputed);
    const integrity = recomputed === artifact.contentHashHex ? 'match' : 'mismatch';
    setOutcome({
      state: { blob: 'ok', integrity },
      recomputedHex: recomputed,
      byteCount: res.bytes.length,
      verifiedAtMs: Date.now(),
    });
  }, [artifact.artifactId, artifact.walrusBlobIdHex, artifact.contentHashHex]);

  useEffect(() => { void run(false); }, [run]);

  const reverify = useCallback(() => { void run(true); }, [run]);
  return { outcome, reverify };
}
