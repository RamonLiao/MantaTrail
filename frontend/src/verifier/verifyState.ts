export type BlobFetchStatus = 'idle' | 'fetching' | 'ok' | 'timeout' | 'error';
export type IntegrityStatus = 'unknown' | 'match' | 'mismatch';

export interface VerifyState {
  blob: BlobFetchStatus;
  integrity: IntegrityStatus;
}

export type BadgeState = 'verifying' | 'verified' | 'cannot-verify' | 'tampered';

export interface BadgeView {
  state: BadgeState;
  glow: boolean;
}

export const INITIAL_VERIFY_STATE: VerifyState = { blob: 'idle', integrity: 'unknown' };

// Spec §3: four orthogonal states. Order matters — a real fetch failure must
// short-circuit to cannot-verify BEFORE any integrity reading is trusted.
export function badgeOf(s: VerifyState): BadgeView {
  if (s.blob === 'timeout' || s.blob === 'error') {
    return { state: 'cannot-verify', glow: false };
  }
  if (s.blob === 'ok') {
    if (s.integrity === 'mismatch') return { state: 'tampered', glow: true };
    if (s.integrity === 'match') return { state: 'verified', glow: true };
  }
  return { state: 'verifying', glow: false };
}
