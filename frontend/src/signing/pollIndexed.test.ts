import { it, expect, vi } from 'vitest';
import { pollIndexedArtifact } from './pollIndexed';
import { ApiError } from '../api/client';

const noSleep = async () => {};

it('resolves the new artifactId once the indexer returns it', async () => {
  const fetchByDigest = vi.fn()
    .mockResolvedValueOnce({ artifacts: [] })           // not indexed yet
    .mockResolvedValueOnce({ artifacts: [{ artifactId: '0xNEW' }] });
  const id = await pollIndexedArtifact('0xD', { fetchByDigest, intervalMs: 1, timeoutMs: 1000, sleep: noSleep });
  expect(id).toBe('0xNEW');
  expect(fetchByDigest).toHaveBeenCalledTimes(2);
});

it('throws loudly on timeout (no silent hang)', async () => {
  const fetchByDigest = vi.fn().mockResolvedValue({ artifacts: [] });
  await expect(
    pollIndexedArtifact('0xD', { fetchByDigest, intervalMs: 1, timeoutMs: 5, sleep: noSleep, now: makeClock() }),
  ).rejects.toThrow(/timeout/i);
});

it('propagates a non-404 ApiError instead of polling to timeout', async () => {
  // A 500/auth error must surface, not masquerade as "not indexed yet" and
  // silently burn the full timeout window.
  const fetchByDigest = vi.fn().mockRejectedValue(new ApiError(500, 'boom'));
  await expect(
    pollIndexedArtifact('0xD', { fetchByDigest, intervalMs: 1, timeoutMs: 5000, sleep: noSleep }),
  ).rejects.toThrow(/API 500/);
  expect(fetchByDigest).toHaveBeenCalledTimes(1); // failed fast, did not loop
});

function makeClock() { let t = 0; return () => (t += 3); } // advances past timeoutMs
