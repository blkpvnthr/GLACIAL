"""Subscription-scoped universe construction limits (M7, directive §1).

Centralized so the limits live in exactly ONE place and are configurable via environment
rather than hardcoded throughout the application. These limits govern UNIVERSE CONSTRUCTION
only; they are deliberately INDEPENDENT of any future strategy-specific ticker limit
(a separate concept with its own key/enforcement).

Defaults (approved 2026-12-13):
    free    → 1 saved universe
    pro     → 10 saved universes
    premium → unlimited saved universes
    uniform → 30 symbols per universe (all tiers)

Enforcement layering (defence in depth):
  1. This policy — the authoritative decision (pure, testable).
  2. Transactional check in the universe repository (row lock + count under the same
     transaction) so concurrent create/duplicate cannot race past max_universes.
  3. A database CHECK on universe_snapshots (jsonb_array_length(symbols) <= 30).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional

# None = unlimited.
UNIVERSE_LIMITS: dict[str, dict[str, Optional[int]]] = {
    "free": {"max_universes": 1, "max_symbols_per_universe": 30},
    "pro": {"max_universes": 10, "max_symbols_per_universe": 30},
    "premium": {"max_universes": None, "max_symbols_per_universe": 30},
}

# Unknown/missing plan falls back to the most restrictive tier (fail-closed).
_FALLBACK_PLAN = "free"


def _env_int(name: str) -> Optional[int]:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return None
    v = raw.strip().lower()
    if v in {"none", "unlimited", "-1"}:
        return None
    return int(v)


def load_universe_limits(env: Optional[dict] = None) -> dict[str, dict[str, Optional[int]]]:
    """Return the limits with optional per-plan env overrides.

    Overrides (leave unset to keep defaults):
      GLACIAL_LIMIT_<PLAN>_MAX_UNIVERSES   (int | 'none'|'unlimited')
      GLACIAL_LIMIT_MAX_SYMBOLS_PER_UNIVERSE (int; uniform across plans)
    """
    e = os.environ if env is None else env
    limits = {plan: dict(vals) for plan, vals in UNIVERSE_LIMITS.items()}
    uniform_symbols = e.get("GLACIAL_LIMIT_MAX_SYMBOLS_PER_UNIVERSE")
    for plan in limits:
        key = f"GLACIAL_LIMIT_{plan.upper()}_MAX_UNIVERSES"
        if e.get(key) is not None and e.get(key, "").strip() != "":
            v = e[key].strip().lower()
            limits[plan]["max_universes"] = None if v in {"none", "unlimited", "-1"} else int(v)
        if uniform_symbols is not None and uniform_symbols.strip() != "":
            limits[plan]["max_symbols_per_universe"] = int(uniform_symbols)
    return limits


def _limits_for(plan: Optional[str], env: Optional[dict] = None) -> dict[str, Optional[int]]:
    table = load_universe_limits(env)
    return table.get((plan or "").lower(), table[_FALLBACK_PLAN])


@dataclass(frozen=True, slots=True)
class LimitCheck:
    """Pure decision. `reason` mirrors AuthzReason / error codes when not allowed."""

    allowed: bool
    reason: str = "allowed"
    detail: str = ""
    limit: Optional[int] = None


def universe_create_check(
    plan: Optional[str], current_count: int, *, env: Optional[dict] = None
) -> LimitCheck:
    """May this tenant (on `plan`) create one more saved universe given `current_count`?

    `current_count` is the number of universes ALREADY persisted for the tenant, counted
    inside the same transaction that will perform the insert (caller's responsibility).
    """
    max_universes = _limits_for(plan, env)["max_universes"]
    if max_universes is None:  # unlimited
        return LimitCheck(True)
    if current_count >= max_universes:
        return LimitCheck(
            False,
            reason="universe_limit_exceeded",
            detail=(
                f"plan '{plan or _FALLBACK_PLAN}' allows at most {max_universes} saved "
                f"universe(s); {current_count} already exist"
            ),
            limit=max_universes,
        )
    return LimitCheck(True, limit=max_universes)


def symbol_count_check(
    plan: Optional[str], n_symbols: int, *, env: Optional[dict] = None
) -> LimitCheck:
    """Does a universe of `n_symbols` respect the uniform per-universe symbol cap?"""
    max_symbols = _limits_for(plan, env)["max_symbols_per_universe"]
    if n_symbols < 1:
        return LimitCheck(
            False,
            reason="universe_symbol_limit_exceeded",
            detail="a universe must contain at least 1 symbol",
            limit=max_symbols,
        )
    if max_symbols is not None and n_symbols > max_symbols:
        return LimitCheck(
            False,
            reason="universe_symbol_limit_exceeded",
            detail=f"a universe may contain at most {max_symbols} symbols; got {n_symbols}",
            limit=max_symbols,
        )
    return LimitCheck(True, limit=max_symbols)
