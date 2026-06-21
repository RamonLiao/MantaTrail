// Dev-only demo aid (spec §6). Flips ONE hex char of the recomputed string (not the buffer)
// so integrity resolves to mismatch → the ✗ Tampered money-shot on otherwise-clean data.
export function maybeTamperHex(artifactId: string, recomputedHex: string): string {
  if (!import.meta.env.DEV) return recomputedHex;
  const target = new URLSearchParams(window.location.search).get('tamper');
  if (target !== artifactId) return recomputedHex;
  const c = recomputedHex[0];
  const flipped = c === '0' ? '1' : '0';
  return flipped + recomputedHex.slice(1);
}
