"""Centralized, server-side entitlement policy (M7).

Single source of truth for subscription-scoped construction limits. Never hardcode
limits in routes, repositories, or the client — import from here.
"""

from .policy import (
    UNIVERSE_LIMITS,
    LimitCheck,
    load_universe_limits,
    symbol_count_check,
    universe_create_check,
)

__all__ = [
    "UNIVERSE_LIMITS",
    "LimitCheck",
    "load_universe_limits",
    "symbol_count_check",
    "universe_create_check",
]
