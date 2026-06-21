import { parseEvent } from './parse.ts';
import type { EventSource } from './source/types.ts';
import type { Store } from './store/types.ts';

/** Drain all immediately-available pages once. Each page is parsed and committed atomically. */
export async function runWriterOnce(source: EventSource, store: Store): Promise<void> {
  let cursor = await store.getCursor();
  for (;;) {
    const page = await source.poll(cursor);
    if (page.events.length === 0) return;
    // Non-empty page must carry a resume token (mapResponse contract). Fail loud
    // rather than persist null and silently restart from genesis next run.
    if (page.cursor === null) throw new Error('writer: non-empty page returned null cursor');
    const rows = page.events.map(parseEvent); // throws -> nothing committed this page
    await store.commitBatch(rows, page.cursor);
    cursor = page.cursor;
    if (!page.hasMore) return;
  }
}

export interface WriterOpts {
  pollMs: number;
  /** Injectable for tests; defaults to real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Stop signal; resolves -> loop exits after current cycle. */
  stop?: Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Long-running loop. Drains, then waits pollMs, repeat. Errors are logged and retried (cursor untouched on failure). */
export async function runWriter(source: EventSource, store: Store, opts: WriterOpts): Promise<void> {
  const sleep = opts.sleep ?? defaultSleep;
  let stopped = false;
  if (opts.stop) void opts.stop.then(() => { stopped = true; });
  while (!stopped) {
    try {
      await runWriterOnce(source, store);
    } catch (err) {
      console.error('[indexer] batch failed (cursor preserved):', err);
    }
    await sleep(opts.pollMs);
  }
}
