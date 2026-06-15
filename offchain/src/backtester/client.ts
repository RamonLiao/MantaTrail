import type { BacktestRunInput, BacktestRunOutput } from './types.ts';

type FetchImpl = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface BacktesterClientOpts {
  baseUrl: string;
  fetchImpl?: FetchImpl;
}

/** Thin HTTP client to the Python FastAPI backtest service. */
export class BacktesterClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchImpl;

  constructor(opts: BacktesterClientOpts) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? ((u, i) => fetch(u, i));
  }

  async run(input: BacktestRunInput): Promise<BacktestRunOutput> {
    const res = await this.fetchImpl(`${this.baseUrl}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        dataset_blob_id: input.datasetBlobId,
        dataset_content_hash: input.datasetContentHash,
        strategy_blob_id: input.strategyBlobId,
        strategy_content_hash: input.strategyContentHash,
        params: input.params,
        seed: input.seed,
      }),
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = ((await res.json()) as { detail?: string }).detail ?? '';
      } catch {
        /* non-JSON error body */
      }
      throw new Error(`backtester ${res.status}: ${detail}`);
    }
    const j = (await res.json()) as {
      result_blob_id: string;
      result_content_hash: string;
      metadata: string;
      stats: { sharpe: number; total_return: number; max_dd: number; n_trades: number };
    };
    return {
      resultBlobId: j.result_blob_id,
      resultContentHash: j.result_content_hash,
      metadata: j.metadata,
      stats: {
        sharpe: j.stats.sharpe,
        totalReturn: j.stats.total_return,
        maxDd: j.stats.max_dd,
        nTrades: j.stats.n_trades,
      },
    };
  }
}
