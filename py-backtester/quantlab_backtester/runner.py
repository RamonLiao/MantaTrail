import io
import json
from typing import Any

import numpy as np
import pandas as pd
import vectorbt as vbt

from .hashing import canonical_json


def _round(x: float, ndigits: int = 8) -> float:
    """Round + normalize NaN/inf to keep the hashed payload deterministic."""
    if x is None or (isinstance(x, float) and (np.isnan(x) or np.isinf(x))):
        return 0.0
    return round(float(x), ndigits)


def run_backtest(
    dataset_bytes: bytes, strategy_bytes: bytes, params: dict[str, Any], seed: int
) -> tuple[bytes, dict[str, Any]]:
    """Run a dual-MA crossover backtest. Returns (canonical_payload, stats).

    Pure compute: callers fetch+verify blobs before calling. No Walrus, no chain.
    Deterministic for fixed (dataset, strategy, seed) -> reproducible content hash.

    Strategy parameters (e.g. fast/slow MA windows) come from the STRATEGY BLOB
    (`strategy_bytes`). The `params` argument is carried into result metadata only
    and does NOT feed the compute path — it never overrides the strategy blob's
    values. Changing `params` will not change the backtest output or content hash.
    """
    np.random.seed(seed)

    try:
        strat = json.loads(strategy_bytes)
        fast, slow = int(strat["fast"]), int(strat["slow"])
    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as e:
        raise ValueError(f"bad strategy: {e}") from e
    if not (0 < fast < slow):
        raise ValueError(f"require 0 < fast < slow, got fast={fast} slow={slow}")

    df = pd.read_csv(io.BytesIO(dataset_bytes))
    if "close" not in df.columns:
        raise ValueError("dataset missing 'close' column")
    close = df["close"].astype(float)

    fast_ma = vbt.MA.run(close, fast).ma
    slow_ma = vbt.MA.run(close, slow).ma
    # Manual crossover (version-stable): fast.ma_crossed_above is unreliable in
    # vectorbt 1.0.0 around the NaN warm-up window, so derive signals directly.
    valid = fast_ma.notna() & slow_ma.notna()
    above = (fast_ma > slow_ma) & valid
    # On the first valid bar, treat a True/False state as an entry/flat decision
    # (prev defaults to "not above"), so the warm-up transition counts as a cross.
    prev_above = (above & valid).shift(1, fill_value=False)
    prev_valid = valid.shift(1, fill_value=False)
    entries = above & ~prev_above
    exits = (~above) & prev_above & prev_valid
    pf = vbt.Portfolio.from_signals(close, entries, exits, init_cash=10_000, freq="1D")

    equity = [_round(v) for v in pf.value().tolist()]
    stats = {
        "sharpe": _round(pf.sharpe_ratio()),
        "total_return": _round(pf.total_return()),
        "max_dd": _round(pf.max_drawdown()),
        "n_trades": int(pf.trades.count()),
    }
    payload = canonical_json(
        {"equity": equity, "stats": stats, "strategy": {"fast": fast, "slow": slow}, "seed": seed}
    )
    return payload, stats
