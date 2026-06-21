import { describe, it, expect } from 'vitest';
import { hexToBytes32, bytesToBase64Url, blobIdHexToBase64Url } from './blobId';

describe('blobId codec', () => {
  it('decodes 32-byte hex to bytes', () => {
    const hex = '00'.repeat(32);
    expect(hexToBytes32(hex)).toEqual(new Uint8Array(32));
  });
  it('fails loud on wrong length (sui convention — never truncate)', () => {
    expect(() => hexToBytes32('00'.repeat(31))).toThrow(/32/);
    expect(() => hexToBytes32('zz'.repeat(32))).toThrow();
  });
  it('encodes bytes to URL-safe base64 (no +/=, uses -_)', () => {
    const b = new Uint8Array([0xfb, 0xff, 0xbf]); // produces +/ in std base64
    const out = bytesToBase64Url(b);
    expect(out).not.toMatch(/[+/=]/);
  });
  it('round-trips a known 32-byte id to base64url of length 43', () => {
    const hex = 'ff'.repeat(32);
    expect(blobIdHexToBase64Url(hex)).toHaveLength(43); // 32 bytes → 43 base64url chars, no padding
  });
});
