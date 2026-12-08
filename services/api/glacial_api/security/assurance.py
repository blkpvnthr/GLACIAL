"""Authentication Assurance Level (AAL) — derived ONLY from the verified Supabase JWT.

Supabase/GoTrue stamps `aal` ("aal1" | "aal2") into the access token and records the
authentication methods (and their timestamps) in the `amr` claim. AAL2 means a second
factor was verified in THIS session. We never infer AAL2 from the presence of an OAuth
provider, a `user_metadata` flag, or any client-supplied value (directive §6) — only from
claims that the canonical identity provider signed and we independently verified.

Fail-closed: anything we cannot positively read as AAL2 is treated as AAL1.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any, Optional


class AAL(str, Enum):
    AAL1 = "aal1"
    AAL2 = "aal2"


_ORDER = {AAL.AAL1: 1, AAL.AAL2: 2}


def aal_at_least(level: AAL, minimum: AAL) -> bool:
    return _ORDER[level] >= _ORDER[minimum]


def aal_from_claims(claims: dict[str, Any]) -> AAL:
    """Read AAL from verified claims. Only the exact string "aal2" is AAL2 (fail-closed)."""
    return AAL.AAL2 if claims.get("aal") == "aal2" else AAL.AAL1


def auth_time_from_claims(claims: dict[str, Any]) -> Optional[int]:
    """Most-recent authentication timestamp (epoch seconds) from the `amr` claim.

    Used for recent-reauthentication checks on sensitive live-trading operations
    (directive §6). GoTrue records each method as ``{"method": ..., "timestamp": <epoch>}``.
    Falls back to the standard ``auth_time`` / ``iat`` claim when ``amr`` is absent.
    """
    amr = claims.get("amr")
    stamps: list[int] = []
    if isinstance(amr, list):
        for entry in amr:
            if isinstance(entry, dict) and isinstance(entry.get("timestamp"), (int, float)):
                stamps.append(int(entry["timestamp"]))
    if stamps:
        return max(stamps)
    for k in ("auth_time", "iat"):
        v = claims.get(k)
        if isinstance(v, (int, float)):
            return int(v)
    return None


@dataclass(frozen=True, slots=True)
class Assurance:
    """The session's verified assurance, carried on the principal."""
    aal: AAL
    authenticated_at: Optional[int]  # epoch seconds of the most recent factor, if known
    session_id: Optional[str]

    def satisfies(self, minimum: AAL) -> bool:
        return aal_at_least(self.aal, minimum)

    def recently_authenticated(self, *, now: int, max_age_seconds: int) -> bool:
        """True if the most recent authentication is within ``max_age_seconds`` of ``now``.

        Fail-closed: unknown authentication time is treated as NOT recent.
        """
        if self.authenticated_at is None:
            return False
        return (now - self.authenticated_at) <= max_age_seconds


def assurance_from_claims(claims: dict[str, Any]) -> Assurance:
    return Assurance(
        aal=aal_from_claims(claims),
        authenticated_at=auth_time_from_claims(claims),
        session_id=(claims.get("session_id") if isinstance(claims.get("session_id"), str) else None),
    )
