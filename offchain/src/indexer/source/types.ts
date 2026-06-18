import type { Cursor, RawEvent } from '../types.ts';

export interface PollResult {
  events: RawEvent[];
  cursor: Cursor;
  /** True if more pages are immediately available (poll again without waiting). */
  hasMore: boolean;
}

export interface EventSource {
  poll(cursor: Cursor | null): Promise<PollResult>;
}
