"""Security foundation tests (M1.5) — JWT verification + tenant membership + RBAC.

These pin the safety-critical contract: a GLACIAL request is authorized ONLY for the
authenticated user's own tenants, with a sufficient role. Tokens are minted locally
(HS256 with a test secret) so no network/Supabase is required.
"""

from __future__ import annotations

import time

import jwt
import pytest

from glacial_api.security.jwt_verify import JwtError, JwtVerifier
from glacial_api.security.principal import Principal, TenantMembership
from glacial_api.security.roles import Role, role_at_least

ISS = "https://glacial-proj.supabase.co/auth/v1"
AUD = "authenticated"
SECRET = "test-signing-secret-do-not-use-in-prod"


def _token(**overrides) -> str:
    now = int(time.time())
    claims = {
        "sub": "user-1", "email": "a@b.co", "iss": ISS, "aud": AUD,
        "iat": now, "exp": now + 3600, "role": "authenticated",
    }
    claims.update(overrides)
    return jwt.encode(claims, SECRET, algorithm="HS256")


def _verifier() -> JwtVerifier:
    return JwtVerifier(hs256_secret=SECRET, issuer=ISS, audience=AUD)


# ---- roles -----------------------------------------------------------------

def test_role_ordering():
    assert role_at_least(Role.OWNER, Role.ADMIN)
    assert role_at_least(Role.ADMIN, Role.VIEWER)
    assert role_at_least(Role.VIEWER, Role.VIEWER)
    assert not role_at_least(Role.VIEWER, Role.ADMIN)
    assert not role_at_least(Role.ANALYST, Role.OWNER)


# ---- principal / tenant authorization --------------------------------------

def _principal() -> Principal:
    return Principal(user_id="user-1", email="a@b.co",
                     memberships=(TenantMembership("tenant-A", Role.ADMIN),
                                  TenantMembership("tenant-B", Role.VIEWER)))


def test_principal_membership_and_cross_tenant_denial():
    p = _principal()
    assert p.is_member("tenant-A") and p.is_member("tenant-B")
    assert not p.is_member("tenant-C")
    assert p.may_access_tenant("tenant-A")
    assert not p.may_access_tenant("tenant-C")  # cross-tenant denied
    assert p.role_in("tenant-A") is Role.ADMIN
    assert p.role_in("tenant-C") is None


def test_principal_rbac():
    p = _principal()
    assert p.has_role("tenant-A", Role.VIEWER)   # admin >= viewer
    assert p.has_role("tenant-A", Role.ADMIN)
    assert not p.has_role("tenant-A", Role.OWNER)
    assert p.has_role("tenant-B", Role.VIEWER)
    assert not p.has_role("tenant-B", Role.ADMIN)  # viewer < admin
    assert not p.has_role("tenant-C", Role.VIEWER)  # not a member at all


# ---- JWT verification ------------------------------------------------------

def test_verify_valid_token():
    claims = _verifier().verify(_token())
    assert claims["sub"] == "user-1"
    assert claims["email"] == "a@b.co"


def test_rejects_expired_token():
    with pytest.raises(JwtError):
        _verifier().verify(_token(exp=int(time.time()) - 10))


def test_rejects_bad_signature():
    forged = jwt.encode({"sub": "x", "iss": ISS, "aud": AUD, "exp": int(time.time()) + 60},
                        "WRONG-secret", algorithm="HS256")
    with pytest.raises(JwtError):
        _verifier().verify(forged)


def test_rejects_wrong_issuer():
    with pytest.raises(JwtError):
        _verifier().verify(_token(iss="https://evil.example/auth/v1"))


def test_rejects_wrong_audience():
    with pytest.raises(JwtError):
        _verifier().verify(_token(aud="some-other-aud"))


def test_rejects_missing_or_empty_token():
    with pytest.raises(JwtError):
        _verifier().verify("")
    with pytest.raises(JwtError):
        _verifier().verify("not-a-jwt")


def test_rejects_alg_none_downgrade():
    # 'alg: none' unsigned token must never be accepted.
    unsigned = jwt.encode({"sub": "x", "iss": ISS, "aud": AUD, "exp": int(time.time()) + 60},
                          key="", algorithm="none")
    with pytest.raises(JwtError):
        _verifier().verify(unsigned)
