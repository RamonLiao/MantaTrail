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
        # TAMPER GATE - the product's core guarantee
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
