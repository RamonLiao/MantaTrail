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
