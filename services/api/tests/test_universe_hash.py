"""Deterministic universe content-hash + canonicalization (M7, directive §5)."""

from __future__ import annotations

from glacial_api.universe_hash import (
    asset_class_distribution,
    canonical_symbols,
    content_hash,
)


def _syms(*pairs):
    return [{"symbol": s, "asset_class": a, "canonical_id": c} for s, a, c in pairs]


def test_hash_is_order_independent():
    a = _syms(("AAPL", "us_equity", "id1"), ("MSFT", "us_equity", "id2"))
    b = _syms(("MSFT", "us_equity", "id2"), ("AAPL", "us_equity", "id1"))
    assert content_hash(a) == content_hash(b)


def test_hash_is_case_and_whitespace_normalized():
    a = [{"symbol": " aapl ", "asset_class": "US_EQUITY", "canonical_id": "id1"}]
    b = [{"symbol": "AAPL", "asset_class": "us_equity", "canonical_id": "id1"}]
    assert content_hash(a) == content_hash(b)


def test_hash_dedupes_by_assetclass_symbol():
    a = _syms(("AAPL", "us_equity", "id1"))
    b = _syms(("AAPL", "us_equity", "id1"), ("AAPL", "us_equity", "id1"))
    assert content_hash(a) == content_hash(b)
    assert len(canonical_symbols(b)) == 1


def test_same_symbol_different_assetclass_is_distinct():
    equity = _syms(("ETH", "us_equity", None))
    crypto = _syms(("ETH", "crypto", None))
    assert content_hash(equity) != content_hash(crypto)
    assert len(canonical_symbols(equity + crypto)) == 2


def test_canonical_id_changes_hash():
    a = _syms(("AAPL", "us_equity", "id1"))
    b = _syms(("AAPL", "us_equity", "id2"))
    assert content_hash(a) != content_hash(b)


def test_schema_version_changes_hash():
    a = _syms(("AAPL", "us_equity", "id1"))
    assert content_hash(a, schema_version=1) != content_hash(a, schema_version=2)


def test_hash_prefix_and_stability():
    a = _syms(("AAPL", "us_equity", "id1"), ("MSFT", "us_equity", "id2"))
    h = content_hash(a)
    assert h.startswith("sha256:")
    assert len(h) == len("sha256:") + 64
    assert content_hash(a) == h  # recompute is identical


def test_missing_canonical_id_treated_as_none():
    a = [{"symbol": "AAPL", "asset_class": "us_equity"}]
    b = _syms(("AAPL", "us_equity", None))
    assert content_hash(a) == content_hash(b)


def test_asset_class_distribution():
    syms = _syms(
        ("AAPL", "us_equity", None),
        ("MSFT", "us_equity", None),
        ("BTC/USD", "crypto", None),
    )
    assert asset_class_distribution(syms) == {"us_equity": 2, "crypto": 1}
