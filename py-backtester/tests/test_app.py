import json
from fastapi.testclient import TestClient
from quantlab_backtester.app import app, get_walrus
from quantlab_backtester.hashing import sha256_hex

def _dataset_csv() -> bytes:
    closes = [100 + i for i in range(30)] + [130 - i for i in range(30)]
    return "\n".join(["close"] + [str(c) for c in closes]).encode("utf-8")

STRATEGY = json.dumps({"fast": 3, "slow": 8}).encode("utf-8")

class FakeWalrus:
    def __init__(self, blobs):
        self.blobs = dict(blobs)
        self.stored = {}
    def fetch(self, blob_id: str) -> bytes:
        return self.blobs[blob_id]
    def store(self, data: bytes) -> str:
        bid = "RESULT_" + sha256_hex(data)[:8]
        self.stored[bid] = data
        return bid

def _client(walrus):
    app.dependency_overrides[get_walrus] = lambda: walrus
    return TestClient(app)

def test_run_happy_path_returns_blob_and_hash():
    ds, st = _dataset_csv(), STRATEGY
    w = FakeWalrus({"DS": ds, "ST": st})
    c = _client(w)
    body = {
        "dataset_blob_id": "DS", "dataset_content_hash": sha256_hex(ds),
        "strategy_blob_id": "ST", "strategy_content_hash": sha256_hex(st),
        "params": {}, "seed": 42,
    }
    r = c.post("/run", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["result_blob_id"] in w.stored
    assert out["result_content_hash"] == sha256_hex(w.stored[out["result_blob_id"]])
    assert out["stats"]["n_trades"] >= 1

def test_run_422_on_dataset_tamper():
    ds, st = _dataset_csv(), STRATEGY
    w = FakeWalrus({"DS": ds, "ST": st})
    c = _client(w)
    body = {
        "dataset_blob_id": "DS", "dataset_content_hash": sha256_hex(b"WRONG"),
        "strategy_blob_id": "ST", "strategy_content_hash": sha256_hex(st),
        "params": {}, "seed": 42,
    }
    r = c.post("/run", json=body)
    assert r.status_code == 422
    assert "hash mismatch" in r.text.lower()

def test_run_400_on_bad_strategy():
    ds = _dataset_csv()
    bad = b"not json"
    w = FakeWalrus({"DS": ds, "ST": bad})
    c = _client(w)
    body = {
        "dataset_blob_id": "DS", "dataset_content_hash": sha256_hex(ds),
        "strategy_blob_id": "ST", "strategy_content_hash": sha256_hex(bad),
        "params": {}, "seed": 0,
    }
    r = c.post("/run", json=body)
    assert r.status_code == 400

def test_run_400_on_oversized_metadata_stores_no_blob():
    ds, st = _dataset_csv(), STRATEGY
    w = FakeWalrus({"DS": ds, "ST": st})
    c = _client(w)
    body = {
        "dataset_blob_id": "DS", "dataset_content_hash": sha256_hex(ds),
        "strategy_blob_id": "ST", "strategy_content_hash": sha256_hex(st),
        "params": {"junk": "x" * 600}, "seed": 0,
    }
    r = c.post("/run", json=body)
    assert r.status_code == 400
    assert w.stored == {}   # no orphan blob persisted
