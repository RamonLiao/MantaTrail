type FetchImpl = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface WalrusClientOpts {
  publisherUrl: string;
  aggregatorUrl: string;
  /** Defaults to global fetch; injectable for tests. */
  fetchImpl?: FetchImpl;
  /** Max blobs kept in the fetch LRU (demo tamper-verify cache). */
  cacheMax?: number;
}

/**
 * Minimal Walrus gateway client. store() PUTs to the publisher, fetch() GETs
 * from the aggregator with an LRU so tamper-verify never blocks on aggregator
 * latency. Raw-bytes interface; swap-compatible with @mysten/walrus.
 */
export class WalrusClient {
  private readonly publisherUrl: string;
  private readonly aggregatorUrl: string;
  private readonly fetchImpl: FetchImpl;
  private readonly cacheMax: number;
  private readonly cache = new Map<string, Uint8Array>();

  constructor(opts: WalrusClientOpts) {
    this.publisherUrl = opts.publisherUrl.replace(/\/$/, '');
    this.aggregatorUrl = opts.aggregatorUrl.replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? ((u, i) => fetch(u, i));
    this.cacheMax = opts.cacheMax ?? 64;
  }

  async store(bytes: Uint8Array): Promise<string> {
    const res = await this.fetchImpl(`${this.publisherUrl}/v1/blobs`, {
      method: 'PUT',
      body: bytes as unknown as BodyInit,
    });
    if (!res.ok) throw new Error(`walrus store failed: ${res.status}`);
    const json = (await res.json()) as {
      newlyCreated?: { blobObject: { blobId: string } };
      alreadyCertified?: { blobId: string };
    };
    const blobId = json.newlyCreated?.blobObject.blobId ?? json.alreadyCertified?.blobId;
    if (!blobId) throw new Error(`walrus store: no blobId in response`);
    return blobId;
  }

  async fetch(blobId: string): Promise<Uint8Array> {
    const cached = this.cache.get(blobId);
    if (cached) return cached;
    const res = await this.fetchImpl(`${this.aggregatorUrl}/v1/blobs/${blobId}`);
    if (!res.ok) throw new Error(`walrus fetch failed: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    this.put(blobId, bytes);
    return bytes;
  }

  private put(blobId: string, bytes: Uint8Array): void {
    if (this.cache.size >= this.cacheMax) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(blobId, bytes);
  }
}
