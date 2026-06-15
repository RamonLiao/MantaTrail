import json
from quantlab_backtester.runner import run_backtest

def _dataset_csv() -> bytes:
    closes = [100 + i for i in range(30)] + [130 - i for i in range(30)]
    rows = ["close"] + [str(c) for c in closes]
    return "\n".join(rows).encode("utf-8")

STRATEGY = json.dumps({"fast": 3, "slow": 8}).encode("utf-8")

def test_run_produces_stats_and_canonical_payload():
    payload, stats = run_backtest(_dataset_csv(), STRATEGY, params={}, seed=42)
    assert isinstance(payload, (bytes, bytearray))
    assert set(stats.keys()) == {"sharpe", "total_return", "max_dd", "n_trades"}
    assert stats["n_trades"] >= 1

def test_run_is_deterministic():
    p1, _ = run_backtest(_dataset_csv(), STRATEGY, params={}, seed=42)
    p2, _ = run_backtest(_dataset_csv(), STRATEGY, params={}, seed=42)
    assert p1 == p2

def test_run_rejects_bad_strategy():
    import pytest
    with pytest.raises(ValueError):
        run_backtest(_dataset_csv(), b"not json", params={}, seed=0)

def test_run_rejects_fast_ge_slow():
    import pytest
    with pytest.raises(ValueError):
        run_backtest(_dataset_csv(), json.dumps({"fast": 8, "slow": 3}).encode("utf-8"), params={}, seed=0)

def test_run_rejects_missing_close_column():
    import pytest
    bad_csv = b"open\n1\n2\n3\n"
    with pytest.raises(ValueError):
        run_backtest(bad_csv, STRATEGY, params={}, seed=0)

def test_run_rejects_missing_strategy_keys():
    import pytest
    with pytest.raises(ValueError):
        run_backtest(_dataset_csv(), json.dumps({"fast": 3}).encode("utf-8"), params={}, seed=0)
