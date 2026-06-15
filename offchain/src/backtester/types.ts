export interface BacktestRunInput {
  datasetBlobId: string;
  datasetContentHash: string; // sha256 hex (64)
  strategyBlobId: string;
  strategyContentHash: string;
  params: Record<string, unknown>;
  seed: number;
}

export interface BacktestStats {
  sharpe: number;
  totalReturn: number;
  maxDd: number;
  nTrades: number;
}

export interface BacktestRunOutput {
  resultBlobId: string;
  resultContentHash: string; // sha256 hex (64)
  metadata: string;          // <=512B JSON
  stats: BacktestStats;
}
