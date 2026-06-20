import { it, expect, vi } from 'vitest';
import { signWithGuard, PreSignRejection } from './SignerAdapter';

it('throws PreSignRejection and never calls execute when validation fails', async () => {
  const execute = vi.fn();
  const validate = () => ({ ok: false, derivedSummary: '', violations: ['bad target'] });
  await expect(signWithGuard('{}', {} as any, validate as any, execute)).rejects.toBeInstanceOf(PreSignRejection);
  expect(execute).not.toHaveBeenCalled();
});

it('calls execute with the PTB when validation passes', async () => {
  const execute = vi.fn(async () => ({ digest: '0xDIG', rawEffects: [1, 2] }));
  const validate = () => ({ ok: true, derivedSummary: 's', violations: [] });
  const r = await signWithGuard('{json}', {} as any, validate as any, execute);
  expect(execute).toHaveBeenCalledWith('{json}');
  expect(r.digest).toBe('0xDIG');
});
