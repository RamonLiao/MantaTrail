export function hexToBytes32(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== 64) {
    throw new Error(`blobId hex must be exactly 32 bytes (64 hex chars), got ${hex.length}: ${hex.slice(0, 16)}…`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function blobIdHexToBase64Url(hex: string): string {
  return bytesToBase64Url(hexToBytes32(hex));
}
