"""M1.6/M1.7 — backend-to-browser data flow + two-tenant isolation.

Two tenants, two users. Verifies: auth required; a user only sees its own tenant and
accounts; cross-tenant access (tenant substitution + account IDOR) is denied; the owner's
production accounts (account01/account02) are never reachable by any customer tenant;
all writes are disabled. Tokens are minted locally (HS256); the gateway is served from
fixtures (no live gateway, no owner account touched).
"""

from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from glacial_api.adapters.cengine import CEngineReadOnlyAdapter, FixtureGatewayTransport
from glacial_api.app import create_app
from glacial_api.config import Settings
from glacial_api.repo import InMemoryMembershipRepository
from glacial_api.security.jwt_verify import JwtVerifier
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role

ISS = "https://glacial-proj.supabase.co/auth/v1"
AUD = "authenticated"
SECRET = "test-signing-secret-32-bytes-minimum-length!"


def _token(sub: str, **o) -> str:
    now = int(time.time())
    c = {"sub": sub, "email": f"{sub}@t.co", "iss": ISS, "aud": AUD, "iat": now, "exp": now + 3600}
    c.update(o)
    return jwt.encode(c, SECRET, algorithm="HS256")


def _auth(sub: str, **o) -> dict:
    return {"Authorization": f"Bearer {_token(sub, **o)}"}


@pytest.fixture
def client() -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships={
            "user-A": [TenantMembership("tenant-A", Role.ADMIN)],
            "user-B": [TenantMembership("tenant-B", Role.VIEWER)],
        },
        # Customer tenants map ONLY to sandbox accounts — never the owner's account01/02.
        tenant_accounts={"tenant-A": ["sandbox-A1"], "tenant-B": ["sandbox-B1"]},
    )
    fixtures = {
        "/api/trading/sandbox-A1/portfolio": {"account": "sandbox-A1", "state": "ok", "data": {"equity": 1000.0}},
        "/api/trading/sandbox-B1/portfolio": {"account": "sandbox-B1", "state": "ok", "data": {"equity": 2000.0}},
        "/api/trading/sandbox-A1/runtime/status": {"account": "sandbox-A1", "data": {"running": True}},
        "/api/trading/sandbox-B1/runtime/status": {"account": "sandbox-B1", "data": {"running": False}},
    }
    adapter = CEngineReadOnlyAdapter(FixtureGatewayTransport(fixtures), repo)
    settings = Settings(supabase_issuer=ISS, supabase_audience=AUD, supabase_hs256_secret=SECRET, read_only=True)
    verifier = JwtVerifier(issuer=ISS, audience=AUD, hs256_secret=SECRET)
    return TestClient(create_app(settings, repo=repo, verifier=verifier, adapter=adapter))


# ---- health / auth ---------------------------------------------------------

def test_health_and_ready_no_auth(client):
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/ready").json()["read_only"] is True


def test_me_requires_auth(client):
    assert client.get("/api/me").status_code == 401


def test_me_returns_own_tenants(client):
    r = client.get("/api/me", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["user_id"] == "user-A"
    assert [t["tenant_id"] for t in body["tenants"]] == ["tenant-A"]


def test_expired_token_rejected(client):
    assert client.get("/api/me", headers=_auth("user-A", exp=int(time.time()) - 3600)).status_code == 401


# ---- backend-to-browser data flow (AC13) -----------------------------------

def test_tenant_reads_own_accounts_and_portfolio(client):
    acc = client.get("/api/tenants/tenant-A/accounts", headers=_auth("user-A"))
    assert acc.status_code == 200
    assert acc.json()["accounts"][0]["account"] == "sandbox-A1"
    pf = client.get("/api/tenants/tenant-A/accounts/sandbox-A1/portfolio", headers=_auth("user-A"))
    assert pf.status_code == 200
    assert pf.json()["data"]["equity"] == 1000.0


# ---- tenant isolation (AC11) -----------------------------------------------

def test_cross_tenant_substitution_denied(client):
    # user-A asks for tenant-B's data → 403 (not a member).
    r = client.get("/api/tenants/tenant-B/accounts", headers=_auth("user-A"))
    assert r.status_code == 403
    assert r.json()["code"] == "cross_tenant_denied"


def test_cross_tenant_account_idor_denied(client):
    # user-A is a member of tenant-A but asks for tenant-B's account under its own tenant path.
    r = client.get("/api/tenants/tenant-A/accounts/sandbox-B1/portfolio", headers=_auth("user-A"))
    assert r.status_code == 403
    assert r.json()["code"] == "cross_tenant_denied"


def test_owner_production_accounts_never_reachable(client):
    # The owner's real accounts must never be readable by any customer tenant.
    for acct in ("account01", "account02"):
        r = client.get(f"/api/tenants/tenant-A/accounts/{acct}/portfolio", headers=_auth("user-A"))
        assert r.status_code == 403, f"{acct} must be denied"


def test_unauthenticated_cannot_reach_account_data(client):
    assert client.get("/api/tenants/tenant-A/accounts/sandbox-A1/portfolio").status_code == 401


def test_user_b_reads_own_tenant_only(client):
    assert client.get("/api/tenants/tenant-B/accounts", headers=_auth("user-B")).status_code == 200
    assert client.get("/api/tenants/tenant-A/accounts", headers=_auth("user-B")).status_code == 403


# ---- writes disabled (AC15) ------------------------------------------------

def test_order_submission_disabled(client):
    r = client.post("/api/tenants/tenant-A/accounts/sandbox-A1/orders", headers=_auth("user-A"), json={})
    assert r.status_code == 403
    assert r.json()["code"] == "write_disabled"


def test_order_cancel_disabled(client):
    r = client.post("/api/tenants/tenant-A/accounts/sandbox-A1/orders/o1/cancel", headers=_auth("user-A"))
    assert r.status_code == 403
    assert r.json()["code"] == "write_disabled"


# ---- M2.2 converged /api/trading surface (browser → authenticated backend) ----

def test_trading_accounts_sole_tenant(client):
    r = client.get("/api/trading/accounts", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["accounts"][0]["account"] == "sandbox-A1"


def test_trading_accounts_requires_auth(client):
    assert client.get("/api/trading/accounts").status_code == 401


def test_trading_portfolio_backend_mediated(client):
    r = client.get("/api/trading/sandbox-A1/portfolio", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["data"]["equity"] == 1000.0  # served via backend adapter, not the gateway


def test_trading_cross_tenant_account_denied(client):
    r = client.get("/api/trading/sandbox-B1/portfolio", headers=_auth("user-A"))
    assert r.status_code == 403 and r.json()["code"] == "cross_tenant_denied"


def test_trading_owner_account_denied(client):
    assert client.get("/api/trading/account01/portfolio", headers=_auth("user-A")).status_code == 403


def test_trading_cross_tenant_via_header_denied(client):
    # user-B explicitly targets tenant-A via the tenant header → denied (membership checked).
    r = client.get("/api/trading/accounts", headers={**_auth("user-B"), "X-Tenant-Id": "tenant-A"})
    assert r.status_code == 403 and r.json()["code"] == "cross_tenant_denied"


def test_trading_unmapped_read_is_honest_unavailable(client):
    r = client.get("/api/trading/sandbox-A1/feeds", headers=_auth("user-A"))
    assert r.status_code == 200 and r.json()["state"] == "unavailable"  # not fabricated


def test_trading_writes_disabled(client):
    r = client.post("/api/trading/sandbox-A1/orders", headers=_auth("user-A"), json={})
    assert r.status_code == 403 and r.json()["code"] == "write_disabled"


# ---- M2.8 account-scoped telemetry authorization ----

def test_telemetry_authorized_stream_labeled_and_scoped(client):
    r = client.get("/api/trading/sandbox-A1/events", headers=_auth("user-A"))
    assert r.status_code == 200
    assert "text/event-stream" in r.headers.get("content-type", "")
    assert '"test_data": true' in r.text          # fixture events explicitly labeled
    assert '"account": "sandbox-A1"' in r.text     # unambiguous account ownership context


def test_telemetry_cross_tenant_subscription_denied(client):
    assert client.get("/api/trading/sandbox-B1/events", headers=_auth("user-A")).status_code == 403


def test_telemetry_unauthenticated_denied(client):
    assert client.get("/api/trading/sandbox-A1/events").status_code == 401
