"""Tenant role model — a total order (viewer < analyst < admin < owner)."""

from __future__ import annotations

from enum import Enum


class Role(str, Enum):
    VIEWER = "viewer"
    ANALYST = "analyst"
    ADMIN = "admin"
    OWNER = "owner"


_ORDER = {Role.VIEWER: 0, Role.ANALYST: 1, Role.ADMIN: 2, Role.OWNER: 3}


def role_at_least(role: Role, minimum: Role) -> bool:
    """True if ``role`` satisfies (is >=) the ``minimum`` required role."""
    return _ORDER[role] >= _ORDER[minimum]


def parse_role(value: str) -> Role | None:
    try:
        return Role(value)
    except ValueError:
        return None
