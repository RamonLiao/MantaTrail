import { describe, it, expect } from 'vitest';
import { badgeOf, INITIAL_VERIFY_STATE } from './verifyState';

describe('badgeOf', () => {
  it('initial state is verifying with no glow', () => {
    expect(badgeOf(INITIAL_VERIFY_STATE)).toEqual({ state: 'verifying', glow: false });
  });
  it('in-flight fetch is verifying', () => {
    expect(badgeOf({ blob: 'fetching', integrity: 'unknown' })).toEqual({ state: 'verifying', glow: false });
  });
  it('ok + match is verified', () => {
    expect(badgeOf({ blob: 'ok', integrity: 'match' })).toEqual({ state: 'verified', glow: true });
  });
  it('mismatch is the ONLY tampered trigger, with red glow', () => {
    expect(badgeOf({ blob: 'ok', integrity: 'mismatch' })).toEqual({ state: 'tampered', glow: true });
  });
  // CORE INVARIANT (spec §3): fetch failure must never read as tamper, and never glows
  it('timeout is cannot-verify, NOT tampered, no glow', () => {
    expect(badgeOf({ blob: 'timeout', integrity: 'unknown' })).toEqual({ state: 'cannot-verify', glow: false });
  });
  it('error is cannot-verify, NOT tampered, no glow', () => {
    expect(badgeOf({ blob: 'error', integrity: 'unknown' })).toEqual({ state: 'cannot-verify', glow: false });
  });
  it('match only counts when blob actually fetched ok', () => {
    // defensive: integrity can't be match without ok blob, but if it ever is, do not show verified glow falsely
    expect(badgeOf({ blob: 'error', integrity: 'match' })).toEqual({ state: 'cannot-verify', glow: false });
  });
});
