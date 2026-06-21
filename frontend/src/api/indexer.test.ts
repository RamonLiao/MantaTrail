import { afterEach, vi } from 'vitest';
import { getWorkspaces, getGraph } from './indexer';
import { ApiError } from './client';

afterEach(() => vi.restoreAllMocks());

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300, status, json: async () => body,
  }));
}

test('getWorkspaces unwraps the {workspaces} envelope', async () => {
  mockFetch(200, { workspaces: [{ workspaceId: '0xw', owner: '0xo', name: 'demo', createdAtMs: '1' }] });
  const ws = await getWorkspaces();
  expect(ws).toHaveLength(1);
  expect(ws[0].workspaceId).toBe('0xw');
});

test('getGraph returns nodes+edges', async () => {
  mockFetch(200, { nodes: [], edges: [] });
  expect(await getGraph('0xw')).toEqual({ nodes: [], edges: [] });
});

test('non-2xx throws ApiError with status', async () => {
  mockFetch(404, { error: 'workspace not found' });
  await expect(getGraph('0xbad')).rejects.toBeInstanceOf(ApiError);
});
