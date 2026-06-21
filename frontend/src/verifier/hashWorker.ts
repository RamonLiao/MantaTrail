import { sha256Hex } from './sha256';

// Web Worker entry. Receives { id, bytes }, replies { id, hex } or { id, error }.
self.onmessage = async (e: MessageEvent<{ id: number; bytes: Uint8Array }>) => {
  const { id, bytes } = e.data;
  try {
    const hex = await sha256Hex(bytes);
    (self as unknown as Worker).postMessage({ id, hex });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
