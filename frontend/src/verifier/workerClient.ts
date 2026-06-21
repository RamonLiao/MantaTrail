import { sha256Hex } from './sha256';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (hex: string) => void>();
const failed = new Map<number, (err: Error) => void>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./hashWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; hex?: string; error?: string }>) => {
      const { id, hex, error } = e.data;
      if (error) failed.get(id)?.(new Error(error));
      else pending.get(id)?.(hex!);
      pending.delete(id);
      failed.delete(id);
    };
  }
  return worker;
}

export function hashInWorker(bytes: Uint8Array): Promise<string> {
  const w = getWorker();
  if (!w) return sha256Hex(bytes); // jsdom / no-Worker fallback
  const id = ++seq;
  return new Promise<string>((resolve, reject) => {
    pending.set(id, resolve);
    failed.set(id, reject);
    w.postMessage({ id, bytes });
  });
}
