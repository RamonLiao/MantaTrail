import type { RawEvent } from '../types.ts';

export interface PollResult {
  events: RawEvent[];
  /**
   * Opaque GraphQL pagination token (connection `endCursor`) to resume after this
   * page. NOT the `{txDigest,eventSeq}` dedup key — Sui connection cursors are
   * opaque base64 (`{"t":checkpoint,"e":idx}`); feeding `digest:seq` to `after`
   * is rejected with "Invalid Base64". null when the page was empty.
   */
  cursor: string | null;
  /** True if more pages are immediately available (poll again without waiting). */
  hasMore: boolean;
}

export interface EventSource {
  /** `after` is the opaque page token from a prior PollResult.cursor (null to start from genesis). */
  poll(after: string | null): Promise<PollResult>;
}
