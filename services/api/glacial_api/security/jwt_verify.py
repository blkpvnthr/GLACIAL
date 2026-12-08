"""Supabase JWT verification — local signature + issuer + audience + expiry validation.

Supports asymmetric verification via the project's JWKS (RS256/ES256, production) and a
shared-secret path (HS256) for local/testing. Algorithms are ALWAYS explicit — an
``alg: none`` or mismatched-algorithm token can never be accepted. A verification
failure raises :class:`JwtError`; the caller maps it to 401 (never 500/503, which is
reserved for an identity-provider outage).
"""

from __future__ import annotations

from typing import Any, Optional

import jwt
from jwt import InvalidTokenError, PyJWKClient


class JwtError(Exception):
    """Token is missing, malformed, expired, mis-signed, or has a wrong iss/aud."""


class JwtVerifier:
    def __init__(
        self,
        *,
        issuer: str,
        audience: str,
        hs256_secret: Optional[str] = None,
        jwks_url: Optional[str] = None,
        leeway: int = 10,
    ) -> None:
        if not (hs256_secret or jwks_url):
            raise ValueError("JwtVerifier requires hs256_secret or jwks_url")
        self._issuer = issuer
        self._audience = audience
        self._hs256_secret = hs256_secret
        self._leeway = leeway
        self._jwks_client = PyJWKClient(jwks_url) if jwks_url else None

    def verify(self, token: Optional[str]) -> dict[str, Any]:
        if not token or not isinstance(token, str):
            raise JwtError("missing bearer token")
        try:
            if self._hs256_secret is not None:
                key: Any = self._hs256_secret
                algorithms = ["HS256"]
            else:
                assert self._jwks_client is not None
                key = self._jwks_client.get_signing_key_from_jwt(token).key
                algorithms = ["RS256", "ES256"]
            return jwt.decode(
                token,
                key,
                algorithms=algorithms,  # explicit allow-list — 'none' can never match
                issuer=self._issuer,
                audience=self._audience,
                leeway=self._leeway,
                options={"require": ["exp", "iss", "aud"], "verify_signature": True},
            )
        except InvalidTokenError as exc:
            raise JwtError(f"invalid token: {type(exc).__name__}") from exc
        except Exception as exc:  # noqa: BLE001 — JWKS/key resolution failure
            raise JwtError(f"token verification failed: {type(exc).__name__}") from exc
