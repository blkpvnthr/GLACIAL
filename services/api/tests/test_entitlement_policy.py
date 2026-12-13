"""Centralized universe entitlement policy (M7, directive §1)."""

from __future__ import annotations

from glacial_api.entitlements.policy import (
    load_universe_limits,
    symbol_count_check,
    universe_create_check,
)


def test_default_universe_counts_per_plan():
    assert universe_create_check("free", 0).allowed
    assert not universe_create_check("free", 1).allowed
    assert universe_create_check("pro", 9).allowed
    assert not universe_create_check("pro", 10).allowed
    # premium is unlimited
    assert universe_create_check("premium", 10_000).allowed


def test_universe_limit_reason_code():
    d = universe_create_check("free", 1)
    assert not d.allowed
    assert d.reason == "universe_limit_exceeded"
    assert d.limit == 1


def test_unknown_plan_fails_closed_to_free():
    assert universe_create_check(None, 0).allowed
    assert not universe_create_check(None, 1).allowed
    assert not universe_create_check("enterprise", 1).allowed


def test_symbol_cap_uniform_30():
    for plan in ("free", "pro", "premium"):
        assert symbol_count_check(plan, 30).allowed
        d = symbol_count_check(plan, 31)
        assert not d.allowed
        assert d.reason == "universe_symbol_limit_exceeded"
        assert d.limit == 30


def test_symbol_count_minimum_one():
    d = symbol_count_check("free", 0)
    assert not d.allowed
    assert d.reason == "universe_symbol_limit_exceeded"


def test_env_override_counts(monkeypatch):
    monkeypatch.setenv("GLACIAL_LIMIT_FREE_MAX_UNIVERSES", "3")
    monkeypatch.setenv("GLACIAL_LIMIT_PRO_MAX_UNIVERSES", "unlimited")
    assert universe_create_check("free", 2).allowed
    assert not universe_create_check("free", 3).allowed
    assert universe_create_check("pro", 9999).allowed


def test_env_override_uniform_symbols(monkeypatch):
    monkeypatch.setenv("GLACIAL_LIMIT_MAX_SYMBOLS_PER_UNIVERSE", "50")
    assert symbol_count_check("free", 50).allowed
    assert not symbol_count_check("premium", 51).allowed


def test_construction_limit_independent_of_strategy_limit():
    # The universe-construction symbol cap is its own key; no strategy limit leaks in.
    limits = load_universe_limits()
    for plan in ("free", "pro", "premium"):
        assert limits[plan]["max_symbols_per_universe"] == 30
        assert "strategy" not in " ".join(limits[plan].keys())
