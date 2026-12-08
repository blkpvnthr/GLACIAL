"""M0 conditional-MFA + centralized-authorization tests.

Two levels:
  • Unit — the AuthorizationService gate chain, with each independent concept varied in
    isolation (identity, entitlement, trading authorization, AAL, recent-reauth).
  • API — the enforced backend boundary, driven by locally-minted HS256 tokens that carry
    real `aal`/`amr` claims (no network/Supabase required). These prove the directive §6/§15
    bypass-resistance properties: AAL1 cannot perform live ops; AAL2 alone cannot trade;
    subscription tier does not determine MFA; live activation stays disabled in M0 (§7).

Real GoTrue JWTs + real TOTP AAL2 + real RLS are additionally exercised end-to-end by
infrastructure/verify/real_auth_mfa.py against a live Supabase.
"""

from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from glacial_api.adapters.cengine import CEngineReadOnlyAdapter, FixtureGatewayTransport
from glacial_api.app import create_app
from glacial_api.authorization import AuthorizationService, AuthzReason
from glacial_api.config import Settings
from glacial_api.repo import (
    Entitlement,
    InMemoryMembershipRepository,
    OnboardingState,
    TradingAuthorization,
)
from glacial_api.security.assurance import AAL, Assurance, assurance_from_claims
from glacial_api.security.jwt_verify import JwtVerifier
from glacial_api.security.principal import Principal, TenantMembership
from glacial_api.security.roles import Role

ISS = "https://glacial-proj.supabase.co/auth/v1"
AUD = "authenticated"
SECRET = "test-signing-secret-which-is-at-least-32-bytes-long"

FREE = Entitlement(plan="free", status="active", live_trading_capable=False)
PRO_LIVE = Entitlement(plan="pro", status="active", live_trading_capable=True)
ACTIVE_AUTHZ = TradingAuthorization(live_trading_enabled=True, status="active")
DISABLED_AUTHZ = TradingAuthorization(live_trading_enabled=False, status="disabled")

NOW = 1_700_000_000


def _assurance(aal: str, *, auth_ts: int = NOW) -> Assurance:
    return Assurance(aal=AAL(aal), authenticated_at=auth_ts, session_id="s")


def _principal(aal: str = "aal1", *, role: Role = Role.OWNER, tenant: str = "tA",
               auth_ts: int = NOW) -> Principal:
    return Principal(user_id="u", email="u@g.co",
                     memberships=(TenantMembership(tenant, role),),
                     assurance=_assurance(aal, auth_ts=auth_ts))


def _svc(*, entitlement=None, trading=None, requires_mfa_user=None) -> AuthorizationService:
    repo = InMemoryMembershipRepository(
        memberships={"u": [TenantMembership("tA", Role.OWNER)]},
        tenant_accounts={"tA": ["acct"]},
        entitlements={"tA": entitlement} if entitlement else {},
        trading_authorizations={("tA", "acct"): trading} if trading else {},
    )
    return AuthorizationService(repo, reauth_max_age_seconds=300)


# ════════════════════════════════ unit: requires_mfa ════════════════════════════════

def test_requires_mfa_false_without_active_live_authorization():
    # Free / paper / read-only users have no active live-trading authorization → MFA optional.
    assert _svc(entitlement=FREE).requires_mfa(_principal()) is False
    assert _svc(entitlement=PRO_LIVE, trading=DISABLED_AUTHZ).requires_mfa(_principal()) is False


def test_requires_mfa_true_with_active_live_authorization():
    # The ACTIVE live-trading authorization — not the subscription tier — makes MFA mandatory.
    assert _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ).requires_mfa(_principal()) is True


def test_session_assurance_blocks_aal1_for_live_user_allows_aal2():
    svc = _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ)
    assert svc.session_assurance(_principal("aal1")).reason is AuthzReason.MFA_REQUIRED
    assert svc.session_assurance(_principal("aal2")).allowed is True


def test_session_assurance_allows_aal1_for_non_live_user():
    # A user with no live authorization is never forced to MFA (directive §6).
    assert _svc(entitlement=FREE).session_assurance(_principal("aal1")).allowed is True


# ══════════════════════ unit: live-operation independent gate chain ═════════════════

def test_live_op_cross_tenant_denied():
    d = _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ).authorize_live_operation(
        _principal("aal2"), "tOTHER", "acct", now=NOW)
    assert d.reason is AuthzReason.CROSS_TENANT_DENIED


def test_live_op_entitlement_insufficient_for_free():
    d = _svc(entitlement=FREE).authorize_live_operation(_principal("aal2"), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.ENTITLEMENT_INSUFFICIENT


def test_live_op_aal2_without_authorization_cannot_trade():
    # directive §15: "AAL2 sessions without trading authorization cannot trade."
    d = _svc(entitlement=PRO_LIVE).authorize_live_operation(_principal("aal2"), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.TRADING_NOT_AUTHORIZED


def test_live_op_aal1_cannot_perform_protected_operation():
    # directive §15: "AAL1 sessions cannot perform protected live operations." Even with an
    # active authorization, AAL1 is denied — an active authorization never bypasses MFA.
    d = _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ).authorize_live_operation(
        _principal("aal1"), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.MFA_REQUIRED


def test_live_op_reauth_required_when_stale():
    d = _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ).authorize_live_operation(
        _principal("aal2", auth_ts=NOW - 10_000), "tA", "acct", now=NOW, require_recent_reauth=True)
    assert d.reason is AuthzReason.REAUTH_REQUIRED


def test_live_op_allowed_when_all_gates_pass():
    d = _svc(entitlement=PRO_LIVE, trading=ACTIVE_AUTHZ).authorize_live_operation(
        _principal("aal2"), "tA", "acct", now=NOW, require_recent_reauth=True)
    assert d.allowed and d.reason is AuthzReason.ALLOWED


# ══════════════════════ unit: enabling live trading (the §7 arming gate) ════════════

def test_enable_live_requires_admin_role():
    d = _svc(entitlement=PRO_LIVE).authorize_enable_live_trading(
        _principal("aal2", role=Role.VIEWER), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.ROLE_INSUFFICIENT


def test_enable_live_requires_capable_entitlement():
    d = _svc(entitlement=FREE).authorize_enable_live_trading(_principal("aal2"), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.ENTITLEMENT_INSUFFICIENT


def test_enable_live_requires_aal2():
    d = _svc(entitlement=PRO_LIVE).authorize_enable_live_trading(_principal("aal1"), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.MFA_REQUIRED


def test_enable_live_requires_recent_reauth():
    d = _svc(entitlement=PRO_LIVE).authorize_enable_live_trading(
        _principal("aal2", auth_ts=NOW - 10_000), "tA", "acct", now=NOW)
    assert d.reason is AuthzReason.REAUTH_REQUIRED


def test_enable_live_allowed_when_all_gates_pass():
    d = _svc(entitlement=PRO_LIVE).authorize_enable_live_trading(_principal("aal2"), "tA", "acct", now=NOW)
    assert d.allowed


# ════════════════════════════ assurance claim extraction ═══════════════════════════

def test_assurance_from_claims_defaults_fail_closed():
    assert assurance_from_claims({}).aal is AAL.AAL1                      # missing → AAL1
    assert assurance_from_claims({"aal": "aal2"}).aal is AAL.AAL2
    assert assurance_from_claims({"aal": "AAL2"}).aal is AAL.AAL1          # only exact "aal2"
    a = assurance_from_claims({"amr": [{"method": "totp", "timestamp": 123}]})
    assert a.authenticated_at == 123


# ════════════════════════════════════ API level ════════════════════════════════════

def _mint(sub: str, *, aal: str = "aal1", auth_ts: int | None = None, exp_delta: int = 3600,
          tenant: str = "tA") -> str:
    now = int(time.time())
    ts = now if auth_ts is None else auth_ts
    amr = [{"method": "password", "timestamp": ts}]
    if aal == "aal2":
        amr.append({"method": "totp", "timestamp": ts})
    return jwt.encode(
        {"sub": sub, "email": f"{sub}@glacial.test", "iss": ISS, "aud": AUD,
         "iat": now, "exp": now + exp_delta, "role": "authenticated",
         "aal": aal, "amr": amr, "session_id": f"sess-{sub}"},
        SECRET, algorithm="HS256")


def _client(*, entitlements=None, trading=None, memberships=None, accounts=None) -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships=memberships or {"u": [TenantMembership("tA", Role.OWNER)]},
        tenant_accounts=accounts or {"tA": ["acct"]},
        entitlements=entitlements or {},
        trading_authorizations=trading or {},
        onboarding={("u", "tA"): OnboardingState("not_started", 0, 0)},
    )
    app = create_app(
        Settings(supabase_issuer=ISS, supabase_hs256_secret=SECRET),
        repo=repo,
        verifier=JwtVerifier(hs256_secret=SECRET, issuer=ISS, audience=AUD),
        adapter=CEngineReadOnlyAdapter(FixtureGatewayTransport({}), repo),
    )
    return TestClient(app)


def _hdr(tok: str) -> dict:
    return {"Authorization": f"Bearer {tok}"}


def test_api_me_reports_assurance_and_mfa_requirement():
    # Free user: mfa_required=false → can authenticate & use the platform without MFA (§15).
    c = _client(entitlements={"tA": FREE})
    r = c.get("/api/me", headers=_hdr(_mint("u", aal="aal1")))
    assert r.status_code == 200
    body = r.json()
    assert body["assurance"]["aal"] == "aal1"
    assert body["assurance"]["mfa_required"] is False
    assert body["tenants"][0]["entitlement"]["plan"] == "free"
    assert body["tenants"][0]["onboarding"]["status"] == "not_started"


def test_api_live_user_me_flags_mfa_required():
    c = _client(entitlements={"tA": PRO_LIVE}, trading={("tA", "acct"): ACTIVE_AUTHZ})
    r = c.get("/api/me", headers=_hdr(_mint("u", aal="aal1")))
    assert r.json()["assurance"]["mfa_required"] is True


def test_api_live_order_aal1_rejected_mfa_required():
    # AAL1 session (e.g. just after a password reset) for a live-trading-enabled user is
    # denied at the BACKEND boundary — recovery/new-session cannot bypass MFA (§13/§15).
    c = _client(entitlements={"tA": PRO_LIVE}, trading={("tA", "acct"): ACTIVE_AUTHZ})
    r = c.post("/api/trading/acct/live/orders", headers=_hdr(_mint("u", aal="aal1")))
    assert r.status_code == 403 and r.json()["code"] == "mfa_required"


def test_api_live_order_aal2_without_authorization_rejected():
    c = _client(entitlements={"tA": PRO_LIVE})  # capable plan, but NO active authorization
    r = c.post("/api/trading/acct/live/orders", headers=_hdr(_mint("u", aal="aal2")))
    assert r.status_code == 403 and r.json()["code"] == "trading_not_authorized"


def test_api_live_order_authorized_aal2_reaches_m0_safety_stop():
    # All authz gates pass → the request is NOT denied for mfa/authorization; M0's read-only
    # safety then stops it (write_disabled). Proves the gate opened, not that we traded.
    c = _client(entitlements={"tA": PRO_LIVE}, trading={("tA", "acct"): ACTIVE_AUTHZ})
    r = c.post("/api/trading/acct/live/orders", headers=_hdr(_mint("u", aal="aal2")))
    assert r.status_code == 403 and r.json()["code"] == "write_disabled"


def test_api_live_authorize_aal1_rejected():
    c = _client(entitlements={"tA": PRO_LIVE})
    r = c.post("/api/trading/acct/live/authorize", headers=_hdr(_mint("u", aal="aal1")))
    assert r.status_code == 403 and r.json()["code"] == "mfa_required"


def test_api_live_authorize_aal2_prerequisites_satisfied_but_not_activated():
    # directive §7: activation stays disabled in M0 even when every prerequisite passes.
    c = _client(entitlements={"tA": PRO_LIVE})
    r = c.post("/api/trading/acct/live/authorize", headers=_hdr(_mint("u", aal="aal2")))
    assert r.status_code == 200
    assert r.json()["activated"] is False


def test_api_expired_token_cannot_authorize_live_operation():
    # directive §15: "Expired or revoked authentication cannot authorize protected operations."
    c = _client(entitlements={"tA": PRO_LIVE}, trading={("tA", "acct"): ACTIVE_AUTHZ})
    r = c.post("/api/trading/acct/live/orders", headers=_hdr(_mint("u", aal="aal2", exp_delta=-10)))
    assert r.status_code == 401


def test_api_live_user_aal1_blocked_from_protected_read():
    # Defense in depth (directive §6): a user with an active live authorization must present AAL2
    # for ANY protected tenant route, not only live writes. AAL1 read → 403 mfa_required; AAL2 read
    # passes the assurance gate (fixture adapter → not an mfa denial).
    c = _client(entitlements={"tA": PRO_LIVE}, trading={("tA", "acct"): ACTIVE_AUTHZ})
    r1 = c.get("/api/trading/acct/positions", headers=_hdr(_mint("u", aal="aal1")))
    assert r1.status_code == 403 and r1.json()["code"] == "mfa_required"
    r2 = c.get("/api/trading/acct/positions", headers=_hdr(_mint("u", aal="aal2")))
    assert not (r2.status_code == 403 and r2.json().get("code") == "mfa_required")


def test_api_non_live_user_aal1_allowed_protected_read():
    # A user with NO live authorization is never forced to MFA for reads.
    c = _client(entitlements={"tA": FREE})
    r = c.get("/api/trading/acct/positions", headers=_hdr(_mint("u", aal="aal1")))
    assert not (r.status_code == 403 and r.json().get("code") == "mfa_required")


def test_api_cross_tenant_live_operation_denied():
    # user u is a member of tA only; targeting tB via X-Tenant-Id is denied.
    c = _client(
        memberships={"u": [TenantMembership("tA", Role.OWNER)], "v": [TenantMembership("tB", Role.OWNER)]},
        accounts={"tA": ["acct"], "tB": ["acctB"]},
        entitlements={"tB": PRO_LIVE}, trading={("tB", "acctB"): ACTIVE_AUTHZ})
    r = c.post("/api/trading/acctB/live/orders",
               headers={**_hdr(_mint("u", aal="aal2")), "X-Tenant-Id": "tB"})
    assert r.status_code == 403 and r.json()["code"] == "cross_tenant_denied"
