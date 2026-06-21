import { describe, it, expect, vi, afterEach } from 'vitest';
import { maybeTamperHex } from './tamperDemo';

const HEX = 'a'.repeat(64);

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); window.history.replaceState({}, '', '/'); });

describe('maybeTamperHex', () => {
  it('returns hex unchanged when no tamper param', () => {
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
  it('flips one char in DEV when ?tamper matches the artifact id', () => {
    vi.stubEnv('DEV', true);
    window.history.replaceState({}, '', '/?tamper=art1');
    const out = maybeTamperHex('art1', HEX);
    expect(out).not.toBe(HEX);
    expect(out).toHaveLength(64);
    expect(out).toMatch(/^[0-9a-f]{64}$/);
  });
  it('does NOT tamper a non-matching artifact id', () => {
    vi.stubEnv('DEV', true);
    window.history.replaceState({}, '', '/?tamper=other');
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
  it('never tampers in production build even if param present', () => {
    vi.stubEnv('DEV', false);
    window.history.replaceState({}, '', '/?tamper=art1');
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
});
