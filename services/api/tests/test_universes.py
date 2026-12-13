"""M7.3 — Trading-universe persistence (CRUD + immutable snapshots + limits + isolation).

Exercises the /api/universes surface against the in-memory repository with locally-minted
Supabase JWTs (HS256), mirroring the existing backend test style. Verifies:

* CRUD: create (+first snapshot), list (with plan/limit context), get, patch, delete.
* Snapshot IMMUTABILITY: an older snapshot's bytes/hash are unchanged after the universe is
  edited and a new version is saved.
* DUPLICATE: copies the latest snapshot into a brand-new universe.
* LIMIT enforcement (server-side, via entitlements/policy.py): free allows 1 (then 403), pro 10,
  premium unlimited; 31 symbols → 422; <1 symbol → 422.
* ISOLATION: principal A cannot read/modify principal B's universe (404 — never revealed).
* content_hash present + stable; handoff returns the exact immutable snapshot.

Live Supabase/RLS + the Postgres repository (including two-user RLS isolation and concurrent
create/duplicate races) are verified against a running stack in the verification phase.
"""

from __future__ import annotations

import time

import jwt
import pytest
from fastapi.testclient import TestClient

from glacial_api.app import create_app
from glacial_api.config import Settings
from glacial_api.repo import Entitlement, InMemoryMembershipRepository
from glacial_api.security.jwt_verify import JwtVerifier
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role
from glacial_api.universe_repo import InMemoryUniverseRepository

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


def _syms(*names: str) -> list[dict]:
    return [{"symbol": n} for n in names]


@pytest.fixture
def client() -> TestClient:
    repo = InMemoryMembershipRepository(
        memberships={
            "user-free": [TenantMembership("tenant-free", Role.ADMIN)],
            "user-pro": [TenantMembership("tenant-pro", Role.ADMIN)],
            "user-prem": [TenantMembership("tenant-prem", Role.ADMIN)],
            "user-A": [TenantMembership("tenant-A", Role.ADMIN)],
            "user-B": [TenantMembership("tenant-B", Role.ADMIN)],
        },
        tenant_accounts={},  # universe persistence is not account-scoped
        entitlements={
            "tenant-free": Entitlement("free", "active", False),
            "tenant-pro": Entitlement("pro", "active", True),
            "tenant-prem": Entitlement("premium", "active", True),
            "tenant-A": Entitlement("pro", "active", True),
            "tenant-B": Entitlement("pro", "active", True),
        },
    )
    settings = Settings(supabase_issuer=ISS, supabase_audience=AUD,
                        supabase_hs256_secret=SECRET, read_only=True)
    verifier = JwtVerifier(issuer=ISS, audience=AUD, hs256_secret=SECRET)
    return TestClient(create_app(settings, repo=repo, verifier=verifier,
                                 universe_repo=InMemoryUniverseRepository()))


# ── auth ────────────────────────────────────────────────────────────────────────────────
def test_requires_auth(client):
    assert client.get("/api/universes").status_code == 401
    assert client.post("/api/universes", json={"name": "x", "symbols": _syms("SPY")}).status_code == 401


# ── CRUD ─────────────────────────────────────────────────────────────────────────────────
def test_create_list_get(client):
    r = client.post("/api/universes", headers=_auth("user-pro"),
                    json={"name": "Core", "description": "d", "symbols": _syms("spy", "QQQ")})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["name"] == "Core"
    assert body["current_version"] == 1
    assert body["owner_id"] == "user-pro"
    snap = body["latest_snapshot"]
    assert snap["version"] == 1
    assert snap["content_hash"].startswith("sha256:")
    # Canonicalized: uppercased + sorted (QQQ before SPY).
    assert [s["symbol"] for s in snap["symbols"]] == ["QQQ", "SPY"]
    assert snap["asset_class_distribution"] == {"us_equity": 2}
    uid = body["id"]

    lst = client.get("/api/universes", headers=_auth("user-pro")).json()
    assert lst["plan"] == "pro"
    assert lst["max_universes"] == 10
    assert lst["max_symbols_per_universe"] == 30
    assert [u["id"] for u in lst["items"]] == [uid]
    assert lst["items"][0]["symbol_count"] == 2

    got = client.get(f"/api/universes/{uid}", headers=_auth("user-pro"))
    assert got.status_code == 200
    assert got.json()["latest_snapshot"]["content_hash"] == snap["content_hash"]


def test_get_missing_is_404(client):
    assert client.get("/api/universes/does-not-exist", headers=_auth("user-pro")).status_code == 404


def test_patch_renames(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "Old", "symbols": _syms("SPY")}).json()["id"]
    r = client.patch(f"/api/universes/{uid}", headers=_auth("user-pro"),
                     json={"name": "New", "description": "updated"})
    assert r.status_code == 200
    assert r.json()["name"] == "New"
    assert client.get(f"/api/universes/{uid}", headers=_auth("user-pro")).json()["description"] == "updated"


def test_delete(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "Temp", "symbols": _syms("SPY")}).json()["id"]
    assert client.delete(f"/api/universes/{uid}", headers=_auth("user-pro")).status_code == 200
    assert client.get(f"/api/universes/{uid}", headers=_auth("user-pro")).status_code == 404
    # deleting again → 404
    assert client.delete(f"/api/universes/{uid}", headers=_auth("user-pro")).status_code == 404


# ── snapshot immutability ──────────────────────────────────────────────────────────────────
def test_snapshot_immutability(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "U", "symbols": _syms("SPY", "QQQ")}).json()["id"]
    v1 = client.get(f"/api/universes/{uid}/snapshots/1", headers=_auth("user-pro")).json()
    v1_hash, v1_syms = v1["content_hash"], v1["symbols"]

    # Save a NEW version with a different symbol set.
    r2 = client.post(f"/api/universes/{uid}/snapshots", headers=_auth("user-pro"),
                     json={"symbols": _syms("SPY", "QQQ", "IWM")})
    assert r2.status_code == 201
    assert r2.json()["version"] == 2
    assert r2.json()["content_hash"] != v1_hash  # hash is sensitive to the symbol set

    # v1 is untouched (bytes + hash) even though the universe moved to v2.
    v1_again = client.get(f"/api/universes/{uid}/snapshots/1", headers=_auth("user-pro")).json()
    assert v1_again["content_hash"] == v1_hash
    assert v1_again["symbols"] == v1_syms
    assert client.get(f"/api/universes/{uid}", headers=_auth("user-pro")).json()["current_version"] == 2


def test_save_snapshot_missing_universe_404(client):
    r = client.post("/api/universes/nope/snapshots", headers=_auth("user-pro"),
                    json={"symbols": _syms("SPY")})
    assert r.status_code == 404


# ── duplicate ──────────────────────────────────────────────────────────────────────────────
def test_duplicate_copies_latest_snapshot(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "Src", "symbols": _syms("SPY", "QQQ")}).json()["id"]
    client.post(f"/api/universes/{uid}/snapshots", headers=_auth("user-pro"),
                json={"symbols": _syms("SPY", "QQQ", "IWM")})  # latest = v2
    src_latest = client.get(f"/api/universes/{uid}", headers=_auth("user-pro")).json()["latest_snapshot"]

    r = client.post(f"/api/universes/{uid}/duplicate", headers=_auth("user-pro"),
                    json={"name": "Clone"})
    assert r.status_code == 201
    dup = r.json()
    assert dup["id"] != uid
    assert dup["name"] == "Clone"
    assert dup["current_version"] == 1  # the copy starts its own version history
    assert dup["latest_snapshot"]["symbols"] == src_latest["symbols"]
    assert dup["latest_snapshot"]["content_hash"] == src_latest["content_hash"]


def test_duplicate_default_name(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "Base", "symbols": _syms("SPY")}).json()["id"]
    dup = client.post(f"/api/universes/{uid}/duplicate", headers=_auth("user-pro"), json={}).json()
    assert dup["name"] == "Base (copy)"


# ── limit enforcement ────────────────────────────────────────────────────────────────────────
def test_free_plan_allows_one_then_403(client):
    assert client.post("/api/universes", headers=_auth("user-free"),
                       json={"name": "a", "symbols": _syms("SPY")}).status_code == 201
    r = client.post("/api/universes", headers=_auth("user-free"),
                    json={"name": "b", "symbols": _syms("QQQ")})
    assert r.status_code == 403
    assert r.json()["code"] == "universe_limit_exceeded"


def test_pro_plan_allows_ten_then_403(client):
    for i in range(10):
        assert client.post("/api/universes", headers=_auth("user-pro"),
                           json={"name": f"u{i}", "symbols": _syms("SPY")}).status_code == 201
    r = client.post("/api/universes", headers=_auth("user-pro"),
                    json={"name": "overflow", "symbols": _syms("SPY")})
    assert r.status_code == 403 and r.json()["code"] == "universe_limit_exceeded"


def test_premium_plan_unlimited(client):
    for i in range(15):
        assert client.post("/api/universes", headers=_auth("user-prem"),
                           json={"name": f"u{i}", "symbols": _syms("SPY")}).status_code == 201
    lst = client.get("/api/universes", headers=_auth("user-prem")).json()
    assert lst["plan"] == "premium"
    assert lst["max_universes"] is None  # unlimited
    assert len(lst["items"]) == 15


def test_symbol_cap_31_is_422(client):
    too_many = [{"symbol": f"S{i}"} for i in range(31)]
    r = client.post("/api/universes", headers=_auth("user-pro"),
                    json={"name": "big", "symbols": too_many})
    assert r.status_code == 422 and r.json()["code"] == "universe_symbol_limit_exceeded"


def test_empty_symbols_is_422(client):
    r = client.post("/api/universes", headers=_auth("user-pro"),
                    json={"name": "empty", "symbols": []})
    assert r.status_code == 422 and r.json()["code"] == "universe_symbol_limit_exceeded"


def test_save_snapshot_cap_enforced(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "u", "symbols": _syms("SPY")}).json()["id"]
    too_many = [{"symbol": f"S{i}"} for i in range(31)]
    r = client.post(f"/api/universes/{uid}/snapshots", headers=_auth("user-pro"),
                    json={"symbols": too_many})
    assert r.status_code == 422 and r.json()["code"] == "universe_symbol_limit_exceeded"


def test_exactly_30_symbols_ok(client):
    syms = [{"symbol": f"S{i}"} for i in range(30)]
    r = client.post("/api/universes", headers=_auth("user-pro"),
                    json={"name": "max", "symbols": syms})
    assert r.status_code == 201
    assert r.json()["latest_snapshot"]["symbols"].__len__() == 30


# ── isolation (owner-scoped) ───────────────────────────────────────────────────────────────
def test_isolation_between_principals(client):
    uid = client.post("/api/universes", headers=_auth("user-A"),
                      json={"name": "A-owned", "symbols": _syms("SPY")}).json()["id"]
    # user-B cannot see it in their list...
    assert client.get("/api/universes", headers=_auth("user-B")).json()["items"] == []
    # ...nor read/modify/delete/snapshot/handoff it (never revealed → 404).
    assert client.get(f"/api/universes/{uid}", headers=_auth("user-B")).status_code == 404
    assert client.patch(f"/api/universes/{uid}", headers=_auth("user-B"),
                        json={"name": "hijack"}).status_code == 404
    assert client.delete(f"/api/universes/{uid}", headers=_auth("user-B")).status_code == 404
    assert client.post(f"/api/universes/{uid}/snapshots", headers=_auth("user-B"),
                       json={"symbols": _syms("QQQ")}).status_code == 404
    assert client.get(f"/api/universes/{uid}/handoff", headers=_auth("user-B")).status_code == 404
    # owner still intact + unchanged
    assert client.get(f"/api/universes/{uid}", headers=_auth("user-A")).json()["name"] == "A-owned"


# ── content hash stability + handoff ─────────────────────────────────────────────────────────
def test_content_hash_stable_across_universes(client):
    h1 = client.post("/api/universes", headers=_auth("user-pro"),
                     json={"name": "one", "symbols": _syms("SPY", "QQQ")}).json()["latest_snapshot"]["content_hash"]
    # Same set, different input order + case → identical hash (canonicalized).
    h2 = client.post("/api/universes", headers=_auth("user-pro"),
                     json={"name": "two", "symbols": _syms("qqq", "spy")}).json()["latest_snapshot"]["content_hash"]
    assert h1 == h2


def test_handoff_returns_exact_immutable_snapshot(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "Lab", "symbols": _syms("SPY", "QQQ")}).json()["id"]
    v1 = client.get(f"/api/universes/{uid}/snapshots/1", headers=_auth("user-pro")).json()
    client.post(f"/api/universes/{uid}/snapshots", headers=_auth("user-pro"),
                json={"symbols": _syms("SPY", "QQQ", "IWM")})  # advance to v2

    # Default handoff → current version (v2).
    cur = client.get(f"/api/universes/{uid}/handoff", headers=_auth("user-pro")).json()
    assert cur["contract_version"] == "1"
    assert cur["snapshot_version"] == 2
    assert cur["name"] == "Lab"
    assert cur["owner_id"] == "user-pro"
    assert cur["data_availability"]["bars"] == "available"

    # Explicit version → the EXACT immutable v1 snapshot.
    old = client.get(f"/api/universes/{uid}/handoff?version=1", headers=_auth("user-pro")).json()
    assert old["snapshot_version"] == 1
    assert old["content_hash"] == v1["content_hash"]
    assert old["symbols"] == v1["symbols"]


def test_handoff_missing_version_404(client):
    uid = client.post("/api/universes", headers=_auth("user-pro"),
                      json={"name": "x", "symbols": _syms("SPY")}).json()["id"]
    assert client.get(f"/api/universes/{uid}/handoff?version=99", headers=_auth("user-pro")).status_code == 404
