import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Bytes, hexToBytes, bytesToHex } from './canonical.ts';

test('sha256Bytes returns a 32-byte digest', () => {
  const d = sha256Bytes(new TextEncoder().encode('hello'));
  assert.equal(d.length, 32);
  assert.equal(bytesToHex(d), '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
});

test('hexToBytes round-trips bytesToHex', () => {
  const b = new Uint8Array([0, 1, 254, 255]);
  assert.equal(bytesToHex(b), '0001feff');
  assert.deepEqual(hexToBytes('0001feff'), b);
});

test('hexToBytes rejects odd-length / non-hex', () => {
  assert.throws(() => hexToBytes('abc'));
  assert.throws(() => hexToBytes('zz'));
});

test('hexToBytes rejects partially-invalid byte (fg)', () => {
  assert.throws(() => hexToBytes('fg'));
});
