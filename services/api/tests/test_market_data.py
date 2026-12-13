"""M7.2 — GLACIAL backend market-data proxy routes.

Verifies the read-only market-data surface the browser calls on the GLACIAL backend:
(a) authentication is required (401 anonymous; 403 cross-tenant on account-scoped reads);
(b) the opsgateway Envelope — including the M7 provenance fields feed/latency/
    discovery_source/notes — passes through UNCHANGED (never fabricated);
(c) an upstream failure yields an honest Envelope with state == "unavailable";
(d) the new explicit routes are reachable and NOT served by the '{sub:path}' catch-all.

The upstream opsgateway is served by a stub transport keyed by path (query string ignored),
so no live gateway / Alpaca / owner account is touched. A single configured symbol path is
left unstubbed to exercise the upstream-failure → 'unavailable' branch.
"""

from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from glacial_api.adapters.cengine import CEngineReadOnlyAdapter
from glacial_api.app import create_app
from glacial_api.config import Settings
from glacial_api.errors import UpstreamUnavailable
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


# A snapshots envelope carrying genuine provenance — must pass through verbatim.
SNAPSHOTS_ENV = {
    "account": "market",
    "state": "ok",
    "as_of_ns": 1_700_000_000_000_000_000,
    "source": "broker:data",
    "feed": "sip",
    "latency": "realtime",
    "discovery_source": "market_wide",
    "notes": ["entitled market-wide feed"],
    "data": {"SPY": {"symbol": "SPY", "price": 500.0, "feed": "sip", "stale": False}},
}

MOVERS_ENV = {
    "account": "market", "state": "ok", "source": "cengine_scanner",
    "discovery_source": "cengine_scanner",
    "notes": ["scanner fallback: market-wide movers not entitled"],
    "data": {"category": "gainers", "items": [{"symbol": "AAA", "change_pct": 9.1}]},
}

CLOCK_ENV = {"account": "market", "state": "ok", "source": "broker",
             "data": {"is_open": True, "session": "regular"}}

FEEDS_ENV = {"account": "sandbox-A1", "state": "ok", "source": "journal+warmup",
             "data": {"active_feed": "sip"}}


class StubTransport:
    """Serves recorded gateway envelopes keyed by PATH (query string ignored).

    Any path not present raises UpstreamUnavailable — exercising the honest
    'unavailable' branch without fabricating data.
    """

    def __init__(self, by_path: dict) -> None:
        self._by_path = by_path
        self.calls: list[str] = []

    def get_json(self, path: str):
        self.calls.append(path)
        key = path.split("?", 1)[0]
        if key not in self._by_path:
            raise UpstreamUnavailable(f"no stub for {key}")
        return self._by_path[key]


def _make(transport: StubTransport) -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships={
            "user-A": [TenantMembership("tenant-A", Role.ADMIN)],
            "user-B": [TenantMembership("tenant-B", Role.VIEWER)],
        },
        tenant_accounts={"tenant-A": ["sandbox-A1"], "tenant-B": ["sandbox-B1"]},
    )
    adapter = CEngineReadOnlyAdapter(transport, repo)
    settings = Settings(supabase_issuer=ISS, supabase_audience=AUD,
                        supabase_hs256_secret=SECRET, read_only=True)
    verifier = JwtVerifier(issuer=ISS, audience=AUD, hs256_secret=SECRET)
    return TestClient(create_app(settings, repo=repo, verifier=verifier, adapter=adapter))


@pytest.fixture
def transport() -> StubTransport:
    return StubTransport({
        "/api/trading/clock": CLOCK_ENV,
        "/api/trading/snapshots": SNAPSHOTS_ENV,
        "/api/trading/movers": MOVERS_ENV,
        "/api/trading/sandbox-A1/feeds": FEEDS_ENV,
        # NB: /bars, /catalog, /scanner, /screen, /quote, /assets/search,
        # /universe/active, /watchlist, /portfolio/history are intentionally unstubbed.
    })


@pytest.fixture
def client(transport) -> TestClient:
    return _make(transport)


# ---- (a) authentication / authorization ------------------------------------

def test_market_wide_requires_auth(client):
    for path in ("/api/trading/clock", "/api/trading/snapshots?symbols=SPY",
                 "/api/trading/movers", "/api/trading/catalog",
                 "/api/trading/bars?symbols=SPY", "/api/trading/scanner",
                 "/api/trading/screen", "/api/trading/assets/search?q=SPY"):
        assert client.get(path).status_code == 401, path


def test_account_scoped_requires_auth(client):
    for path in ("/api/trading/sandbox-A1/feeds",
                 "/api/trading/sandbox-A1/portfolio/history",
                 "/api/trading/universe/active?account=sandbox-A1",
                 "/api/trading/watchlist?account=sandbox-A1"):
        assert client.get(path).status_code == 401, path


def test_cross_tenant_account_denied(client):
    # user-A (tenant-A) cannot read another tenant's account via market-data routes.
    for path in ("/api/trading/sandbox-B1/feeds",
                 "/api/trading/sandbox-B1/portfolio/history",
                 "/api/trading/universe/active?account=sandbox-B1",
                 "/api/trading/watchlist?account=sandbox-B1"):
        r = client.get(path, headers=_auth("user-A"))
        assert r.status_code == 403 and r.json()["code"] == "cross_tenant_denied", path


def test_owner_account_never_reachable(client):
    # The owner's production account is never in a customer tenant's set → 403.
    r = client.get("/api/trading/account01/feeds", headers=_auth("user-A"))
    assert r.status_code == 403


# ---- (b) provenance passes through unchanged -------------------------------

def test_snapshots_provenance_verbatim(client):
    r = client.get("/api/trading/snapshots?symbols=SPY&feed=sip", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["state"] == "ok"
    assert body["feed"] == "sip"
    assert body["latency"] == "realtime"
    assert body["discovery_source"] == "market_wide"
    assert body["notes"] == ["entitled market-wide feed"]
    assert body["as_of_ns"] == SNAPSHOTS_ENV["as_of_ns"]
    assert body["data"]["SPY"]["price"] == 500.0


def test_movers_scanner_fallback_provenance_preserved(client):
    r = client.get("/api/trading/movers?category=gainers", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    # Scanner fallback is NEVER relabeled market_wide; its note survives.
    assert body["discovery_source"] == "cengine_scanner"
    assert body["notes"] == ["scanner fallback: market-wide movers not entitled"]


def test_clock_reachable(client):
    r = client.get("/api/trading/clock", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["data"]["is_open"] is True


# ---- (c) upstream failure → honest 'unavailable' ---------------------------

def test_unstubbed_upstream_is_unavailable(client):
    # bars/catalog/scanner/screen are not stubbed → honest 'unavailable', never fabricated.
    for path in ("/api/trading/bars?symbols=SPY&timeframe=1D",
                 "/api/trading/catalog",
                 "/api/trading/scanner",
                 "/api/trading/screen?price_min=5"):
        r = client.get(path, headers=_auth("user-A"))
        assert r.status_code == 200, path
        body = r.json()
        assert body["state"] == "unavailable" and body["data"] is None, path


def test_account_scoped_upstream_unavailable_after_authz(client):
    # Authorized account, but no upstream stub → 'unavailable' (authz passed, data missing).
    r = client.get("/api/trading/sandbox-A1/portfolio/history", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["state"] == "unavailable"


# ---- (d) new routes are reachable (NOT the '{sub:path}' catch-all) ---------

def test_feeds_served_by_explicit_route_not_catchall(client, transport):
    r = client.get("/api/trading/sandbox-A1/feeds", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    # Proxied genuine feed data proves the explicit route (not the catch-all) handled it;
    # the catch-all would have returned an unavailable envelope with data == None.
    assert body["state"] == "ok"
    assert body["data"]["active_feed"] == "sip"
    assert "/api/trading/sandbox-A1/feeds" in transport.calls


def test_universe_active_forwards_account(client, transport):
    # Authorized + reachable route; upstream unstubbed → unavailable, but the adapter
    # DID forward the account-scoped path (proves the route, not the catch-all, ran).
    r = client.get("/api/trading/universe/active?account=sandbox-A1", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["state"] == "unavailable"
    assert any(c.startswith("/api/trading/universe/active") for c in transport.calls)
