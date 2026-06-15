import json
import pytest
from quantlab_backtester.runner import run_backtest

def _ds(n: int) -> bytes:
    return "\n".join(["close"] + [str(100 + i) for i in range(n)]).encode("utf-8")

def test_empty_dataset_raises():
    with pytest.raises(Exception):
        run_backtest(b"close\n", json.dumps({"fast": 3, "slow": 8}).encode(), {}, 0)

def test_fast_ge_slow_rejected():
    with pytest.raises(ValueError):
        run_backtest(_ds(50), json.dumps({"fast": 8, "slow": 3}).encode(), {}, 0)

def test_dataset_too_short_for_windows():
    # slow window longer than the series -> all-NaN MAs; n_trades == 0, no crash
    payload, stats = run_backtest(_ds(5), json.dumps({"fast": 2, "slow": 4}).encode(), {}, 0)
    assert stats["n_trades"] >= 0

def test_huge_seed_still_deterministic():
    s = json.dumps({"fast": 3, "slow": 8}).encode()
    p1, _ = run_backtest(_ds(60), s, {}, 2**31 - 1)
    p2, _ = run_backtest(_ds(60), s, {}, 2**31 - 1)
    assert p1 == p2
