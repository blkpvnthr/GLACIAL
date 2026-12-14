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
from starlette.websockets import WebSocketDisconnect

from glacial_api import observatory_ws
from glacial_api.adapters.atlas import AtlasObservatoryAdapter, FixtureAtlasTransport
from glacial_api.app import create_app
from glacial_api.config import Settings
from glacial_api.observatory_store import ObservatoryStore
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
        "error": None, "result": {"counts": {"000": 10}, "evidence_hash": "sha256:deadbeef"},
    },
    "GET /runs": {"runs": [{"run_id": "run-123", "status": "completed"}]},
    "GET /runs?limit=5": {"runs": [{"run_id": "run-123", "status": "completed"}]},
    "POST /runs/run-123/cancel": {"run_id": "run-123", "cancellation_requested": True},
    "POST /ws-ticket": {"ticket": "tkt-abc", "ttl_s": 30},
    # Optimization (CP6): discovered capabilities + submit → run_id (same shape as experiments).
    "GET /optimize/capabilities": {
        "contract": "atlas.optimize.v1",
        "algorithms": ["exact", "greedy", "simulated_annealing", "qaoa",
                       "nelder_mead_multistart", "exact_pareto_enumeration"],
        "kinds": ["feature_selection", "multi_objective", "constrained_allocation"],
        "objectives": ["feature_selection", "qubo", "continuous", "multi_objective"],
        "compute_endpoints": ["/compute/kernel", "/compute/variational"],
        "data_access": "none — caller supplies coefficients/fingerprints",
    },
    "POST /optimize": {"run_id": "opt-777", "status": "submitted"},
}


def _make_client(fixtures: dict | None = None, *, with_adapter: bool = True) -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships={"user-A": [TenantMembership("tenant-A", Role.ADMIN)],
                     "user-B": [TenantMembership("tenant-B", Role.ADMIN)]},
        tenant_accounts={"tenant-A": ["sandbox-A1"], "tenant-B": ["sandbox-B1"]},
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
    # A single-connection :memory: store is shared across the TestClient threadpool AND across
    # both users (the ownership-isolation tests rely on one shared store seeing two owners).
    store = ObservatoryStore(":memory:")
    return TestClient(create_app(settings, repo=repo, verifier=verifier, atlas=atlas,
                                 observatory_store=store))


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


# ═══════════ Mathematical optimization (CP6) ═══════════

def _qubo_req(**o) -> dict:
    """A minimal, valid QUBO optimization request (overridable)."""
    req = {
        "workload": "feature_selection",
        "objective": {"type": "qubo", "linear": [-1.0, -1.0, -1.0],
                      "quadratic": [[0, 1, 2.0], [1, 2, 2.0]], "sense": "minimize"},
        "permitted_algorithms": ["qaoa_gradient"],
        "seed": 7,
    }
    req.update(o)
    return req


def test_optimize_capabilities_requires_auth(client):
    assert client.get("/api/observatory/optimize/capabilities").status_code == 401


def test_optimize_requires_auth(client):
    assert client.post("/api/observatory/optimize", json=_qubo_req()).status_code == 401


def test_optimize_capabilities_discovered_from_atlas(client):
    r = client.get("/api/observatory/optimize/capabilities", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["contract"] == "atlas.optimize.v1"
    # Algorithms are DISCOVERED (passed through verbatim), not hardcoded by the proxy.
    assert "qaoa" in body["algorithms"]
    assert "exact" in body["algorithms"]
    assert "qubo" in body["objectives"]


def test_optimize_submit_returns_run_id(client):
    r = client.post("/api/observatory/optimize", headers=_auth("user-A"), json=_qubo_req())
    assert r.status_code == 200
    body = r.json()
    assert body["run_id"] == "opt-777"
    assert body["status"] == "submitted"


def test_optimize_allows_zero_spend_budgets(client):
    # A budgets object is LEGITIMATE for optimization (unlike experiments) as long as spend is 0.
    r = client.post("/api/observatory/optimize", headers=_auth("user-A"),
                    json=_qubo_req(budgets={"runtime_ms": 5000, "memory_bytes": 0,
                                            "external_spend_usd": 0.0}))
    assert r.status_code == 200
    assert r.json()["run_id"] == "opt-777"


@pytest.mark.parametrize("bad", [
    {"objective": {"type": "qubo", "linear": [1.0]}},                      # missing workload
    {"workload": "feature_selection"},                                     # missing objective
    _qubo_req(budgets={"external_spend_usd": 1.0}),                         # nonzero spend
    _qubo_req(external_spend_usd=0.01),                                     # loose spend key
    _qubo_req(allow_physical=True),                                        # physical
    _qubo_req(broker="alpaca"),                                            # brokerage
    _qubo_req(account="account01"),                                        # account
    _qubo_req(objective={"type": "qubo", "allow_physical": True}),         # forbidden nested in objective
])
def test_optimize_forbidden_or_invalid_rejected(client, bad):
    r = client.post("/api/observatory/optimize", headers=_auth("user-A"), json=bad)
    assert r.status_code == 400
    assert r.json()["code"] == "invalid_request"


# ═══════════ CP7: resource-admission caps + version + readiness ═══════════

def _tight_client() -> TestClient:
    """A client whose adapter enforces TIGHT admission caps (simulates a constrained OCI host)."""
    from glacial_api.adapters.atlas import AdmissionCaps
    repo = InMemoryMembershipRepository(
        memberships={"user-A": [TenantMembership("tenant-A", Role.ADMIN)]},
        tenant_accounts={"tenant-A": ["sandbox-A1"]},
    )
    settings = Settings(supabase_issuer=ISS, supabase_audience=AUD, supabase_hs256_secret=SECRET,
                        read_only=True, fixture_mode=False)
    verifier = JwtVerifier(issuer=ISS, audience=AUD, hs256_secret=SECRET)
    atlas = AtlasObservatoryAdapter(
        FixtureAtlasTransport(_FIXTURES),
        admission=AdmissionCaps(max_qubits=4, record_layers_max_qubits=3, max_shots=1000,
                                max_stream_pacing_ms=200),
    )
    return TestClient(create_app(settings, repo=repo, verifier=verifier, atlas=atlas,
                                 observatory_store=ObservatoryStore(":memory:")))


def test_admission_rejects_too_many_qubits():
    c = _tight_client()
    r = c.post("/api/observatory/experiments", headers=_auth("user-A"),
               json={"algorithm": "grover", "qubits": 12})
    assert r.status_code == 400 and r.json()["code"] == "invalid_request"


def test_admission_rejects_record_layers_above_cap():
    c = _tight_client()
    r = c.post("/api/observatory/experiments", headers=_auth("user-A"),
               json={"algorithm": "qft", "qubits": 4, "record_layers": True})  # 4 > record cap 3
    assert r.status_code == 400 and r.json()["code"] == "invalid_request"


def test_admission_rejects_excessive_stream_pacing():
    c = _tight_client()
    r = c.post("/api/observatory/optimize", headers=_auth("user-A"),
               json=_qubo_req(partition_metadata={"observatory_stream": {"pacing_ms": 5000}}))
    assert r.status_code == 400 and r.json()["code"] == "invalid_request"


def test_admission_allows_within_caps():
    c = _tight_client()
    r = c.post("/api/observatory/experiments", headers=_auth("user-A"),
               json={"algorithm": "grover", "qubits": 3, "shots": 100})
    assert r.status_code == 200  # within every cap → forwarded (fixture run_id)


def test_default_caps_do_not_reject_normal_workloads(client):
    # The default (permissive, ATLAS-matching) caps never reject a normal 3-qubit experiment.
    r = client.post("/api/observatory/experiments", headers=_auth("user-A"),
                    json={"algorithm": "grover", "qubits": 3, "shots": 100, "record_layers": True})
    assert r.status_code == 200


def test_version_reports_contracts_and_admission(client):
    r = client.get("/api/observatory/version", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["observatory_contract"] == "glacial-atlas-observatory-1.0.0"
    assert body["atlas_optimize_contract"] == "atlas.optimize.v1"  # from the discovered fixture
    assert body["atlas_reachable"] is True
    assert body["admission"]["max_qubits"] == 20  # default caps surfaced


def test_version_requires_auth(client):
    assert client.get("/api/observatory/version").status_code == 401


def test_observatory_ready_when_atlas_and_store_ok(client):
    r = client.get("/api/observatory/ready", headers=_auth("user-A"))
    assert r.status_code == 200
    body = r.json()
    assert body["ready"] is True and body["atlas"] is True and body["store"] is True


def test_observatory_ready_503_when_atlas_unreachable():
    # No adapter (fixture_mode) → ATLAS not configured → not ready → 503 (honest, never fabricated).
    c = _make_client(with_adapter=False)
    r = c.get("/api/observatory/ready", headers=_auth("user-A"))
    assert r.status_code == 503
    assert r.json()["ready"] is False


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


# ═══════════ WebSocket proxy: pure helpers (no socket) ═══════════

def test_atlas_ws_url_derives_ws_scheme_and_escapes():
    # http → ws, host+port preserved, run_id path-escaped, ticket query-escaped.
    assert observatory_ws.atlas_ws_url("http://127.0.0.1:8099", "run-123", "tkt-abc") == \
        "ws://127.0.0.1:8099/api/v1/runs/run-123/events?ticket=tkt-abc"
    assert observatory_ws.atlas_ws_url("https://atlas.example:443", "r/1", "t k") == \
        "wss://atlas.example:443/api/v1/runs/r%2F1/events?ticket=t%20k"


def test_parse_after_seq():
    assert observatory_ws.parse_after_seq(None) is None
    assert observatory_ws.parse_after_seq("") is None
    assert observatory_ws.parse_after_seq("not-a-number") is None
    assert observatory_ws.parse_after_seq("0") == 0
    assert observatory_ws.parse_after_seq("42") == 42


def test_frame_after_seq_ok():
    # No filter → always forward.
    assert observatory_ws.frame_after_seq_ok('{"seq":1}', None) is True
    # seq must be strictly greater than after_seq.
    assert observatory_ws.frame_after_seq_ok('{"seq":5}', 5) is False
    assert observatory_ws.frame_after_seq_ok('{"seq":6}', 5) is True
    # Unparseable / seq-less frames are forwarded verbatim (never silently dropped).
    assert observatory_ws.frame_after_seq_ok("not json", 5) is True
    assert observatory_ws.frame_after_seq_ok('{"kind":"heartbeat"}', 5) is True


def test_error_and_heartbeat_frames():
    ef = observatory_ws.error_frame("run-9", "upstream_unavailable", "down")
    assert ef == {"kind": "error", "run_id": "run-9",
                  "payload": {"code": "upstream_unavailable", "message": "down"}}
    hb = observatory_ws.heartbeat_frame()
    assert hb["kind"] == "heartbeat" and isinstance(hb["ts_ms"], int)


# ═══════════ SSE transport: pure helpers (no socket) ═══════════
# The SSE endpoint re-emits the SAME relayed ATLAS frames as the WS proxy, so the browser can
# consume live telemetry on hosts where a long-lived server WebSocket is unavailable (e.g. Vercel
# Functions). The seq travels as the SSE `id:` line so a reconnect resumes via Last-Event-ID.

def test_sse_pack_formats_data_and_optional_id():
    # Bare data → a single `data:` line terminated by a blank line.
    assert observatory_ws.sse_pack("hello") == "data: hello\n\n"
    # With an event id → an `id:` line precedes the data.
    assert observatory_ws.sse_pack("hello", event_id=5) == "id: 5\ndata: hello\n\n"
    # Multi-line payloads: EACH line gets its own `data:` prefix (SSE spec), never merged.
    assert observatory_ws.sse_pack("a\nb") == "data: a\ndata: b\n\n"


def test_sse_seq_from_frame_extracts_numeric_seq_only():
    assert observatory_ws.sse_seq_from_frame('{"seq":7}') == 7
    # No seq / unparseable / non-numeric (incl. bool) → None (no `id:` line emitted).
    assert observatory_ws.sse_seq_from_frame('{"kind":"heartbeat"}') is None
    assert observatory_ws.sse_seq_from_frame("not json") is None
    assert observatory_ws.sse_seq_from_frame('{"seq":true}') is None


def test_sse_event_relays_frame_verbatim_with_seq_as_id():
    # A frame carrying a seq is relayed verbatim with its seq as the resume id.
    raw = '{"seq":3,"kind":"status"}'
    assert observatory_ws.sse_event(raw) == f"id: 3\ndata: {raw}\n\n"
    # A seq-less frame (e.g. heartbeat) is still relayed, but without an id line.
    hb = '{"kind":"heartbeat"}'
    assert observatory_ws.sse_event(hb) == f"data: {hb}\n\n"


def test_resume_from_prefers_last_event_id_header_then_after_seq_query():
    # Last-Event-ID header (native EventSource resume) wins when valid.
    assert observatory_ws.resume_from("7", "9") == 7
    # Header absent/invalid → fall back to the ?after_seq query param.
    assert observatory_ws.resume_from(None, "9") == 9
    assert observatory_ws.resume_from("bad", "9") == 9
    # Neither present → no resume filter.
    assert observatory_ws.resume_from(None, None) is None


# ═══════════ WebSocket proxy: route behaviour (TestClient; no live upstream) ═══════════

def test_ws_unconfigured_adapter_sends_error_frame_then_closes():
    # No adapter (fixture_mode): authenticate via ?access_token, then receive the honest
    # upstream_unavailable error frame and a clean close. The live upstream relay path is
    # exercised separately (requires a running atlas-serve).
    c = _make_client(with_adapter=False)
    token = _token("user-A")
    with c.websocket_connect(f"/api/observatory/runs/run-123/events?access_token={token}") as ws:
        frame = ws.receive_json()
        assert frame["kind"] == "error"
        assert frame["run_id"] == "run-123"
        assert frame["payload"]["code"] == "upstream_unavailable"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()  # server closed after the single error frame


def test_ws_missing_token_rejected_at_handshake(client):
    # No ?access_token (non-dev mode) → handshake rejected (close 1008) before accept.
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/observatory/runs/run-123/events") as ws:
            ws.receive_text()


def test_ws_invalid_token_rejected_at_handshake(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/api/observatory/runs/run-123/events?access_token=garbage"
        ) as ws:
            ws.receive_text()


def test_sse_requires_auth(client):
    # The SSE transport is authenticated exactly like the REST routes (Authorization header).
    assert client.get("/api/observatory/runs/run-123/events/sse").status_code == 401


def test_sse_unconfigured_adapter_emits_single_error_event():
    # No adapter (fixture_mode): authenticate via the Authorization header, then receive the
    # honest upstream_unavailable error as a single SSE `data:` event and a clean end-of-stream.
    c = _make_client(with_adapter=False)
    r = c.get("/api/observatory/runs/run-123/events/sse", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    body = r.text
    assert "data: " in body
    # The error frame is relayed verbatim (never fabricated data).
    assert '"code": "upstream_unavailable"' in body or '"code":"upstream_unavailable"' in body
    assert '"run_id": "run-123"' in body or '"run_id":"run-123"' in body


def test_ws_dev_anon_accepts_without_token_then_errors_when_unconfigured():
    # dev_allow_anon accepts without a token; with no adapter it still returns the honest
    # error frame (proving the anon auth branch reaches the relay/no-adapter path).
    repo = InMemoryMembershipRepository(
        memberships={"dev-anon": [TenantMembership("tenant-A", Role.ADMIN)]},
        tenant_accounts={"tenant-A": ["sandbox-A1"]},
    )
    settings = Settings(dev_allow_anon=True, fixture_mode=True)
    c = TestClient(create_app(settings, repo=repo, verifier=None, atlas=None))
    with c.websocket_connect("/api/observatory/runs/run-7/events") as ws:
        frame = ws.receive_json()
        assert frame["kind"] == "error"
        assert frame["payload"]["code"] == "upstream_unavailable"


# ═══════════ Durable, owner-scoped saved experiments (save → list → get → export →
#             integrity → rerun → delete), ownership isolation, and auth ═══════════

def test_saved_requires_auth(client):
    # Every saved route is authenticated (401 when unauthenticated, non-dev mode).
    assert client.post("/api/observatory/experiments/run-123/save").status_code == 401
    assert client.get("/api/observatory/saved").status_code == 401
    assert client.get("/api/observatory/saved/run-123").status_code == 401
    assert client.get("/api/observatory/saved/run-123/export").status_code == 401
    assert client.get("/api/observatory/saved/run-123/integrity").status_code == 401
    assert client.post("/api/observatory/saved/run-123/rerun").status_code == 401
    assert client.delete("/api/observatory/saved/run-123").status_code == 401


def test_save_fetches_from_atlas_and_persists_summary(client):
    r = client.post("/api/observatory/experiments/run-123/save", headers=_auth("user-A"))
    assert r.status_code == 200
    s = r.json()
    # Summary fields are extracted from the ATLAS-fetched record (not a client body).
    assert s["run_id"] == "run-123"
    assert s["algorithm"] == "grover"
    assert s["qubits"] == 3
    assert s["evidence_hash"] == "sha256:deadbeef"
    assert s["status"] == "completed"


def test_save_unknown_run_is_honest_unavailable(client):
    # ATLAS does not know this run → honest 'unavailable' envelope (never fabricated / 500).
    r = client.post("/api/observatory/experiments/nope/save", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["state"] == "unavailable"


def test_saved_full_lifecycle(client):
    a = _auth("user-A")
    # save
    assert client.post("/api/observatory/experiments/run-123/save", headers=a).status_code == 200
    # list (owner's summaries; optional q filter is case-insensitive on algorithm/run_id)
    lst = client.get("/api/observatory/saved", headers=a).json()
    assert [row["run_id"] for row in lst] == ["run-123"]
    assert client.get("/api/observatory/saved?q=GROV", headers=a).json()[0]["run_id"] == "run-123"
    assert client.get("/api/observatory/saved?q=zzz", headers=a).json() == []
    # get full record (the replay source — survives ATLAS restart because it's from our store)
    full = client.get("/api/observatory/saved/run-123", headers=a).json()
    assert full["run_id"] == "run-123"
    assert full["result"]["counts"]["000"] == 10
    # export: same record as a JSON download (Content-Disposition attachment)
    exp = client.get("/api/observatory/saved/run-123/export", headers=a)
    assert exp.status_code == 200
    assert 'attachment; filename="run-123.json"' in exp.headers["content-disposition"]
    assert exp.json()["run_id"] == "run-123"
    # integrity: stored record is well-formed and still carries the stored evidence_hash
    integ = client.get("/api/observatory/saved/run-123/integrity", headers=a).json()
    assert integ["ok"] is True
    assert integ["evidence_hash"] == "sha256:deadbeef"
    assert integ["evidence_hash_matches"] is True
    # rerun: re-submit the STORED request to ATLAS → a NEW run (explicit, separate from replay)
    rr = client.post("/api/observatory/saved/run-123/rerun", headers=a)
    assert rr.status_code == 200
    assert rr.json()["run_id"] == "run-123"  # fixture echoes POST /experiments
    assert rr.json()["status"] == "submitted"
    # delete
    assert client.delete("/api/observatory/saved/run-123", headers=a).json() == {
        "run_id": "run-123", "deleted": True}
    assert client.get("/api/observatory/saved", headers=a).json() == []
    # deleting again → 404 (idempotent surface, honest not-found)
    assert client.delete("/api/observatory/saved/run-123", headers=a).status_code == 404


def test_get_missing_saved_is_404(client):
    assert client.get("/api/observatory/saved/ghost", headers=_auth("user-A")).status_code == 404
    assert client.get("/api/observatory/saved/ghost/integrity",
                      headers=_auth("user-A")).status_code == 404
    assert client.get("/api/observatory/saved/ghost/export",
                      headers=_auth("user-A")).status_code == 404
    assert client.post("/api/observatory/saved/ghost/rerun",
                       headers=_auth("user-A")).status_code == 404


def test_ownership_isolation_user_b_cannot_touch_user_a(client):
    # user-A saves a run.
    assert client.post("/api/observatory/experiments/run-123/save",
                       headers=_auth("user-A")).status_code == 200
    b = _auth("user-B")
    # user-B's list is empty — never sees user-A's saved run.
    assert client.get("/api/observatory/saved", headers=b).json() == []
    # user-B cannot read, export, verify, rerun, or delete user-A's run → 404 (not 403-leak).
    assert client.get("/api/observatory/saved/run-123", headers=b).status_code == 404
    assert client.get("/api/observatory/saved/run-123/export", headers=b).status_code == 404
    assert client.get("/api/observatory/saved/run-123/integrity", headers=b).status_code == 404
    assert client.post("/api/observatory/saved/run-123/rerun", headers=b).status_code == 404
    assert client.delete("/api/observatory/saved/run-123", headers=b).status_code == 404
    # user-A's run is still intact after user-B's attempts.
    assert client.get("/api/observatory/saved/run-123", headers=_auth("user-A")).status_code == 200


def test_saved_list_empty_without_adapter():
    # Even with no ATLAS adapter, the saved store is still available: an empty list, not an error
    # (replay/list read ONLY from GLACIAL's store and never touch ATLAS).
    c = _make_client(with_adapter=False)
    r = c.get("/api/observatory/saved", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json() == []


def test_save_without_adapter_is_honest_unavailable():
    # Save DOES need ATLAS (it fetches the authoritative record) → honest 'unavailable' when the
    # adapter is absent, never a fabricated save.
    c = _make_client(with_adapter=False)
    r = c.post("/api/observatory/experiments/run-123/save", headers=_auth("user-A"))
    assert r.status_code == 200
    assert r.json()["state"] == "unavailable"
