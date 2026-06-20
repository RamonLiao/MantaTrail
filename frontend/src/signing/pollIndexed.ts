interface PollOpts {
  fetchByDigest: (digest: string) => Promise<{ artifacts: { artifactId: string }[] }>;
  intervalMs: number;
  timeoutMs: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export async function pollIndexedArtifact(digest: string, opts: PollOpts): Promise<string> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const start = now();
  for (;;) {
    const { artifacts } = await opts.fetchByDigest(digest).catch(() => ({ artifacts: [] }));
    if (artifacts.length > 0) return artifacts[0].artifactId;
    if (now() - start >= opts.timeoutMs) {
      throw new Error(`indexer poll timeout: digest ${digest} not indexed in ${opts.timeoutMs}ms`);
    }
    await sleep(opts.intervalMs);
  }
}
