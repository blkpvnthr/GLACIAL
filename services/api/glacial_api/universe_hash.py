"""Deterministic content hash for immutable universe snapshots (M7, directive §5).

The hash lets downstream analysis (backtests, ATLAS optimization, STRIX verification)
reference an EXACT, reproducible security set. It is stable across process runs, key
ordering, and symbol input order, and is sensitive to symbol / asset-class / canonical-id.

Canonicalization:
  1. Each symbol element is normalized to {symbol, asset_class, canonical_id}.
  2. Symbols are de-duplicated by (asset_class, symbol).
  3. Symbols are sorted by (asset_class, symbol).
  4. The canonical document {schema_version, symbols:[...]} is serialized as compact JSON
     with sorted keys and no whitespace, UTF-8 encoded.
  5. content_hash = "sha256:" + hex(sha256(canonical_bytes)).
"""

from __future__ import annotations

import hashlib
import json
from typing import Any, Iterable


def canonical_symbols(symbols: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Normalize → de-duplicate (by asset_class, symbol) → sort."""
    seen: dict[tuple[str, str], dict[str, Any]] = {}
    for s in symbols:
        symbol = str(s["symbol"]).strip().upper()
        asset_class = str(s.get("asset_class") or "us_equity").strip().lower()
        canonical_id = s.get("canonical_id")
        canonical_id = str(canonical_id) if canonical_id not in (None, "") else None
        key = (asset_class, symbol)
        # First occurrence wins; a later duplicate does not override canonical_id.
        if key not in seen:
            seen[key] = {"symbol": symbol, "asset_class": asset_class, "canonical_id": canonical_id}
    return [seen[k] for k in sorted(seen.keys())]


def canonical_document(symbols: Iterable[dict[str, Any]], *, schema_version: int = 1) -> dict[str, Any]:
    return {"schema_version": int(schema_version), "symbols": canonical_symbols(symbols)}


def canonical_json(symbols: Iterable[dict[str, Any]], *, schema_version: int = 1) -> str:
    return json.dumps(
        canonical_document(symbols, schema_version=schema_version),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def content_hash(symbols: Iterable[dict[str, Any]], *, schema_version: int = 1) -> str:
    payload = canonical_json(symbols, schema_version=schema_version).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def asset_class_distribution(symbols: Iterable[dict[str, Any]]) -> dict[str, int]:
    """Count of symbols per asset class, over the canonicalized set."""
    dist: dict[str, int] = {}
    for s in canonical_symbols(symbols):
        dist[s["asset_class"]] = dist.get(s["asset_class"], 0) + 1
    return dist
