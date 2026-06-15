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
