export const SEED = {
  dataset: '0xf78316d264225dd85541fe44e31d00faf905bd79090dd1c936eb31c8d33fa193',
  strategy: '0x7611151bf7c5bf874505442c6720d3690c6fc66b7829416e257ed71e2398956b',
};

export function validateArtifactSelection(
  a: { artifactId: string; kind: number; workspaceId: string } | null,
  expect: { wantKind: number; workspaceId: string },
): { ok: boolean; reason?: string } {
  if (!a) return { ok: false, reason: 'artifact not found on the indexer' };
  if (a.kind !== expect.wantKind) return { ok: false, reason: `wrong kind: got ${a.kind}, want ${expect.wantKind}` };
  if (a.workspaceId !== expect.workspaceId) return { ok: false, reason: `artifact belongs to a different workspace` };
  return { ok: true };
}
