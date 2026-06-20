import { it, expect } from 'vitest';
import { validateArtifactSelection } from './artifactInput';

const WS = '0xd4cf36';
it('accepts a dataset artifact in the active workspace', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 0, workspaceId: WS }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(true);
});
it('rejects a missing artifact (free-form id not found)', () => {
  expect(validateArtifactSelection(null, { wantKind: 0, workspaceId: WS }).ok).toBe(false);
});
it('rejects wrong kind (strategy id pasted into dataset slot)', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 1, workspaceId: WS }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/kind/i);
});
it('rejects artifact from a different workspace', () => {
  const r = validateArtifactSelection({ artifactId: '0xa', kind: 0, workspaceId: '0xOTHER' }, { wantKind: 0, workspaceId: WS });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/workspace/i);
});
