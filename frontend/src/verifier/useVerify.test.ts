import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('./walrusBlob', () => ({
  fetchBlob: vi.fn(),
}));
vi.mock('./sha256', () => ({ sha256Hex: vi.fn() }));
vi.mock('./workerClient', () => ({ hashInWorker: vi.fn() }));

import { fetchBlob } from './walrusBlob';
import { hashInWorker } from './workerClient';
import { useVerify } from './useVerify';

const GOOD = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const artifact = { artifactId: 'art1', walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: GOOD };

beforeEach(() => { vi.clearAllMocks(); window.history.replaceState({}, '', '/'); });

describe('useVerify', () => {
  it('resolves to ok+match when recomputed hash equals on-chain hash', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([1, 2, 3]) });
    (hashInWorker as any).mockResolvedValue(GOOD);
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('match'));
    expect(result.current.outcome.state.blob).toBe('ok');
    expect(result.current.outcome.byteCount).toBe(3);
    expect(result.current.outcome.verifiedAtMs).not.toBeNull();
  });
  it('resolves to mismatch when hash differs', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([9]) });
    (hashInWorker as any).mockResolvedValue('f'.repeat(64));
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('mismatch'));
  });
  it('a fetch error stays cannot-verify (integrity unknown), never mismatch', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'error', reason: 'network', detail: 'x' });
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.blob).toBe('error'));
    expect(result.current.outcome.state.integrity).toBe('unknown');
    expect(hashInWorker).not.toHaveBeenCalled();
  });
  it('reverify() bypasses cache', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([1]) });
    (hashInWorker as any).mockResolvedValue(GOOD);
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('match'));
    result.current.reverify();
    await waitFor(() => expect(fetchBlob).toHaveBeenLastCalledWith(artifact.walrusBlobIdHex, { bypassCache: true }));
  });
});
