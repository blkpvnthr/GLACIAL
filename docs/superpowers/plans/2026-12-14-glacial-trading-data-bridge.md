# GLACIAL Trading-Data Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a logged-in GLACIAL user (initially just the operator) see their own `account01`/`account02` portfolio, positions, orders, runtime status, market data, and live Engine Terminal on `https://glacial.cool` — read-only, behind Supabase auth + per-account authorization.

**Architecture:** The C-Engine gateway (`cengine-gateway`, `127.0.0.1:8793`) is taught to verify Supabase tokens against **both** the aibxl project (first, unchanged) and the new GLACIAL project (Approach A, multi-issuer). The GLACIAL observatory backend forwards the user's JWT to the gateway via a request-scoped `ContextVar`, builds an `OwnerMembershipRepository` so the operator's email maps to a tenant owning the accounts, and nginx proxies the live-terminal WebSocket straight to the gateway.

**Tech Stack:** Python 3.12, FastAPI, httpx, urllib (gateway), pytest; nginx; systemd; OCI host `cengine` (ssh).

## Global Constraints

- **Read-only only.** `live/authorize`, `live/orders`, and all `POST` writes stay `WriteDisabled`; backend env keeps `GLACIAL_ALLOW_LIVE_ACTIVATION=0`, `GLACIAL_READ_ONLY=1`, `GLACIAL_FIXTURE_MODE=0`.
- **aibxl verified first and unchanged.** Existing `api.glacial.cool` dashboard behavior must be byte-identical; the gateway change is additive (second project tried only after aibxl returns 401/403).
- **Do not interfere with live trading.** The gateway is a read-only observer; verify trading-runtime health and ATLAS loopback before/after each deploy. ATLAS stays loopback-only.
- **Two repos, both local:** gateway source = `/Users/blkpvnthr/C-engine/opsgateway/` (+ tests `/Users/blkpvnthr/C-engine/tests/opsgateway/`), deployed non-git by rsync to `cengine:/home/ubuntu/cengine-gateway`. Backend = `/Users/blkpvnthr/GLACIAL/services/api/`, deployed to `cengine:/opt/glacial/src` + `glacial-observatory-api` systemd.
- **Owner email alignment:** the email the operator signs up with on the GLACIAL project MUST equal `GLACIAL_OWNER_EMAIL` (backend) AND be present in `CENGINE_GATEWAY_OWNER_EMAILS` (gateway). It is currently NOT in the gateway list (1 owner email configured) — Task 8 adds it.
- **Spec:** `docs/superpowers/specs/2026-12-14-glacial-trading-data-bridge-design.md`.
- **Gotcha:** the C-Engine repo has a `.remember` daemon that auto-commits/pushes `main`; do gateway work on a branch and commit promptly.

## File Structure

**Gateway (C-Engine repo):**
- Modify `opsgateway/config.py` — add `supabase_url_2`/`supabase_anon_key_2` fields + `identity_projects` property; read new env in `load_settings`.
- Modify `opsgateway/auth.py` — `_TokenVerifier._fetch_user_remote` iterates `identity_projects` via new `_fetch_user_one`.
- Modify `tests/opsgateway/test_gateway_security.py` — multi-issuer matrix tests.

**Backend (GLACIAL repo):**
- Modify `services/api/glacial_api/adapters/cengine.py` — `gateway_bearer` ContextVar; `HttpGatewayTransport.get_json` attaches the bearer.
- Modify `services/api/glacial_api/app.py` — `bind_gateway_bearer` async dependency; add it to inline `/api/trading/*` routes; pass into market-data router; `current_principal` forwards email.
- Modify `services/api/glacial_api/routes/market_data.py` — router-level `bind_gateway_bearer` dependency.
- Modify `services/api/glacial_api/repo.py` — `memberships_for(user_id, *, email=None)` on protocol + `InMemoryMembershipRepository`; new `OwnerMembershipRepository`.
- Modify `services/api/index.py` — build `OwnerMembershipRepository` from env, pass `repo=`.
- Tests under `services/api/tests/`.

**Infra:**
- Modify `cengine:/etc/nginx/sites-available/observatory` (+ mirror in `deploy/observatory/nginx-observatory.conf` note) — add `/ws/trading/` location.
- Gateway env `cengine:/etc/cengine/gateway.env`; backend env `cengine:/etc/glacial/glacial-api.env`.

---

### Task 1: Gateway — multi-project config

**Files:**
- Modify: `/Users/blkpvnthr/C-engine/opsgateway/config.py`
- Test: `/Users/blkpvnthr/C-engine/tests/opsgateway/test_gateway_security.py`

**Interfaces:**
- Produces: `GatewaySettings.supabase_url_2: str`, `GatewaySettings.supabase_anon_key_2: str`, and property `GatewaySettings.identity_projects -> tuple[tuple[str, str], ...]` (ordered: aibxl first, GLACIAL second; empties filtered). `load_settings` reads `CENGINE_GATEWAY_SUPABASE_URL_2` / `CENGINE_GATEWAY_SUPABASE_ANON_KEY_2`.

- [ ] **Step 1: Write the failing test**

```python
# tests/opsgateway/test_gateway_security.py
from opsgateway.config import load_settings

def test_identity_projects_lists_both_when_second_configured():
    s = load_settings({
        "CENGINE_GATEWAY_SUPABASE_URL": "https://aibxl.supabase.co",
        "CENGINE_GATEWAY_SUPABASE_ANON_KEY": "anon-aibxl",
        "CENGINE_GATEWAY_SUPABASE_URL_2": "https://glacial.supabase.co",
        "CENGINE_GATEWAY_SUPABASE_ANON_KEY_2": "anon-glacial",
    })
    assert s.identity_projects == (
        ("https://aibxl.supabase.co", "anon-aibxl"),
        ("https://glacial.supabase.co", "anon-glacial"),
    )

def test_identity_projects_single_when_second_absent():
    s = load_settings({
        "CENGINE_GATEWAY_SUPABASE_URL": "https://aibxl.supabase.co",
        "CENGINE_GATEWAY_SUPABASE_ANON_KEY": "anon-aibxl",
    })
    assert s.identity_projects == (("https://aibxl.supabase.co", "anon-aibxl"),)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/C-engine && python -m pytest tests/opsgateway/test_gateway_security.py -k identity_projects -q`
Expected: FAIL (`AttributeError: 'GatewaySettings' object has no attribute 'identity_projects'`).

- [ ] **Step 3: Add fields + property + env read**

In `opsgateway/config.py`, add two fields to `GatewaySettings` (next to `supabase_anon_key`):

```python
    supabase_url_2: str = ""        # optional 2nd identity project (GLACIAL)
    supabase_anon_key_2: str = ""
```

Add this property to `GatewaySettings`:

```python
    @property
    def identity_projects(self) -> tuple[tuple[str, str], ...]:
        """Ordered Supabase identity projects to verify tokens against (first match wins)."""
        out: list[tuple[str, str]] = []
        if self.supabase_url and self.supabase_anon_key:
            out.append((self.supabase_url, self.supabase_anon_key))
        if self.supabase_url_2 and self.supabase_anon_key_2:
            out.append((self.supabase_url_2, self.supabase_anon_key_2))
        return tuple(out)
```

In `load_settings(...)`, add to the `GatewaySettings(...)` constructor call:

```python
        supabase_url_2=env.get("CENGINE_GATEWAY_SUPABASE_URL_2", "").strip(),
        supabase_anon_key_2=env.get("CENGINE_GATEWAY_SUPABASE_ANON_KEY_2", "").strip(),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/blkpvnthr/C-engine && python -m pytest tests/opsgateway/test_gateway_security.py -k identity_projects -q`
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/C-engine && git add opsgateway/config.py tests/opsgateway/test_gateway_security.py
git commit -m "feat(gateway): add optional 2nd Supabase identity project to config"
```

---

### Task 2: Gateway — multi-issuer token verification

**Files:**
- Modify: `/Users/blkpvnthr/C-engine/opsgateway/auth.py`
- Test: `/Users/blkpvnthr/C-engine/tests/opsgateway/test_gateway_security.py`

**Interfaces:**
- Consumes: `GatewaySettings.identity_projects` (Task 1).
- Produces: `_TokenVerifier._fetch_user_one(url, anon_key, token) -> dict` (one project) and a rewritten `_fetch_user_remote(token)` that iterates `identity_projects`: returns the first `200` user body; raises `401` if every project returns `401/403`; raises `503` if none accept and any raised a network/5xx error. `_build_principal` is unchanged.

- [ ] **Step 1: Write the failing tests**

```python
# tests/opsgateway/test_gateway_security.py
import urllib.error
import pytest
from fastapi import HTTPException
from opsgateway.auth import _TokenVerifier
from opsgateway.config import load_settings

def _settings_two():
    return load_settings({
        "CENGINE_GATEWAY_SUPABASE_URL": "https://aibxl.supabase.co",
        "CENGINE_GATEWAY_SUPABASE_ANON_KEY": "anon-aibxl",
        "CENGINE_GATEWAY_SUPABASE_URL_2": "https://glacial.supabase.co",
        "CENGINE_GATEWAY_SUPABASE_ANON_KEY_2": "anon-glacial",
        "CENGINE_GATEWAY_OWNER_EMAILS": "op@example.com",
    })

def _http_error(code):
    return urllib.error.HTTPError("u", code, "x", {}, None)

def test_aibxl_accepts_first_glacial_not_called(monkeypatch):
    v = _TokenVerifier(_settings_two())
    calls = []
    def one(url, anon, token):
        calls.append(url)
        return {"id": "u1", "email": "op@example.com", "app_metadata": {}}
    monkeypatch.setattr(v, "_fetch_user_one", one)
    body = v._fetch_user_remote("tok")
    assert body["email"] == "op@example.com"
    assert calls == ["https://aibxl.supabase.co"]  # stopped at first

def test_glacial_accepts_after_aibxl_401(monkeypatch):
    v = _TokenVerifier(_settings_two())
    def one(url, anon, token):
        if "aibxl" in url:
            raise _http_error(401)
        return {"id": "u2", "email": "op@example.com", "app_metadata": {}}
    monkeypatch.setattr(v, "_fetch_user_one", one)
    assert v._fetch_user_remote("tok")["id"] == "u2"

def test_both_reject_raises_401(monkeypatch):
    v = _TokenVerifier(_settings_two())
    monkeypatch.setattr(v, "_fetch_user_one", lambda url, anon, token: (_ for _ in ()).throw(_http_error(401)))
    with pytest.raises(HTTPException) as ei:
        v._fetch_user_remote("tok")
    assert ei.value.status_code == 401

def test_outage_with_no_acceptance_raises_503(monkeypatch):
    v = _TokenVerifier(_settings_two())
    def one(url, anon, token):
        if "aibxl" in url:
            raise urllib.error.URLError("conn refused")  # outage
        raise _http_error(401)                            # glacial rejects
    monkeypatch.setattr(v, "_fetch_user_one", one)
    with pytest.raises(HTTPException) as ei:
        v._fetch_user_remote("tok")
    assert ei.value.status_code == 503
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd /Users/blkpvnthr/C-engine && python -m pytest tests/opsgateway/test_gateway_security.py -k "aibxl or glacial or reject or outage" -q`
Expected: FAIL (`_fetch_user_one` does not exist / old single-project behavior).

- [ ] **Step 3: Rewrite `_fetch_user_remote` + add `_fetch_user_one`**

In `opsgateway/auth.py`, replace the body of `_fetch_user_remote` and add `_fetch_user_one`:

```python
    def _fetch_user_one(self, url: str, anon_key: str, token: str) -> dict:
        """Call one project's /auth/v1/user. 200 → user body; raises HTTPError(401/403)
        when the token is not this project's; raises URLError/OSError/TimeoutError on outage."""
        req = urllib.request.Request(
            url.rstrip("/") + "/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": anon_key,
                "Accept": "application/json",
            },
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def _fetch_user_remote(self, token: str) -> dict:
        outage: Optional[Exception] = None
        for url, anon_key in self._settings.identity_projects:
            try:
                return self._fetch_user_one(url, anon_key, token)
            except urllib.error.HTTPError as exc:
                if exc.code in (401, 403):
                    continue  # not this project's token — try the next
                outage = exc
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                outage = exc
        if outage is not None:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "identity provider unavailable"
            ) from outage
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid or expired token")
```

- [ ] **Step 4: Run tests to verify they pass + full gateway suite**

Run: `cd /Users/blkpvnthr/C-engine && python -m pytest tests/opsgateway/ -q`
Expected: PASS (new multi-issuer tests + all existing gateway tests green — aibxl path unchanged).

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/C-engine && git add opsgateway/auth.py tests/opsgateway/test_gateway_security.py
git commit -m "feat(gateway): multi-issuer token verification (aibxl first, then GLACIAL)"
```

---

### Task 3: Backend — forward the user JWT to the gateway (ContextVar + transport)

**Files:**
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/adapters/cengine.py`
- Test: `/Users/blkpvnthr/GLACIAL/services/api/tests/test_gateway_transport_auth.py` (create)

**Interfaces:**
- Produces: `gateway_bearer: ContextVar[Optional[str]]` and `async def bind_gateway_bearer(authorization)` (both module-level in `cengine.py`, so `app.py` and `routes/market_data.py` import from one place with no cycle). `HttpGatewayTransport.get_json(path)` attaches `Authorization: Bearer <token>` when `gateway_bearer.get()` is set; sends no auth header when it is `None`.

- [ ] **Step 1: Write the failing test**

```python
# services/api/tests/test_gateway_transport_auth.py
import httpx
from glacial_api.adapters.cengine import HttpGatewayTransport, gateway_bearer

class _Resp:
    def __init__(self): self.status_code = 200
    def raise_for_status(self): pass
    def json(self): return {"ok": True}

def test_forwards_bearer_when_set(monkeypatch):
    seen = {}
    def fake_get(url, headers=None, timeout=None):
        seen["headers"] = headers or {}
        return _Resp()
    monkeypatch.setattr(httpx, "get", fake_get)
    token = gateway_bearer.set("abc.def.ghi")
    try:
        HttpGatewayTransport("http://127.0.0.1:8793").get_json("/api/trading/account01/portfolio")
    finally:
        gateway_bearer.reset(token)
    assert seen["headers"].get("Authorization") == "Bearer abc.def.ghi"

def test_no_auth_header_when_unset(monkeypatch):
    seen = {}
    monkeypatch.setattr(httpx, "get", lambda url, headers=None, timeout=None: (seen.__setitem__("headers", headers or {}) or _Resp()))
    token = gateway_bearer.set(None)
    try:
        HttpGatewayTransport("http://127.0.0.1:8793").get_json("/api/trading/clock")
    finally:
        gateway_bearer.reset(token)
    assert "Authorization" not in seen["headers"]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_gateway_transport_auth.py -q`
Expected: FAIL (`ImportError: cannot import name 'gateway_bearer'`).

- [ ] **Step 3: Add ContextVar + attach bearer in transport**

In `services/api/glacial_api/adapters/cengine.py`, add near the top imports:

```python
from contextvars import ContextVar
from typing import Optional

from fastapi import Header

# Request-scoped Supabase bearer forwarded to the gateway. Set by the `bind_gateway_bearer`
# async dependency so it propagates into the endpoint's task; read by HttpGatewayTransport.
gateway_bearer: ContextVar[Optional[str]] = ContextVar("gateway_bearer", default=None)


async def bind_gateway_bearer(authorization: Optional[str] = Header(default=None)) -> None:
    """Capture the request bearer into `gateway_bearer`. MUST be an async dependency: FastAPI
    runs it in the endpoint's task, so the ContextVar write is visible to the (sync) adapter/
    httpx call inside the endpoint (sync deps run in a threadpool; BaseHTTPMiddleware runs the
    endpoint in a separate task — neither would propagate)."""
    if authorization and authorization.lower().startswith("bearer "):
        gateway_bearer.set(authorization.split(" ", 1)[1].strip())
    else:
        gateway_bearer.set(None)
```

Replace `HttpGatewayTransport.get_json` with:

```python
    def get_json(self, path: str) -> Any:
        import httpx

        headers: dict[str, str] = {}
        token = gateway_bearer.get()
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            resp = httpx.get(f"{self._base}{path}", headers=headers, timeout=self._timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:  # noqa: BLE001
            raise UpstreamUnavailable(f"gateway read failed: {type(exc).__name__}") from exc
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_gateway_transport_auth.py -q`
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/GLACIAL && git add services/api/glacial_api/adapters/cengine.py services/api/tests/test_gateway_transport_auth.py
git commit -m "feat(backend): forward request bearer to gateway via ContextVar"
```

---

### Task 4: Backend — `bind_gateway_bearer` dependency + wire into routes

**Files:**
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/app.py`
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/routes/market_data.py`
- Test: `/Users/blkpvnthr/GLACIAL/services/api/tests/test_bind_gateway_bearer.py` (create)

**Interfaces:**
- Consumes: `gateway_bearer` and `bind_gateway_bearer` (both from `glacial_api.adapters.cengine`, Task 3).
- Produces: `bind_gateway_bearer` added as `Depends` to every inline `/api/trading/*` route and as a router-level dependency in `build_market_data_router`.

- [ ] **Step 1: Write the failing test**

```python
# services/api/tests/test_bind_gateway_bearer.py
import asyncio
from glacial_api.adapters.cengine import bind_gateway_bearer, gateway_bearer

def test_sets_bearer_from_header():
    async def run():
        await bind_gateway_bearer(authorization="Bearer xyz.123")
        return gateway_bearer.get()
    assert asyncio.run(run()) == "xyz.123"

def test_sets_none_when_absent():
    async def run():
        await bind_gateway_bearer(authorization=None)
        return gateway_bearer.get()
    assert asyncio.run(run()) is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_bind_gateway_bearer.py -q`
Expected: FAIL only if Task 3 is incomplete; otherwise the import succeeds but the wiring assertions in Task 10 would not yet hold. (This task's unit test passes once Task 3's `bind_gateway_bearer` exists — its purpose here is to pin behavior before wiring.)

- [ ] **Step 3: Wire the dependency into the routes**

In `services/api/glacial_api/app.py`, import the dependency (near the existing `adapters.cengine` import):

```python
from .adapters.cengine import bind_gateway_bearer
```

Add `_b: None = Depends(bind_gateway_bearer)` as a parameter to each inline trading read route: `trading_accounts`, `t_portfolio`, `t_positions`, `t_orders`, `t_status`, `t_events`, `t_other`. Example for `t_portfolio`:

```python
    @app.get("/api/trading/{account}/portfolio")
    async def t_portfolio(account: str, ctx: tuple = Depends(current_tenant),
                          _b: None = Depends(bind_gateway_bearer)) -> Any:
        return _adapter_read("portfolio", ctx[0], account)
```

In `services/api/glacial_api/routes/market_data.py`, import the dependency from the adapter module (no cycle — it lives in `adapters.cengine`, not `app`) and attach it router-wide:

```python
from fastapi import APIRouter, Depends, Query, Request
from ..adapters.cengine import bind_gateway_bearer
...
    router = APIRouter(dependencies=[Depends(bind_gateway_bearer)])
```

- [ ] **Step 4: Run test + import check**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -c "import glacial_api.app" && python -m pytest tests/test_bind_gateway_bearer.py -q`
Expected: PASS (2 passed), no import error.

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/GLACIAL && git add services/api/glacial_api/app.py services/api/glacial_api/routes/market_data.py services/api/tests/test_bind_gateway_bearer.py
git commit -m "feat(backend): bind request bearer into gateway ContextVar on trading routes"
```

---

### Task 5: Backend — `memberships_for` email parameter

**Files:**
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/repo.py`
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/app.py`
- Test: `/Users/blkpvnthr/GLACIAL/services/api/tests/test_memberships_email.py` (create)

**Interfaces:**
- Produces: protocol + `InMemoryMembershipRepository` `memberships_for(user_id, *, email: Optional[str] = None)` (InMemory ignores `email`, backward compatible). `current_principal` calls `repo.memberships_for(user_id, email=claims.get("email"))`.

- [ ] **Step 1: Write the failing test**

```python
# services/api/tests/test_memberships_email.py
from glacial_api.repo import InMemoryMembershipRepository
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role

def test_inmemory_memberships_accepts_email_kwarg():
    repo = InMemoryMembershipRepository(
        {"u1": [TenantMembership(tenant_id="t1", role=Role.OWNER)]}, {"t1": ["account01"]})
    # email kwarg is accepted and ignored by the in-memory repo
    assert repo.memberships_for("u1", email="whatever@x.com")[0].tenant_id == "t1"
    assert repo.memberships_for("u1") [0].tenant_id == "t1"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_memberships_email.py -q`
Expected: FAIL (`TypeError: memberships_for() got an unexpected keyword argument 'email'`).

- [ ] **Step 3: Add the keyword**

In `repo.py`, update the protocol:

```python
    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]: ...
```

And `InMemoryMembershipRepository.memberships_for`:

```python
    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]:
        return list(self._memberships.get(user_id, []))
```

In `app.py` `current_principal`, change the real-JWT membership line to forward the email:

```python
        memberships = tuple(repo.memberships_for(user_id, email=claims.get("email"))) if repo else ()
```

(The `dev_allow_anon` branch's `repo.memberships_for("dev-anon")` stays as-is; `email` defaults to `None`.)

- [ ] **Step 4: Run test + existing repo/auth tests**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_memberships_email.py tests/ -k "membership or principal or auth" -q`
Expected: PASS (new test + existing membership/auth tests green).

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/GLACIAL && git add services/api/glacial_api/repo.py services/api/glacial_api/app.py services/api/tests/test_memberships_email.py
git commit -m "feat(backend): memberships_for accepts optional email for owner resolution"
```

---

### Task 6: Backend — `OwnerMembershipRepository`

**Files:**
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/glacial_api/repo.py`
- Test: `/Users/blkpvnthr/GLACIAL/services/api/tests/test_owner_repo.py` (create)

**Interfaces:**
- Consumes: `TenantMembership`, `Role`, `Entitlement`, the `memberships_for(..., *, email=...)` signature (Task 5).
- Produces: `OwnerMembershipRepository(owner_email: str, tenant_id: str, accounts: list[str])` implementing the full `MembershipRepository` protocol. Owner (email match, case-insensitive) → one `TenantMembership(tenant_id, Role.OWNER)` + accounts; everyone else → empty. No live-trading authorization (`trading_authorization_for` → None; `user_requires_mfa` → False).

- [ ] **Step 1: Write the failing test**

```python
# services/api/tests/test_owner_repo.py
from glacial_api.repo import OwnerMembershipRepository

def _repo():
    return OwnerMembershipRepository("Op@Example.com", "operator", ["account01", "account02"])

def test_owner_by_email_gets_tenant_and_accounts():
    r = _repo()
    ms = r.memberships_for("any-sub", email="op@example.com")  # case-insensitive
    assert len(ms) == 1 and ms[0].tenant_id == "operator"
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]

def test_non_owner_gets_nothing():
    r = _repo()
    assert r.memberships_for("sub", email="someone@else.com") == []
    assert r.memberships_for("sub", email=None) == []
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]
    assert r.accounts_for_tenant("other") == []

def test_no_live_authorization():
    r = _repo()
    assert r.trading_authorization_for("operator", "account01") is None
    assert r.user_requires_mfa("sub") is False
    ent = r.entitlement_for("operator")
    assert ent is not None and ent.live_trading_capable is False
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_owner_repo.py -q`
Expected: FAIL (`ImportError: cannot import name 'OwnerMembershipRepository'`).

- [ ] **Step 3: Implement the repo**

Append to `repo.py` (imports `Role` from `.security.roles`):

```python
from .security.roles import Role


class OwnerMembershipRepository:
    """Single-operator membership repo: the configured owner email maps to one tenant
    owning the configured accounts. READ-only; no live-trading authorization.

    # FUTURE: replace with a PostgresMembershipRepository (service-role psycopg3, like
    # PostgresUniverseRepository) keyed on tenant_memberships + tenant_accounts +
    # brokerage_connections, so each user sees their own connected Alpaca accounts.
    """

    def __init__(self, owner_email: str, tenant_id: str, accounts: list[str]) -> None:
        self._owner_email = owner_email.strip().lower()
        self._tenant_id = tenant_id
        self._accounts = list(accounts)

    def memberships_for(self, user_id: str, *, email: Optional[str] = None) -> list[TenantMembership]:
        if email and email.strip().lower() == self._owner_email:
            return [TenantMembership(tenant_id=self._tenant_id, role=Role.OWNER)]
        return []

    def accounts_for_tenant(self, tenant_id: str) -> list[str]:
        return list(self._accounts) if tenant_id == self._tenant_id else []

    def entitlement_for(self, tenant_id: str) -> Optional[Entitlement]:
        if tenant_id == self._tenant_id:
            return Entitlement(plan="premium", status="active", live_trading_capable=False)
        return None

    def trading_authorization_for(self, tenant_id: str, account: str) -> Optional[TradingAuthorization]:
        return None  # read-only product: no live-trading authorization exists

    def user_requires_mfa(self, user_id: str) -> bool:
        return False  # no active live-trading authorization → no mandatory MFA

    def onboarding_for(self, user_id: str, tenant_id: str) -> Optional[OnboardingState]:
        return None

    def service_authorization(self, authorization_id: str) -> Optional[ServiceAuthorization]:
        return None
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_owner_repo.py -q`
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
cd /Users/blkpvnthr/GLACIAL && git add services/api/glacial_api/repo.py services/api/tests/test_owner_repo.py
git commit -m "feat(backend): OwnerMembershipRepository (single-operator, read-only)"
```

---

### Task 7: Backend — production wiring in `index.py`

**Files:**
- Modify: `/Users/blkpvnthr/GLACIAL/services/api/index.py`
- Test: `/Users/blkpvnthr/GLACIAL/services/api/tests/test_index_wiring.py` (create)

**Interfaces:**
- Consumes: `OwnerMembershipRepository` (Task 6), `create_app(repo=...)`.
- Produces: `index.build_owner_repo(env) -> Optional[OwnerMembershipRepository]` (None when `GLACIAL_OWNER_EMAIL` unset); `index.app` built with that repo.

- [ ] **Step 1: Write the failing test**

```python
# services/api/tests/test_index_wiring.py
import index

def test_build_owner_repo_from_env():
    r = index.build_owner_repo({
        "GLACIAL_OWNER_EMAIL": "op@example.com",
        "GLACIAL_OWNER_ACCOUNTS": "account01, account02",
    })
    assert r is not None
    assert r.accounts_for_tenant("operator") == ["account01", "account02"]
    assert r.memberships_for("x", email="op@example.com")[0].tenant_id == "operator"

def test_build_owner_repo_none_without_email():
    assert index.build_owner_repo({}) is None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_index_wiring.py -q`
Expected: FAIL (`AttributeError: module 'index' has no attribute 'build_owner_repo'`).

- [ ] **Step 3: Implement the wiring**

Replace `services/api/index.py` body (keep the module docstring) with:

```python
from __future__ import annotations

import os
from typing import Mapping, Optional

from glacial_api.app import create_app
from glacial_api.repo import OwnerMembershipRepository


def build_owner_repo(env: Mapping[str, str]) -> Optional[OwnerMembershipRepository]:
    """Build the single-operator membership repo from env, or None when unconfigured."""
    email = env.get("GLACIAL_OWNER_EMAIL", "").strip()
    if not email:
        return None
    tenant = (env.get("GLACIAL_OWNER_TENANT_ID", "operator") or "operator").strip()
    accounts = [a.strip() for a in env.get("GLACIAL_OWNER_ACCOUNTS", "account01,account02").split(",") if a.strip()]
    return OwnerMembershipRepository(owner_email=email, tenant_id=tenant, accounts=accounts)


# Module-level ASGI app the server loads. Gateway URL + owner env come from the environment.
app = create_app(repo=build_owner_repo(os.environ))
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest tests/test_index_wiring.py -q`
Expected: PASS (2 passed).

- [ ] **Step 5: Run the full backend suite (regression gate)**

Run: `cd /Users/blkpvnthr/GLACIAL/services/api && python -m pytest -q`
Expected: PASS (all existing + new tests green).

- [ ] **Step 6: Commit**

```bash
cd /Users/blkpvnthr/GLACIAL && git add services/api/index.py services/api/tests/test_index_wiring.py
git commit -m "feat(backend): wire OwnerMembershipRepository into production entrypoint"
```

---

### Task 8: Deploy — gateway multi-issuer (with rollback)

**Files:**
- Remote: `cengine:/home/ubuntu/cengine-gateway/opsgateway/{auth.py,config.py}`, `cengine:/etc/cengine/gateway.env`

**Interfaces:**
- Consumes: Tasks 1–2 (committed gateway code).

- [ ] **Step 1: Back up the live gateway code + env**

Run:
```bash
ssh cengine 'sudo cp -a /home/ubuntu/cengine-gateway/opsgateway/auth.py /home/ubuntu/cengine-gateway/opsgateway/auth.py.bak.$(date -u +%Y%m%dT%H%M%SZ); sudo cp -a /home/ubuntu/cengine-gateway/opsgateway/config.py /home/ubuntu/cengine-gateway/opsgateway/config.py.bak.$(date -u +%Y%m%dT%H%M%SZ); sudo cp -a /etc/cengine/gateway.env /etc/cengine/gateway.env.bak.$(date -u +%Y%m%dT%H%M%SZ); echo BACKED_UP'
```
Expected: `BACKED_UP`.

- [ ] **Step 2: Add the GLACIAL identity project + owner email to the gateway env**

Append to `cengine:/etc/cengine/gateway.env` (idempotent — check first):
```bash
ssh cengine 'sudo bash -c "grep -q CENGINE_GATEWAY_SUPABASE_URL_2 /etc/cengine/gateway.env || cat >> /etc/cengine/gateway.env <<EOF
CENGINE_GATEWAY_SUPABASE_URL_2=https://fyxvenngmjtldqrsjmai.supabase.co
CENGINE_GATEWAY_SUPABASE_ANON_KEY_2=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ5eHZlbm5nbWp0bGRxcnNqbWFpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyMjA3MDYsImV4cCI6MjExMjc5NjcwNn0.kJ4f0mZQNncTW9CYk3As6nIYNj28hM4cJPRzyKRIovQ
EOF
echo ENV_SET"'
```
**Owner email:** confirm which email the operator will sign up with on GLACIAL. If it is NOT already in `CENGINE_GATEWAY_OWNER_EMAILS`, append it (comma-separated) to that line in `/etc/cengine/gateway.env`. (The existing single owner email is for the aibxl dashboard; reuse the SAME email on GLACIAL and no change is needed.)

- [ ] **Step 3: rsync the gateway code change to the box**

Run (from the C-Engine repo):
```bash
cd /Users/blkpvnthr/C-engine && rsync -az opsgateway/auth.py opsgateway/config.py cengine:/home/ubuntu/cengine-gateway/opsgateway/
```
Expected: no errors.

- [ ] **Step 4: Restart + verify (dashboard unchanged, GLACIAL accepted, unauth still 401)**

Run:
```bash
ssh cengine 'sudo systemctl restart cengine-gateway && sleep 2 && systemctl is-active cengine-gateway && curl -s -o /dev/null -w "gateway /health %{http_code}\n" --max-time 6 http://127.0.0.1:8793/health && curl -s -o /dev/null -w "unauth portfolio %{http_code} (want 401)\n" --max-time 6 http://127.0.0.1:8793/api/trading/account01/portfolio'
# From the Mac: the existing dashboard must still work with an aibxl token.
curl -s -o /dev/null -w "api.glacial.cool/health %{http_code}\n" --max-time 8 https://api.glacial.cool/health
```
Expected: `active`; `/health 200`; `unauth portfolio 401`; `api.glacial.cool/health 200`.
**Manual confirmation:** open `https://api.glacial.cool` dashboard in a browser → still authenticates (aibxl path unchanged). The GLACIAL-token acceptance is verified end-to-end in Task 10.

- [ ] **Step 5: Rollback procedure (only if a regression appears)**

If the dashboard breaks or `/health` is not `active`/`200`:
```bash
ssh cengine 'sudo cp -a /home/ubuntu/cengine-gateway/opsgateway/auth.py.bak.* /home/ubuntu/cengine-gateway/opsgateway/auth.py; sudo cp -a /home/ubuntu/cengine-gateway/opsgateway/config.py.bak.* /home/ubuntu/cengine-gateway/opsgateway/config.py; sudo systemctl restart cengine-gateway'
```
Then stop and investigate before continuing.

---

### Task 9: Deploy — backend (gateway URL + owner env)

**Files:**
- Remote: `cengine:/opt/glacial/src` (backend source), `cengine:/etc/glacial/glacial-api.env`

**Interfaces:**
- Consumes: Tasks 3–7 (committed backend code), Task 8 (gateway accepts GLACIAL tokens).

- [ ] **Step 1: Push backend code + refresh the box checkout**

Run:
```bash
cd /Users/blkpvnthr/GLACIAL && git push origin main
ssh cengine 'cd /home/ubuntu/GLACIAL && git fetch origin main && git checkout -B main FETCH_HEAD && git rev-parse --short HEAD'
```
Expected: the new HEAD short-sha.

- [ ] **Step 2: Add gateway URL + owner env to the backend env**

Run (idempotent):
```bash
ssh cengine 'sudo bash -c "grep -q GLACIAL_CENGINE_GATEWAY_URL /etc/glacial/glacial-api.env || cat >> /etc/glacial/glacial-api.env <<EOF
GLACIAL_CENGINE_GATEWAY_URL=http://127.0.0.1:8793
GLACIAL_OWNER_EMAIL=<the email you sign up with on GLACIAL>
GLACIAL_OWNER_TENANT_ID=operator
GLACIAL_OWNER_ACCOUNTS=account01,account02
EOF
echo ENV_SET"'
```
Replace `<the email…>` with the actual owner email (same as Task 8 Step 2).

- [ ] **Step 3: Reinstall the backend + restart**

Run:
```bash
ssh cengine 'sudo rm -rf /opt/glacial/src && sudo install -d -o glacial -g glacial /opt/glacial/src && sudo cp -a /home/ubuntu/GLACIAL/services/api/. /opt/glacial/src/ && sudo chown -R glacial:glacial /opt/glacial/src && sudo -u glacial /opt/glacial/venv/bin/pip -q install /opt/glacial/src && sudo systemctl restart glacial-observatory-api && sleep 2 && systemctl is-active glacial-observatory-api && curl -s --max-time 5 http://127.0.0.1:8080/ready'
```
Expected: `active`; `/ready` → `{"ready":true,"auth_configured":true,"read_only":true}`.

- [ ] **Step 4: Confirm unauth trading read still rejected**

Run:
```bash
ssh cengine 'curl -s -o /dev/null -w "unauth backend portfolio %{http_code} (want 401)\n" --max-time 6 http://127.0.0.1:8080/api/trading/account01/portfolio'
```
Expected: `401`.

---

### Task 10: nginx `/ws/trading/` + end-to-end verification

**Files:**
- Remote: `cengine:/etc/nginx/sites-available/observatory`
- Modify (repo mirror): `/Users/blkpvnthr/GLACIAL/deploy/observatory/nginx-observatory.conf` (document the `/ws/trading/` block)

**Interfaces:**
- Consumes: Tasks 8–9 (gateway + backend live).

- [ ] **Step 1: Add the `/ws/trading/` location to the glacial.cool vhost**

On the box, edit `/etc/nginx/sites-available/observatory` and add INSIDE the `server { … server_name glacial.cool www.glacial.cool; … }` block (the HTTPS one certbot created), before `location /`:

```nginx
    # Live Engine Terminal — proxy the WebSocket straight to the gateway (loopback). The gateway's
    # own _ws_authorize verifies the GLACIAL token (multi-issuer). Not a backend route.
    location /ws/trading/ {
        proxy_pass http://127.0.0.1:8793;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
```

- [ ] **Step 2: Test + reload nginx**

Run:
```bash
ssh cengine 'sudo nginx -t && sudo systemctl reload nginx && echo RELOADED'
```
Expected: `nginx … test is successful` + `RELOADED`.

- [ ] **Step 3: End-to-end — operator login path (manual + scripted)**

Sign up / log in on `https://glacial.cool` with the owner email, open the browser devtools, copy the Supabase `access_token` from the session, then:
```bash
TOK='<paste GLACIAL access_token>'
echo -n "authed portfolio: "; curl -s -o /dev/null -w "%{http_code}\n" --max-time 10 -H "Authorization: Bearer $TOK" https://glacial.cool/api/trading/account01/portfolio
echo -n "authed accounts:  "; curl -s --max-time 10 -H "Authorization: Bearer $TOK" https://glacial.cool/api/trading/accounts | head -c 200; echo
echo -n "authed clock:     "; curl -s -o /dev/null -w "%{http_code}\n" --max-time 10 -H "Authorization: Bearer $TOK" https://glacial.cool/api/trading/clock
```
Expected: portfolio `200` with real data; accounts lists `account01`/`account02`; clock `200`.
**Browser:** Overview/Positions/Orders populate and the **Engine Terminal** streams live log lines (WS `wss://glacial.cool/ws/trading/account01/terminal`).

- [ ] **Step 4: Safety + non-regression checks**

Run:
```bash
# writes still disabled (expect 403/405/writedisabled, NEVER 200)
TOK='<paste token>'; curl -s -o /dev/null -w "live order POST %{http_code} (want 4xx)\n" --max-time 8 -X POST -H "Authorization: Bearer $TOK" https://glacial.cool/api/trading/account01/live/orders
ssh cengine 'echo -n "ATLAS loopback-only: "; ss -ltn | grep -qE "0.0.0.0:8099|:::8099" && echo "PUBLIC (BAD)" || echo ok; echo -n "trading runtime: "; ps -eo comm,%cpu --sort=-%cpu | grep -m1 python; echo -n "gateway active: "; systemctl is-active cengine-gateway; echo -n "backend active: "; systemctl is-active glacial-observatory-api'
curl -s -o /dev/null -w "dashboard api.glacial.cool/health %{http_code}\n" --max-time 8 https://api.glacial.cool/health
```
Expected: live order POST `4xx`; ATLAS loopback `ok`; trading runtime active; both services `active`; dashboard `200`.

- [ ] **Step 5: Mirror the nginx block into the repo + commit**

Add the same `/ws/trading/` block to `/Users/blkpvnthr/GLACIAL/deploy/observatory/nginx-observatory.conf` (so the deploy template matches production), then:
```bash
cd /Users/blkpvnthr/GLACIAL && git add deploy/observatory/nginx-observatory.conf && git commit -m "deploy(nginx): document /ws/trading proxy for the live terminal on glacial.cool" && git push origin main
```

---

## Verification Summary (Definition of Done)

- Gateway: all `tests/opsgateway/` green; multi-issuer matrix covered; aibxl path unchanged; dashboard works.
- Backend: full `services/api` suite green; owner repo, JWT-forward, email-membership, index wiring covered.
- Live: operator logs in on `glacial.cool` → sees account01/02 portfolio/positions/orders/runtime/market-data + live Engine Terminal.
- Safety: writes/live orders rejected; ATLAS loopback-only; trading runtime + dashboard unaffected.
