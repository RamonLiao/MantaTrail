import { describe, it, expect } from 'vitest';
import { sha256Hex } from './sha256';

const enc = (s: string) => new TextEncoder().encode(s);

describe('sha256Hex', () => {
  // GOLDEN cross-end vector — must equal py-backtester sha256_hex(b"hello")
  it('matches the python golden vector for "hello"', async () => {
    expect(await sha256Hex(enc('hello'))).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
  });
  it('hashes empty input to the known empty-sha256', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
  it('output is always lowercase 64 hex chars', async () => {
    const h = await sha256Hex(enc('MantaTrail'));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});
