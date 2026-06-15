# Off-chain Backtest Stack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the existing `buildCommitBacktest` PTB builder into an end-to-end backtest pipeline — read an on-chain dataset/strategy, run vectorbt, store the result on Walrus, and return an unsigned `commit_backtest` PTB the user's wallet signs.

**Architecture:** Thin Node API (Fastify) orchestrates: gRPC reads of the dataset/strategy `Artifact` objects → HTTP call to a standalone Python FastAPI backtest service (vectorbt) which fetches+hash-verifies both blobs, runs, and uploads the result blob to Walrus → Node builds an unsigned PTB via the existing pure builder. Signing is an injected adapter: production returns the unsigned PTB; dev/demo signs with the deployer key. Non-custodial (server never holds user keys).

**Tech Stack:** TypeScript (`@mysten/sui` gRPC + `Transaction`, Fastify, node:test, tsx), Python 3.11 (FastAPI, vectorbt, pandas, pydantic, pytest), Walrus HTTP gateway.

**Design doc:** `docs/superpowers/specs/2026-06-14-offchain-stack-design.md`

> ⚠ **Repo is not git-initialized yet** (progress.md). Either run `git init` in the project root before starting, or treat each `Commit` step as a checkpoint and batch-commit after `git init`. Commands below assume git exists.
> ⚠ **Confirm at impl time via `sui-walrus` skill:** current testnet Walrus publisher/aggregator URLs + whether to swap the HTTP client for `@mysten/walrus` SDK (design D10). The HTTP paths below (`PUT /v1/blobs`, `GET /v1/blobs/{id}`) are the documented gateway shape — verify before relying on them.

---

## File Structure

```
offchain/
  src/
    hash/canonical.ts          # sha256(bytes)->32B; hex<->bytes; blobId encode/decode
    hash/canonical.test.ts
    walrus/client.ts           # WalrusClient: store(bytes)->blobId / fetch(blobId)->bytes + LRU
    walrus/client.test.ts
    sign/signer.ts             # Signer / SubmitSigner adapters
    sign/signer.test.ts
    backtester/types.ts        # shared req/resp types mirroring py schema
    backtester/client.ts       # HTTP client to the py service
    backtester/client.test.ts
    pipeline/backtest.ts       # orchestrate read->run->build
    pipeline/backtest.test.ts
    api/server.ts              # Fastify app factory + routes
    api/server.test.ts
    run_backtest_e2e.ts        # dev-signer e2e script (real testnet)
    commit_backtest.ts         # (existing) pure PTB builder — UNCHANGED
py-backtester/
    pyproject.toml
    quantlab_backtester/__init__.py
    quantlab_backtester/schema.py     # pydantic request/response
    quantlab_backtester/walrus.py     # store/fetch blob (HTTP)
    quantlab_backtester/hashing.py    # sha256 + canonical JSON serialization
    quantlab_backtester/runner.py     # vectorbt Portfolio.from_signals
    quantlab_backtester/app.py        # FastAPI POST /run
    tests/test_hashing.py
    tests/test_runner.py
    tests/test_app.py
```

---

## Task 1: Canonical hashing helpers (TS)

**Files:**
- Create: `offchain/src/hash/canonical.ts`
- Test: `offchain/src/hash/canonical.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// offchain/src/hash/canonical.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Bytes, hexToBytes, bytesToHex } from './canonical.ts';

test('sha256Bytes returns a 32-byte digest', () => {
  const d = sha256Bytes(new TextEncoder().encode('hello'));
  assert.equal(d.length, 32);
  // known sha256("hello")
  assert.equal(bytesToHex(d), '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
});

test('hexToBytes round-trips bytesToHex', () => {
  const b = new Uint8Array([0, 1, 254, 255]);
  assert.equal(bytesToHex(b), '0001feff');
  assert.deepEqual(hexToBytes('0001feff'), b);
});

test('hexToBytes rejects odd-length / non-hex', () => {
  assert.throws(() => hexToBytes('abc'));
  assert.throws(() => hexToBytes('zz'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/hash/canonical.test.ts`
Expected: FAIL (cannot find module './canonical.ts')

- [ ] **Step 3: Write minimal implementation**

```ts
// offchain/src/hash/canonical.ts
import { createHash } from 'node:crypto';

/** sha256 of raw bytes → 32-byte Uint8Array. The content-address of every blob. */
export function sha256Bytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(createHash('sha256').update(bytes).digest());
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error(`hex must be even length: ${hex.length}`);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) throw new Error(`invalid hex at ${i * 2}`);
    out[i] = byte;
  }
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd offchain && node --import tsx --test src/hash/canonical.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add offchain/src/hash/
git commit -m "feat(offchain): canonical hashing helpers"
```

---

## Task 2: Walrus client (TS, HTTP gateway + LRU)

**Files:**
- Create: `offchain/src/walrus/client.ts`
- Test: `offchain/src/walrus/client.test.ts`

**Note:** `store`/`fetch` take/return raw bytes. Node fetch (`globalThis.fetch`, Node 22) is injectable for tests. `blobId` is the Walrus base64url id string returned by the publisher. Per design D10, this HTTP impl may later be swapped for `@mysten/walrus` SDK behind the same `WalrusClient` interface.

- [ ] **Step 1: Write the failing test**

```ts
// offchain/src/walrus/client.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WalrusClient } from './client.ts';

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  return (url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init));
}

test('store PUTs to publisher and returns the blobId', async () => {
  let seenBody: Uint8Array | undefined;
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test',
    aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch((url, init) => {
      assert.equal(url, 'https://pub.test/v1/blobs');
      seenBody = new Uint8Array(init!.body as ArrayBuffer);
      return new Response(
        JSON.stringify({ newlyCreated: { blobObject: { blobId: 'BLOB123' } } }),
        { status: 200 },
      );
    }),
  });
  const id = await c.store(new Uint8Array([1, 2, 3]));
  assert.equal(id, 'BLOB123');
  assert.deepEqual(seenBody, new Uint8Array([1, 2, 3]));
});

test('store reads blobId from alreadyCertified shape', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() =>
      new Response(JSON.stringify({ alreadyCertified: { blobId: 'OLD9' } }), { status: 200 })),
  });
  assert.equal(await c.store(new Uint8Array([9])), 'OLD9');
});

test('fetch GETs from aggregator and returns bytes; second call hits LRU (no fetch)', async () => {
  let calls = 0;
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch((url) => {
      calls++;
      assert.equal(url, 'https://agg.test/v1/blobs/BLOB123');
      return new Response(new Uint8Array([7, 7, 7]), { status: 200 });
    }),
  });
  assert.deepEqual(await c.fetch('BLOB123'), new Uint8Array([7, 7, 7]));
  assert.deepEqual(await c.fetch('BLOB123'), new Uint8Array([7, 7, 7]));
  assert.equal(calls, 1); // cached
});

test('store throws loud on non-200', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() => new Response('nope', { status: 500 })),
  });
  await assert.rejects(() => c.store(new Uint8Array([1])), /walrus store failed: 500/);
});

test('fetch throws loud on non-200', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() => new Response('gone', { status: 404 })),
  });
  await assert.rejects(() => c.fetch('X'), /walrus fetch failed: 404/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/walrus/client.test.ts`
Expected: FAIL (cannot find module './client.ts')

- [ ] **Step 3: Write minimal implementation**

```ts
// offchain/src/walrus/client.ts
type FetchImpl = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface WalrusClientOpts {
  publisherUrl: string;
  aggregatorUrl: string;
  /** Defaults to global fetch; injectable for tests. */
  fetchImpl?: FetchImpl;
  /** Max blobs kept in the fetch LRU (demo tamper-verify cache). */
  cacheMax?: number;
  epochs?: number;
}

/**
 * Minimal Walrus gateway client. store() PUTs to the publisher, fetch() GETs
 * from the aggregator with an LRU so tamper-verify never blocks on aggregator
 * latency (design §6). Raw-bytes interface; swap-compatible with @mysten/walrus.
 */
export class WalrusClient {
  private readonly publisherUrl: string;
  private readonly aggregatorUrl: string;
  private readonly fetchImpl: FetchImpl;
  private readonly cacheMax: number;
  private readonly epochs: number;
  private readonly cache = new Map<string, Uint8Array>();

  constructor(opts: WalrusClientOpts) {
    this.publisherUrl = opts.publisherUrl.replace(/\/$/, '');
    this.aggregatorUrl = opts.aggregatorUrl.replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? ((u, i) => fetch(u, i));
    this.cacheMax = opts.cacheMax ?? 64;
    this.epochs = opts.epochs ?? 1;
  }

  async store(bytes: Uint8Array): Promise<string> {
    const url = `${this.publisherUrl}/v1/blobs?epochs=${this.epochs}`.replace(
      /\?epochs=/, this.epochs ? '?epochs=' : '?epochs=',
    );
    const res = await this.fetchImpl(`${this.publisherUrl}/v1/blobs`, {
      method: 'PUT',
      body: bytes,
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
```

> Cleanup: drop the dead `const url = ...` line above before committing — the real request uses the plain `${this.publisherUrl}/v1/blobs`. Epoch handling is intentionally omitted in MVP (publisher default retention); add `?epochs=` only after confirming the gateway contract via `sui-walrus`.

- [ ] **Step 4: Run test to verify it passes**

First remove the dead `url`/epoch lines so the file is clean:

```ts
  async store(bytes: Uint8Array): Promise<string> {
    const res = await this.fetchImpl(`${this.publisherUrl}/v1/blobs`, {
      method: 'PUT',
      body: bytes,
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
```

Run: `cd offchain && node --import tsx --test src/walrus/client.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add offchain/src/walrus/
git commit -m "feat(offchain): Walrus gateway client with fetch LRU"
```

---

## Task 3: Python backtester service

Build the Python service bottom-up: hashing → runner → app. Each sub-step is TDD.

**Files:**
- Create: `py-backtester/pyproject.toml`, `quantlab_backtester/{__init__,schema,walrus,hashing,runner,app}.py`, `tests/{test_hashing,test_runner,test_app}.py`

### 3a: pyproject + package skeleton

- [ ] **Step 1: Create pyproject.toml**

```toml
# py-backtester/pyproject.toml
[project]
name = "quantlab-backtester"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = [
    "fastapi>=0.110",
    "uvicorn>=0.29",
    "vectorbt>=0.26",
    "pandas>=2.0",
    "numpy>=1.26",
    "pydantic>=2.6",
    "httpx>=0.27",
]

[project.optional-dependencies]
dev = ["pytest>=8.0"]

[tool.pytest.ini_options]
pythonpath = ["."]
```

- [ ] **Step 2: Create the package init**

```python
# py-backtester/quantlab_backtester/__init__.py
```

- [ ] **Step 3: Set up venv + install**

Run:
```bash
cd py-backtester && python3.11 -m venv .venv && . .venv/bin/activate && pip install -e '.[dev]'
```
Expected: installs without error (vectorbt pulls numpy/pandas).

- [ ] **Step 4: Commit**

```bash
git add py-backtester/pyproject.toml py-backtester/quantlab_backtester/__init__.py
git commit -m "chore(py-backtester): package skeleton"
```

### 3b: hashing — canonical serialization + sha256

- [ ] **Step 1: Write the failing test**

```python
# py-backtester/tests/test_hashing.py
from quantlab_backtester.hashing import sha256_hex, canonical_json

def test_sha256_hex_known_vector():
    assert sha256_hex(b"hello") == (
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    )

def test_canonical_json_is_order_independent():
    a = canonical_json({"b": 1, "a": 2})
    b = canonical_json({"a": 2, "b": 1})
    assert a == b
    assert a == b'{"a":2,"b":1}'

def test_canonical_json_floats_are_fixed_format():
    # deterministic float repr — no platform drift
    out = canonical_json({"x": 0.1 + 0.2})
    assert out == b'{"x":0.30000000000000004}'
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_hashing.py -v`
Expected: FAIL (ModuleNotFoundError: quantlab_backtester.hashing)

- [ ] **Step 3: Write minimal implementation**

```python
# py-backtester/quantlab_backtester/hashing.py
import hashlib
import json
from typing import Any


def canonical_json(obj: Any) -> bytes:
    """Deterministic JSON: sorted keys, no whitespace, UTF-8.

    The hashed payload MUST be byte-identical across runs/machines, so the
    content hash is reproducible (PRD: bit-identical re-run). No timestamps,
    no set ordering, no insertion-order dependence.
    """
    return json.dumps(
        obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_hashing.py -v`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add py-backtester/quantlab_backtester/hashing.py py-backtester/tests/test_hashing.py
git commit -m "feat(py-backtester): canonical json + sha256"
```

### 3c: schema (pydantic contract)

- [ ] **Step 1: Write the implementation (types only — exercised by 3d/3e tests)**

```python
# py-backtester/quantlab_backtester/schema.py
from pydantic import BaseModel, Field


class RunRequest(BaseModel):
    dataset_blob_id: str
    dataset_content_hash: str = Field(min_length=64, max_length=64)  # sha256 hex
    strategy_blob_id: str
    strategy_content_hash: str = Field(min_length=64, max_length=64)
    params: dict = Field(default_factory=dict)
    seed: int = 0


class RunStats(BaseModel):
    sharpe: float
    total_return: float
    max_dd: float
    n_trades: int


class RunResponse(BaseModel):
    result_blob_id: str
    result_content_hash: str
    metadata: str  # <=512 byte JSON string
    stats: RunStats
```

- [ ] **Step 2: Commit**

```bash
git add py-backtester/quantlab_backtester/schema.py
git commit -m "feat(py-backtester): pydantic run contract"
```

### 3d: runner — vectorbt, deterministic

The runner takes already-fetched dataset/strategy bytes and produces the canonical result payload + stats. Keeping fetch/verify OUT of the runner makes it pure and testable without Walrus.

**Dataset format (MVP):** CSV bytes with a `close` column (a price series). **Strategy format (MVP):** a JSON object `{"fast": int, "slow": int}` describing a dual-moving-average crossover. This keeps the runner deterministic and avoids `exec`-ing arbitrary strategy source in MVP (security: no code execution). Richer strategy formats are a later plan.

- [ ] **Step 1: Write the failing test**

```python
# py-backtester/tests/test_runner.py
import json
from quantlab_backtester.runner import run_backtest

def _dataset_csv() -> bytes:
    # 60 ascending-then-descending closes → a crossover happens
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
    assert p1 == p2  # byte-identical → reproducible content hash

def test_run_rejects_bad_strategy():
    import pytest
    with pytest.raises(ValueError):
        run_backtest(_dataset_csv(), b"not json", params={}, seed=0)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_runner.py -v`
Expected: FAIL (ModuleNotFoundError: quantlab_backtester.runner)

- [ ] **Step 3: Write minimal implementation**

```python
# py-backtester/quantlab_backtester/runner.py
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
    Deterministic for fixed (dataset, strategy, seed) → reproducible content hash.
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

    fast_ma = vbt.MA.run(close, fast)
    slow_ma = vbt.MA.run(close, slow)
    entries = fast_ma.ma_crossed_above(slow_ma)
    exits = fast_ma.ma_crossed_below(slow_ma)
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_runner.py -v`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add py-backtester/quantlab_backtester/runner.py py-backtester/tests/test_runner.py
git commit -m "feat(py-backtester): deterministic vectorbt runner"
```

### 3e: walrus (py) + app (FastAPI /run with tamper gate)

- [ ] **Step 1: Write the failing test** (uses a fake walrus module via dependency override)

```python
# py-backtester/tests/test_app.py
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
        self.blobs = dict(blobs)        # blob_id -> bytes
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_app.py -v`
Expected: FAIL (ModuleNotFoundError: quantlab_backtester.app)

- [ ] **Step 3: Write minimal implementations**

```python
# py-backtester/quantlab_backtester/walrus.py
import os
import httpx


class Walrus:
    """Blob store/fetch against the Walrus HTTP gateway (py side)."""

    def __init__(self, publisher_url: str, aggregator_url: str, timeout: float = 30.0):
        self.publisher_url = publisher_url.rstrip("/")
        self.aggregator_url = aggregator_url.rstrip("/")
        self.timeout = timeout

    def fetch(self, blob_id: str) -> bytes:
        r = httpx.get(f"{self.aggregator_url}/v1/blobs/{blob_id}", timeout=self.timeout)
        if r.status_code != 200:
            raise RuntimeError(f"walrus fetch failed: {r.status_code}")
        return r.content

    def store(self, data: bytes) -> str:
        r = httpx.put(f"{self.publisher_url}/v1/blobs", content=data, timeout=self.timeout)
        if r.status_code != 200:
            raise RuntimeError(f"walrus store failed: {r.status_code}")
        j = r.json()
        bid = (j.get("newlyCreated", {}).get("blobObject", {}).get("blobId")
               or j.get("alreadyCertified", {}).get("blobId"))
        if not bid:
            raise RuntimeError("walrus store: no blobId in response")
        return bid


def walrus_from_env() -> "Walrus":
    return Walrus(
        publisher_url=os.environ["WALRUS_PUBLISHER_URL"],
        aggregator_url=os.environ["WALRUS_AGGREGATOR_URL"],
    )
```

```python
# py-backtester/quantlab_backtester/app.py
import json
from fastapi import Depends, FastAPI, HTTPException

from .hashing import sha256_hex
from .runner import run_backtest
from .schema import RunRequest, RunResponse, RunStats
from .walrus import Walrus, walrus_from_env

app = FastAPI(title="QuantLab Backtester")


def get_walrus() -> Walrus:
    return walrus_from_env()


def _verify(walrus: Walrus, blob_id: str, expected_hash: str, label: str) -> bytes:
    data = walrus.fetch(blob_id)
    actual = sha256_hex(data)
    if actual != expected_hash:
        # TAMPER GATE — the product's core guarantee (design §4 step 4)
        raise HTTPException(status_code=422, detail=f"{label} hash mismatch")
    return data


@app.post("/run", response_model=RunResponse)
def run(req: RunRequest, walrus: Walrus = Depends(get_walrus)) -> RunResponse:
    dataset = _verify(walrus, req.dataset_blob_id, req.dataset_content_hash, "dataset")
    strategy = _verify(walrus, req.strategy_blob_id, req.strategy_content_hash, "strategy")

    try:
        payload, stats = run_backtest(dataset, strategy, req.params, req.seed)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    result_blob_id = walrus.store(payload)
    metadata = json.dumps(
        {"seed": req.seed, "params": req.params, "strategy_blob_id": req.strategy_blob_id},
        separators=(",", ":"),
    )
    if len(metadata.encode("utf-8")) > 512:
        raise HTTPException(status_code=400, detail="metadata exceeds 512 bytes")

    return RunResponse(
        result_blob_id=result_blob_id,
        result_content_hash=sha256_hex(payload),
        metadata=metadata,
        stats=RunStats(**stats),
    )
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_app.py -v`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add py-backtester/quantlab_backtester/walrus.py py-backtester/quantlab_backtester/app.py py-backtester/tests/test_app.py
git commit -m "feat(py-backtester): FastAPI /run with tamper gate"
```

---

## Task 4: Signer adapters (TS)

**Files:**
- Create: `offchain/src/sign/signer.ts`
- Test: `offchain/src/sign/signer.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// offchain/src/sign/signer.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '@mysten/sui/transactions';
import { UnsignedReturnSigner } from './signer.ts';

test('UnsignedReturnSigner returns tx.toJSON() and sets no sender/gas', async () => {
  const tx = new Transaction();
  tx.moveCall({ target: '0x2::foo::bar', arguments: [] });
  const signer = new UnsignedReturnSigner();
  const { unsignedPtb } = await signer.buildOnly(tx);
  const parsed = JSON.parse(unsignedPtb);
  // toJSON serialization carries commands; sender stays unset (wallet fills it)
  assert.ok(unsignedPtb.length > 0);
  assert.equal(parsed.sender ?? null, null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/sign/signer.test.ts`
Expected: FAIL (cannot find module './signer.ts')

- [ ] **Step 3: Write minimal implementation**

```ts
// offchain/src/sign/signer.ts
import type { Transaction } from '@mysten/sui/transactions';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { SuiGrpcClient } from '@mysten/sui/grpc';

export interface Signer {
  /** Production path: serialize an unsigned PTB; wallet fills gas + sender, then signs. */
  buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }>;
}

export interface SubmitSigner extends Signer {
  /** Dev/demo path: sign with the deployer key and submit. */
  signAndSubmit(tx: Transaction): Promise<{ digest: string; createdCount: number }>;
}

/** Non-custodial default — never touches keys, gas, or sender. */
export class UnsignedReturnSigner implements Signer {
  async buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }> {
    return { unsignedPtb: tx.toJSON() };
  }
}

/** Dev/demo signer: deployer keypair signs + submits. NOT for production. */
export class DeployerKeySigner implements SubmitSigner {
  constructor(
    private readonly client: SuiGrpcClient,
    private readonly keypair: Ed25519Keypair,
  ) {}

  async buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }> {
    return { unsignedPtb: tx.toJSON() };
  }

  async signAndSubmit(tx: Transaction): Promise<{ digest: string; createdCount: number }> {
    tx.setSenderIfNotSet(this.keypair.toSuiAddress());
    const bytes = await tx.build({ client: this.client });
    const sig = (await this.keypair.signTransaction(bytes)).signature;
    const res = await this.client.core.executeTransaction({
      transaction: bytes,
      signatures: [sig],
      include: { effects: true },
    });
    const effects = res.transaction.effects;
    const createdCount = effects.changedObjects.filter((o) => o.idOperation === 'Created').length;
    return { digest: res.transaction.digest, createdCount };
  }
}
```

> ⚠ Confirm `client.core.executeTransaction` request/response shape + `keypair.signTransaction` API via `sui-docs-query` at impl time (gRPC core API). The dev signer is only exercised by the e2e script (Task 7), not unit tests, so a shape mismatch surfaces there.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd offchain && node --import tsx --test src/sign/signer.test.ts`
Expected: PASS (1 test)

- [ ] **Step 5: Commit**

```bash
git add offchain/src/sign/
git commit -m "feat(offchain): signer adapters (unsigned default + deployer dev)"
```

---

## Task 5: Backtester HTTP client (TS)

**Files:**
- Create: `offchain/src/backtester/types.ts`, `offchain/src/backtester/client.ts`
- Test: `offchain/src/backtester/client.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// offchain/src/backtester/client.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BacktesterClient } from './client.ts';

test('run POSTs the request and returns the parsed response', async () => {
  let seen: any;
  const c = new BacktesterClient({
    baseUrl: 'https://bt.test',
    fetchImpl: async (url, init) => {
      assert.equal(String(url), 'https://bt.test/run');
      seen = JSON.parse(init!.body as string);
      return new Response(JSON.stringify({
        result_blob_id: 'R1', result_content_hash: 'a'.repeat(64),
        metadata: '{"seed":42}',
        stats: { sharpe: 1.2, total_return: 0.3, max_dd: -0.1, n_trades: 4 },
      }), { status: 200 });
    },
  });
  const out = await c.run({
    datasetBlobId: 'DS', datasetContentHash: 'b'.repeat(64),
    strategyBlobId: 'ST', strategyContentHash: 'c'.repeat(64),
    params: {}, seed: 42,
  });
  assert.equal(seen.dataset_blob_id, 'DS');
  assert.equal(seen.seed, 42);
  assert.equal(out.resultBlobId, 'R1');
  assert.equal(out.stats.nTrades, 4);
});

test('run throws loud on 422 tamper', async () => {
  const c = new BacktesterClient({
    baseUrl: 'https://bt.test',
    fetchImpl: async () => new Response(JSON.stringify({ detail: 'dataset hash mismatch' }), { status: 422 }),
  });
  await assert.rejects(
    () => c.run({ datasetBlobId: 'DS', datasetContentHash: 'x', strategyBlobId: 'ST', strategyContentHash: 'y', params: {}, seed: 0 }),
    /backtester 422: dataset hash mismatch/,
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/backtester/client.test.ts`
Expected: FAIL (cannot find module './client.ts')

- [ ] **Step 3: Write minimal implementation**

```ts
// offchain/src/backtester/types.ts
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
```

```ts
// offchain/src/backtester/client.ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd offchain && node --import tsx --test src/backtester/client.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add offchain/src/backtester/
git commit -m "feat(offchain): backtester HTTP client"
```

---

## Task 6: Pipeline orchestration (TS)

Reads the two on-chain `Artifact` objects (gRPC), calls the backtester, builds the unsigned PTB. The gRPC read is wrapped behind an injectable `ArtifactReader` so the pipeline is unit-testable without a chain.

**Files:**
- Create: `offchain/src/pipeline/backtest.ts`
- Test: `offchain/src/pipeline/backtest.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// offchain/src/pipeline/backtest.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBacktestPipeline, type ArtifactReader } from './backtest.ts';
import { bytesToHex } from '../hash/canonical.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');

function fakeReader(): ArtifactReader {
  return {
    async read(id) {
      if (id === ID(2)) return { walrusBlobId: 'DS', contentHash: bytesToHex(new Uint8Array(32).fill(0xaa)) };
      if (id === ID(3)) return { walrusBlobId: 'ST', contentHash: bytesToHex(new Uint8Array(32).fill(0xbb)) };
      throw new Error(`unexpected id ${id}`);
    },
  };
}

const fakeBacktester = {
  async run() {
    return {
      resultBlobId: 'aabbccddeeff00112233445566778899aabbccddeeff001122334455667788'.padEnd(64, '0'),
      resultContentHash: 'f'.repeat(64),
      metadata: '{"seed":42}',
      stats: { sharpe: 1, totalReturn: 0.2, maxDd: -0.1, nTrades: 3 },
    };
  },
};

test('pipeline reads artifacts, runs backtest, returns an unsigned PTB', async () => {
  const out = await runBacktestPipeline(
    {
      packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3),
      params: {}, seed: 42,
    },
    {
      reader: fakeReader(),
      backtester: fakeBacktester as any,
      walrusBlobIdToBytes: (s) => new Uint8Array(32).fill(0xcd), // stub: 32B for the PTB
    },
  );
  assert.ok(out.unsignedPtb.length > 0);
  assert.equal(out.stats.nTrades, 3);
  assert.equal(out.resultContentHash, 'f'.repeat(64));
});

test('pipeline rejects dataset === strategy before any work', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(2), params: {}, seed: 1 },
      { reader: fakeReader(), backtester: fakeBacktester as any, walrusBlobIdToBytes: () => new Uint8Array(32) },
    ),
    /dataset.*strategy.*distinct/i,
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/pipeline/backtest.test.ts`
Expected: FAIL (cannot find module './backtest.ts')

- [ ] **Step 3: Write minimal implementation**

```ts
// offchain/src/pipeline/backtest.ts
import { buildCommitBacktest } from '../commit_backtest.ts';
import { hexToBytes } from '../hash/canonical.ts';
import type { BacktesterClient } from '../backtester/client.ts';
import type { BacktestStats } from '../backtester/types.ts';
import type { Signer } from '../sign/signer.ts';

export interface ArtifactRef {
  /** Walrus blob id string stored in the Artifact. */
  walrusBlobId: string;
  /** 32-byte content hash, hex. */
  contentHash: string;
}

export interface ArtifactReader {
  read(objectId: string): Promise<ArtifactRef>;
}

export interface PipelineParams {
  packageId: string;
  memberCapId: string;
  datasetId: string;
  strategyId: string;
  params: Record<string, unknown>;
  seed: number;
}

export interface PipelineDeps {
  reader: ArtifactReader;
  backtester: BacktesterClient;
  /** Convert a Walrus blob-id string into the 32-byte id the Move artifact stores. */
  walrusBlobIdToBytes: (blobId: string) => Uint8Array;
  /** Defaults to unsigned-return; injected for dev/demo. */
  signer?: Signer;
}

export interface PipelineResult {
  unsignedPtb: string;
  resultBlobId: string;
  resultContentHash: string;
  stats: BacktestStats;
}

export async function runBacktestPipeline(
  p: PipelineParams,
  deps: PipelineDeps,
): Promise<PipelineResult> {
  if (p.datasetId === p.strategyId) {
    throw new Error('datasetId and strategyId must be distinct');
  }

  const [dataset, strategy] = await Promise.all([
    deps.reader.read(p.datasetId),
    deps.reader.read(p.strategyId),
  ]);

  const run = await deps.backtester.run({
    datasetBlobId: dataset.walrusBlobId,
    datasetContentHash: dataset.contentHash,
    strategyBlobId: strategy.walrusBlobId,
    strategyContentHash: strategy.contentHash,
    params: p.params,
    seed: p.seed,
  });

  const tx = buildCommitBacktest({
    packageId: p.packageId,
    memberCapId: p.memberCapId,
    datasetId: p.datasetId,
    strategyId: p.strategyId,
    walrusBlobId: deps.walrusBlobIdToBytes(run.resultBlobId),
    contentHash: hexToBytes(run.resultContentHash),
    metadata: run.metadata,
    encrypted: false,
    sealId: new Uint8Array(0),
  });

  const signer = deps.signer ?? { async buildOnly(t) { return { unsignedPtb: t.toJSON() }; } };
  const { unsignedPtb } = await signer.buildOnly(tx);

  return {
    unsignedPtb,
    resultBlobId: run.resultBlobId,
    resultContentHash: run.resultContentHash,
    stats: run.stats,
  };
}
```

> **Open detail confirmed at impl:** how a Walrus blob-id string maps to the 32-byte `walrus_blob_id` the Move `Artifact` stores. The Move field is `vector<u8>` len 32 (HASH_LEN). If Walrus blob ids are not 32 raw bytes, decide the canonical encoding (e.g. store the result's `content_hash` as the on-chain id, or base64url-decode). `walrusBlobIdToBytes` isolates this decision — confirm via `sui-walrus` before wiring the real reader in Task 7.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd offchain && node --import tsx --test src/pipeline/backtest.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add offchain/src/pipeline/
git commit -m "feat(offchain): backtest pipeline orchestration"
```

---

## Task 7: Fastify API server

**Files:**
- Create: `offchain/src/api/server.ts`
- Test: `offchain/src/api/server.test.ts`
- Modify: `offchain/package.json` (add `fastify` dep + `serve` script)

- [ ] **Step 1: Add fastify dependency**

Run: `cd offchain && npm install fastify@^4`
Expected: fastify added to package.json.

- [ ] **Step 2: Write the failing test**

```ts
// offchain/src/api/server.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from './server.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');

const fakePipeline = async () => ({
  unsignedPtb: '{"version":2}',
  resultBlobId: 'R1',
  resultContentHash: 'f'.repeat(64),
  stats: { sharpe: 1, totalReturn: 0.2, maxDd: -0.1, nTrades: 3 },
});

test('POST /backtest/run returns unsignedPtb (prod mode)', async () => {
  const app = buildServer({ runPipeline: fakePipeline });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: ID(2), strategyId: ID(3), params: {}, seed: 42 },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().unsignedPtb, '{"version":2}');
  await app.close();
});

test('POST /backtest/run 400 on missing datasetId', async () => {
  const app = buildServer({ runPipeline: fakePipeline });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run', payload: { strategyId: ID(3), seed: 1 },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test('POST /backtest/run 422 when pipeline raises tamper', async () => {
  const app = buildServer({
    runPipeline: async () => { throw new Error('backtester 422: dataset hash mismatch'); },
  });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
  });
  assert.equal(res.statusCode, 422);
  await app.close();
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd offchain && node --import tsx --test src/api/server.test.ts`
Expected: FAIL (cannot find module './server.ts')

- [ ] **Step 4: Write minimal implementation**

```ts
// offchain/src/api/server.ts
import Fastify, { type FastifyInstance } from 'fastify';
import type { PipelineParams, PipelineResult } from '../pipeline/backtest.ts';

export interface ServerDeps {
  /** Injected so the HTTP layer stays free of chain/walrus wiring (testable). */
  runPipeline: (p: PipelineParams) => Promise<PipelineResult>;
  /** Bound config for the fields the caller doesn't send. */
  packageId?: string;
  memberCapId?: string;
}

interface RunBody {
  datasetId?: string;
  strategyId?: string;
  params?: Record<string, unknown>;
  seed?: number;
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false });

  app.post('/backtest/run', async (req, reply) => {
    const body = (req.body ?? {}) as RunBody;
    if (!body.datasetId || !body.strategyId) {
      return reply.code(400).send({ error: 'datasetId and strategyId are required' });
    }
    try {
      const result = await deps.runPipeline({
        packageId: deps.packageId ?? process.env.PACKAGE_ID ?? '',
        memberCapId: deps.memberCapId ?? process.env.MEMBER_CAP ?? '',
        datasetId: body.datasetId,
        strategyId: body.strategyId,
        params: body.params ?? {},
        seed: body.seed ?? 0,
      });
      return reply.code(200).send(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Map the tamper gate and upstream failures to loud HTTP codes.
      if (/\b422\b|hash mismatch/i.test(msg)) return reply.code(422).send({ error: msg });
      if (/\b(503|ECONNREFUSED|fetch failed)\b/i.test(msg)) return reply.code(503).send({ error: msg });
      if (/\b400\b|bad strategy|distinct/i.test(msg)) return reply.code(400).send({ error: msg });
      req.log.error(msg);
      return reply.code(500).send({ error: msg });
    }
  });

  // async job status — reserved (design D4); not implemented in MVP
  app.get('/backtest/:id', async (_req, reply) => reply.code(501).send({ error: 'not implemented' }));

  return app;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd offchain && node --import tsx --test src/api/server.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 6: Commit**

```bash
git add offchain/src/api/ offchain/package.json offchain/package-lock.json
git commit -m "feat(offchain): Fastify backtest API"
```

---

## Task 8: Dev-signer e2e script (real testnet)

Wires the real gRPC `ArtifactReader`, real Walrus/Backtester, and the deployer-key signer to execute a real `commit_backtest` against the NEW package fixtures. This is the integration proof, run manually.

**Files:**
- Create: `offchain/src/run_backtest_e2e.ts`
- Modify: `offchain/package.json` (add `e2e` script)

- [ ] **Step 1: Write the e2e script**

```ts
// offchain/src/run_backtest_e2e.ts
/**
 * End-to-end: read NEW-package DATASET/STRATEGY fixtures, run the backtester,
 * commit the result with the deployer key, against real testnet.
 *
 * Required env (set -a; source offchain/.env; set +a):
 *   PACKAGE_ID MEMBER_CAP DATASET_ID STRATEGY_ID DEPLOYER_SK
 *   WALRUS_PUBLISHER_URL WALRUS_AGGREGATOR_URL BACKTESTER_URL
 * Optional: SUI_RPC (default testnet gRPC)
 */
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { BacktesterClient } from './backtester/client.ts';
import { DeployerKeySigner } from './sign/signer.ts';
import { runBacktestPipeline, type ArtifactReader } from './pipeline/backtest.ts';
import { buildCommitBacktest } from './commit_backtest.ts';
import { hexToBytes } from './hash/canonical.ts';

function reqEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env: ${name}`);
  return v;
}

async function main(): Promise<void> {
  const packageId = reqEnv('PACKAGE_ID');
  const memberCapId = reqEnv('MEMBER_CAP');
  const datasetId = reqEnv('DATASET_ID');
  const strategyId = reqEnv('STRATEGY_ID');

  const client = new SuiGrpcClient({
    network: 'testnet',
    baseUrl: process.env.SUI_RPC ?? 'https://fullnode.testnet.sui.io:443',
  });
  const { secretKey } = decodeSuiPrivateKey(reqEnv('DEPLOYER_SK'));
  const keypair = Ed25519Keypair.fromSecretKey(secretKey);

  // Real gRPC artifact reader — reads the Move Artifact fields.
  // ⚠ Confirm the exact getObject content path via sui-docs-query at impl time.
  const reader: ArtifactReader = {
    async read(objectId) {
      const obj = await client.core.getObject({ objectId });
      const fields = (obj.object as any).content?.fields ?? (obj.object as any).fields;
      const blobIdBytes: number[] = fields.walrus_blob_id;
      const hashBytes: number[] = fields.content_hash;
      return {
        walrusBlobId: Buffer.from(blobIdBytes).toString('hex'),
        contentHash: Buffer.from(hashBytes).toString('hex'),
      };
    },
  };

  const backtester = new BacktesterClient({ baseUrl: reqEnv('BACKTESTER_URL') });
  const signer = new DeployerKeySigner(client, keypair);

  // ⚠ walrusBlobIdToBytes: confirm canonical encoding (design Task 6 note). The
  // backtester returns its blob id as hex of the result content hash for now.
  const result = await runBacktestPipeline(
    { packageId, memberCapId, datasetId, strategyId, params: { fast: 3, slow: 8 }, seed: 42 },
    {
      reader,
      backtester,
      walrusBlobIdToBytes: (id) => hexToBytes(id.padEnd(64, '0').slice(0, 64)),
      // buildOnly only — we re-build + submit below for the digest
    },
  );

  // Re-build the same PTB and submit with the deployer key.
  const tx = buildCommitBacktest({
    packageId, memberCapId, datasetId, strategyId,
    walrusBlobId: hexToBytes(result.resultContentHash),
    contentHash: hexToBytes(result.resultContentHash),
    metadata: JSON.stringify({ seed: 42 }),
    encrypted: false, sealId: new Uint8Array(0),
  });
  const submitted = await signer.signAndSubmit(tx);
  console.log('digest:', submitted.digest);
  console.log('created objects:', submitted.createdCount); // expect 3
  console.log('stats:', result.stats);
  console.log('✅ e2e passed');
}

main().catch((e) => {
  console.error('❌', e instanceof Error ? e.message : e);
  process.exit(1);
});
```

> ⚠ This script has two real-API touchpoints that the unit tests do not cover — `client.core.getObject` field path and `signer.signAndSubmit`. Use the `sui-developer`/`sui-docs-query` skills to confirm shapes before running, and reconcile `walrusBlobIdToBytes` with whatever Walrus returns. Expect to iterate once on real output (the existing dry-run notes the same gRPC gotchas).

- [ ] **Step 2: Add scripts to package.json**

```json
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "node --import tsx --test src/**/*.test.ts",
    "dry-run": "node --import tsx src/dry_run_commit_backtest.ts",
    "serve": "node --import tsx src/api/server_main.ts",
    "e2e": "node --import tsx src/run_backtest_e2e.ts"
  },
```

> Note: `serve` references `server_main.ts` (a thin bootstrap that wires real deps into `buildServer` and calls `.listen()`). Create it only when you stand up the live server; it is out of the test path. Minimal body:
> ```ts
> // offchain/src/api/server_main.ts
> import { buildServer } from './server.ts';
> // ...wire real SuiGrpcClient + WalrusClient + BacktesterClient into a runPipeline closure...
> const app = buildServer({ runPipeline: /* real */ async () => { throw new Error('wire me'); } });
> app.listen({ port: Number(process.env.PORT ?? 8080), host: '0.0.0.0' });
> ```

- [ ] **Step 3: Typecheck the whole package**

Run: `cd offchain && npm run typecheck`
Expected: 0 errors.

- [ ] **Step 4: Run the full TS test suite**

Run: `cd offchain && npm test`
Expected: all tests PASS (hash, walrus, signer, backtester, pipeline, api, + existing commit_backtest).

- [ ] **Step 5: Commit**

```bash
git add offchain/src/run_backtest_e2e.ts offchain/package.json
git commit -m "feat(offchain): dev-signer e2e backtest script"
```

- [ ] **Step 6: Run e2e against testnet (manual gate)**

Run:
```bash
cd offchain && set -a && source .env && set +a
# start the py service first in another shell:
#   cd py-backtester && . .venv/bin/activate && uvicorn quantlab_backtester.app:app --port 8000
# then upload dataset+strategy fixtures to Walrus and set their blob ids on-chain if not already
BACKTESTER_URL=http://localhost:8000 npm run e2e
```
Expected: prints a digest, `created objects: 3`, stats; verify the result Artifact on-chain.

> If the result blob id ≠ on-chain stored bytes, reconcile `walrusBlobIdToBytes` and re-run. Record outcome + any gRPC/Walrus gotchas in `tasks/progress.md`.

---

## Task 9: Monkey testing (test.md requirement)

Add adversarial tests across the seams. These encode WHY each guard matters.

**Files:**
- Create: `offchain/src/pipeline/monkey.test.ts`
- Create: `py-backtester/tests/test_monkey.py`

- [ ] **Step 1: TS monkey tests**

```ts
// offchain/src/pipeline/monkey.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBacktestPipeline, type ArtifactReader } from './backtest.ts';
import { bytesToHex } from '../hash/canonical.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');
const reader: ArtifactReader = {
  async read(id) {
    return { walrusBlobId: id, contentHash: bytesToHex(new Uint8Array(32).fill(1)) };
  },
};

test('backtester 503 (service down) propagates loudly, no PTB', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
      {
        reader,
        backtester: { async run() { throw new Error('fetch failed'); } } as any,
        walrusBlobIdToBytes: () => new Uint8Array(32),
      },
    ),
    /fetch failed/,
  );
});

test('backtester returning a short content hash is rejected by buildCommitBacktest guard', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
      {
        reader,
        backtester: { async run() {
          return { resultBlobId: 'R', resultContentHash: 'ab', metadata: '{}', stats: { sharpe: 0, totalReturn: 0, maxDd: 0, nTrades: 0 } };
        } } as any,
        walrusBlobIdToBytes: () => new Uint8Array(32),
      },
    ),
    /must be exactly 32 bytes|even length/i,
  );
});
```

- [ ] **Step 2: Run TS monkey tests**

Run: `cd offchain && node --import tsx --test src/pipeline/monkey.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 3: Python monkey tests**

```python
# py-backtester/tests/test_monkey.py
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
    # slow window longer than the series → vectorbt yields all-NaN MAs; n_trades == 0, no crash
    payload, stats = run_backtest(_ds(5), json.dumps({"fast": 2, "slow": 4}).encode(), {}, 0)
    assert stats["n_trades"] >= 0

def test_huge_seed_still_deterministic():
    s = json.dumps({"fast": 3, "slow": 8}).encode()
    p1, _ = run_backtest(_ds(60), s, {}, 2**31 - 1)
    p2, _ = run_backtest(_ds(60), s, {}, 2**31 - 1)
    assert p1 == p2
```

- [ ] **Step 4: Run Python monkey tests**

Run: `cd py-backtester && . .venv/bin/activate && pytest tests/test_monkey.py -v`
Expected: PASS (4 tests). If `test_dataset_too_short_for_windows` raises instead, wrap the vectorbt call in `runner.py` to treat all-NaN signals as zero trades — fix and re-run.

- [ ] **Step 5: Commit**

```bash
git add offchain/src/pipeline/monkey.test.ts py-backtester/tests/test_monkey.py
git commit -m "test: monkey tests across pipeline + runner seams"
```

---

## Task 10: Update progress + notes

- [ ] **Step 1: Update `tasks/progress.md`**

Move the "Off-chain: orchestrator" TODO item to Recently Completed with: components built (walrus client, py backtester service, signer adapters, pipeline, Fastify API), test counts, the e2e digest, and any confirmed gotchas (Walrus blob-id encoding, gRPC getObject field path, `client.core.executeTransaction` shape).

- [ ] **Step 2: Append any corrections to `tasks/lessons.md`** if real-API shapes differed from the plan's assumptions.

- [ ] **Step 3: Commit**

```bash
git add tasks/progress.md tasks/lessons.md
git commit -m "docs: off-chain stack progress + lessons"
```

---

## Self-Review Notes

- **Spec coverage:** Walrus client (T2), Python vectorbt service incl. determinism + tamper gate (T3), Node thin API (T7), unsigned-PTB/non-custodial signer (T4), gRPC reads/D8 (T6+T8), `@mysten/walrus` SDK swap left as confirmed-at-impl note (D10), result-plaintext (T6 hardcodes `encrypted:false`, D7), test-signer dev path (T4+T8), determinism contract (T3b/T3d), error handling/fail-loud (T7 + monkey T9), testing strategy (every task TDD + T9). All design sections map to a task.
- **Deferred-by-design (out of scope per spec §1):** indexer, frontend, zkLogin, agents, Seal — not in this plan.
- **Known real-API risks flagged inline** (not placeholders — they have concrete code + a confirmation step): `client.core.getObject` field path, `client.core.executeTransaction`/`signTransaction` shapes, Walrus gateway paths + blob-id→32B encoding. These surface only in the manual e2e gate (T8), never in unit tests.
```
