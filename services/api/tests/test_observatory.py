"""feature/quantum-observatory — read-only ATLAS Quantum-Observatory proxy.

The browser drives quantum experiments and reads results ONLY through the authenticated
GLACIAL backend; it never holds the ATLAS base URL or bearer token. Experiments are $0
simulation-only: budgeted/forbidden-field requests are rejected as typed 400s, upstream
failures return the honest 'unavailable' envelope (never fabricated), and every route
requires auth. ATLAS is served from recorded fixtures (FixtureAtlasTransport) — no live
ATLAS process and no token are touched. Mirrors tests/test_app.py's build/auth style.
"""

from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from glacial_api.adapters.atlas import AtlasObservatoryAdapter, FixtureAtlasTransport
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


# Recorded ATLAS responses, keyed "METHOD <api-relative path>" (the adapter's paths).
_FIXTURES: dict = {
    # Real ATLAS shapes: /algorithms -> {entries}, /backends -> {catalog,...}, /representations -> bare list.
    "GET /algorithms": {"entries": [
        {"id": "qaoa", "description": "QAOA", "family": "combinatorial_optimization",
         "maturity": "verified", "viz_profile": "qaoa", "backend_compat": ["rust.statevector"]},
        {"id": "ghz", "description": "GHZ", "family": "entanglement",
         "maturity": "verified", "viz_profile": "ghz", "backend_compat": ["rust.statevector"]},
    ]},
    "GET /backends": {
        "catalog": [
            {"id": "rust.statevector", "name": "ATLAS native", "execution_kind": "simulation",
             "cost_class": "local_free", "enabled": True, "status": "ok"},
            {"id": "ibm.hardware", "name": "IBM", "execution_kind": "hardware",
             "cost_class": "billable", "enabled": False, "status": "physical disabled"},
        ],
        "authorized": ["rust.statevector"],
        "native_always_available": "rust.statevector",
        "policy": {"max_budget_usd": 0.0, "physical_disabled": True},
    },
    "GET /representations": [
        {"id": "exact_statevector", "precision": "complex64", "maturity": "operational", "note": "ref"},
        {"id": "metal_gpu", "precision": "complex32", "maturity": "operational", "note": "gpu"},
    ],
    "GET /hardware": {"profile": {"arch": "aarch64"}, "metal": {"device": "Apple M5 Max"}, "note": "metal"},
    "GET /telemetry": {"uptime_s": 42, "runs_active": 0, "queue_depth": 0},
    "POST /experiments": {"run_id": "run-123", "status": "submitted"},
    "POST /experiments/validate": {"valid": True, "n_qubits": 3, "gate_count": 12},
    "GET /runs/run-123": {
        "run_id": "run-123", "kind": "experiment", "status": "completed",
        "request": {"algorithm": "grover", "qubits": 3},
        "created_ms": 1, "updated_ms": 2, "started_ms": 1, "completed_ms": 2,
        "error": None, "result": {"counts": {"000": 10}},
    },
    "GET /runs": {"runs": [{"run_id": "run-123", "status": "completed"}]},
    "GET /runs?limit=5": {"runs": [{"run_id": "run-123", "status": "completed"}]},
    "POST /runs/run-123/cancel": {"run_id": "run-123", "cancellation_requested": True},
    "POST /ws-ticket": {"ticket": "tkt-abc", "ttl_s": 30},
}


def _make_client(fixtures: dict | None = None, *, with_adapter: bool = True) -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships={"user-A": [TenantMembership("tenant-A", Role.ADMIN)]},
        tenant_accounts={"tenant-A": ["sandbox-A1"]},
    )
    # When no adapter is injected, fixture_mode keeps create_app from binding a live HTTP
    # transport, so the route exercises the 'backend not configured' envelope offline.
    settings = Settings(supabase_issuer=ISS, supabase_audience=AUD,
                        supabase_hs256_secret=SECRET, read_only=True,
                        fixture_mode=not with_adapter)
    verifier = JwtVerifier(issuer=ISS, audience=AUD, hs256_secret=SECRET)
    atlas = None
    if with_adapter:
        atlas = AtlasObservatoryAdapter(
            FixtureAtlasTransport(_FIXTURES if fixtures is None else fixtures)
        )
    return TestClient(create_app(settings, repo=repo, verifier=verifier, atlas=atlas))


@pytest.fixture
def client() -> TestClient:
    return _make_client()


# ---- auth required (401 when unauthenticated, non-dev mode) ----------------

def test_capabilities_requires_auth(client):
    assert client.get("/api/observatory/capabilities").status_code == 401


def test_submit_requires_auth(client):
    r = client.post("/api/observatory/experiments", json={"algorithm": "grover", "qubits": 3})
    assert r.status_code == 401


def test_telemetry_requires_auth(client):
    assert client.get("/api/observatory/telemetry").status_code == 401


# ---- capabilities merge + declared zero-cost policy ------------------------

def test_capabilities_merges_and_declares_policy(client):
    r = client.get("/api/observatory/capabilities", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert set(body) >= {"algorithms", "backends", "representations", "hardware",
                         "native_always_available", "policy"}
    # Normalized to flat arrays (ATLAS's {entries}/{catalog} wrappers unwrapped).
    assert [a["id"] for a in body["algorithms"]] == ["qaoa", "ghz"]
    assert [b["id"] for b in body["backends"]] == ["rust.statevector", "ibm.hardware"]
    assert [r["id"] for r in body["representations"]] == ["exact_statevector", "metal_gpu"]
    # Physical backend is present but DISABLED (frontend must filter to enabled/local_free).
    ibm = next(b for b in body["backends"] if b["id"] == "ibm.hardware")
    assert ibm["enabled"] is False
    assert body["native_always_available"] == "rust.statevector"
    assert body["policy"]["read_only"] is True
    assert body["policy"]["simulation_only"] is True
    assert body["policy"]["external_spend_usd"] == 0.0


# ---- submit → run_id, get_run, list_runs, cancel, ws-ticket, telemetry -----

def test_submit_experiment_returns_run_id(client):
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"),
                    json={"algorithm": "grover", "qubits": 3, "shots": 100, "seed": 7})
    assert r.status_code == 200
    body = r.json()
    assert body["run_id"] == "run-123"
    assert body["status"] == "submitted"


def test_get_run(client):
    r = client.get("/api/observatory/runs/run-123", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["run_id"] == "run-123"
    assert body["result"]["counts"]["000"] == 10


def test_list_runs_with_limit(client):
    r = client.get("/api/observatory/runs?limit=5", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()[0]["run_id"] == "run-123"  # flat RunRecord[] (ATLAS {runs} unwrapped)


def test_cancel_run(client):
    r = client.post("/api/observatory/runs/run-123/cancel", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["cancellation_requested"] is True


def test_ws_ticket(client):
    r = client.post("/api/observatory/ws-ticket", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["ticket"] == "tkt-abc"
    assert body["ttl_s"] == 30


def test_telemetry(client):
    r = client.get("/api/observatory/telemetry", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["uptime_s"] == 42


# ---- zero-cost + read-only enforcement: forbidden/budgeted fields rejected -

@pytest.mark.parametrize("bad", [
    {"algorithm": "grover", "qubits": 3, "budgets": {"external_spend_usd": 1.0}},
    {"algorithm": "grover", "qubits": 3, "allow_physical": True},
    {"algorithm": "grover", "qubits": 3, "max_budget_usd": 5.0},
    {"algorithm": "grover", "qubits": 3, "external_spend_usd": 0.01},
    {"algorithm": "grover", "qubits": 3, "broker": "alpaca"},
    {"algorithm": "grover", "qubits": 3, "account": "account01"},
])
def test_forbidden_fields_rejected(client, bad):
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"), json=bad)
    assert r.status_code == 400
    assert r.json()["code"] == "invalid_request"


def test_nested_budget_in_params_rejected(client):
    # A budget smuggled into the whitelisted 'params' field must also be rejected —
    # a nonzero spend can NEVER be forwarded to ATLAS.
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"),
                    json={"algorithm": "grover", "qubits": 3, "params": {"external_spend_usd": 2.0}})
    assert r.status_code == 400
    assert r.json()["code"] == "invalid_request"


def test_malformed_experiment_missing_required_rejected(client):
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"), json={"qubits": 3})
    assert r.status_code == 400
    assert r.json()["code"] == "invalid_request"


def test_unknown_fields_dropped_not_forwarded(client):
    # Unknown benign fields are silently dropped (not forwarded) — request still succeeds.
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"),
                    json={"algorithm": "grover", "qubits": 3, "note": "hello", "backend": "statevector"})
    assert r.status_code == 200
    assert r.json()["run_id"] == "run-123"


# ---- upstream unavailable / no adapter → honest envelope (never 500) -------

def test_upstream_unavailable_is_honest_envelope():
    # Empty fixtures → every ATLAS call misses → UpstreamUnavailable → honest envelope.
    c = _make_client(fixtures={})
    r = c.get("/api/observatory/telemetry", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["state"] == "unavailable"
    assert body["data"] is None
    assert body["source"] == "glacial-backend"
    assert body["as_of_ns"] is None


def test_no_adapter_configured_is_honest_unavailable():
    c = _make_client(with_adapter=False)
    r = c.get("/api/observatory/capabilities", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["state"] == "unavailable"
