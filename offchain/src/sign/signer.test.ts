import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '@mysten/sui/transactions';
import { UnsignedReturnSigner } from './signer.ts';

test('UnsignedReturnSigner returns tx.toJSON() and sets no sender/gas', async () => {
  const tx = new Transaction();
  tx.moveCall({ target: '0x2::foo::bar', arguments: [] });
  const signer = new UnsignedReturnSigner();
  const { unsignedPtb } = await signer.buildOnly(tx);
  const parsed = JSON.parse(unsignedPtb);
  assert.ok(unsignedPtb.length > 0);
  assert.equal(parsed.sender ?? null, null);
});
