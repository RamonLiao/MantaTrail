import hashlib
import json
from typing import Any


def canonical_json(obj: Any) -> bytes:
    """Deterministic JSON: sorted keys, no whitespace, UTF-8.

    The hashed payload MUST be byte-identical across runs/machines, so the
    content hash is reproducible (bit-identical re-run). No timestamps,
    no set ordering, no insertion-order dependence.
    """
    return json.dumps(
        obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
