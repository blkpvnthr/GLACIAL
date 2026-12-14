# GLACIAL Trading-Data Bridge — Design (v1, single-operator)

**Date:** 2026-12-14
**Status:** Approved design → ready for implementation plan
**Goal:** A logged-in GLACIAL user (initially just the operator) sees their own
`account01`/`account02` **portfolio, positions, orders, runtime status, market data, and
live Engine Terminal** on `https://glacial.cool`, behind Supabase auth + per-account
authorization — **read-only**, with live orders/writes hard-disabled, without breaking the
existing `api.glacial.cool` trading dashboard or interfering with live trading.

---

## 1. Problem & context

`glacial.cool` serves the full GLACIAL SPA from the `glacial-observatory-api` backend
(`127.0.0.1:8080`). The trading pages call same-origin `/api/trading/*` (REST) and
`/ws/trading/{account}/terminal` (WebSocket). Three gaps block real data today:

1. **Identity split.** The C-Engine gateway (`cengine-gateway`, `127.0.0.1:8793`, the live
   data source) authenticates Supabase tokens against the **aibxl**
   project (`aibxlxndnlsqlutwuriw`), but `glacial.cool` users authenticate against the **new
   GLACIAL** project (`fyxvenngmjtldqrsjmai`). A GLACIAL token sent to the gateway → `401`.
2. **No forwarded auth.** `HttpGatewayTransport.get_json` issues a bare `GET` with no
   `Authorization` header; the gateway requires one (verified: unauth loopback → `401`).
3. **No membership repo in production.** `services/api/index.py` calls `create_app()` with no
   `repo`; without it, `current_principal` yields `memberships=()` → every `/api/trading/*`
   route returns `403`. The trading adapter (`CEngineReadOnlyAdapter`) is only built when a
   `repo` exists. Only `InMemoryMembershipRepository` exists; there is no Postgres impl.

Key enabling facts (from reading `cengine-gateway/opsgateway/auth.py`):
- The gateway authorizes by **email** and **claims**, not by project: an email in
  `CENGINE_GATEWAY_OWNER_EMAILS` → all accounts + `{READ, ADMIN}`; otherwise accounts come
  from the `app_metadata.cengine_accounts` claim (fail-closed to none).
- `_TokenVerifier` verifies a token by calling `GET {SUPABASE_URL}/auth/v1/user` with the
  bearer + anon `apikey`. `fetch_user` and the verifier are injectable. Principal derivation
  is **project-agnostic** (reads `email` + `app_metadata` from the user body).
- Owner permissions are `{READ, ADMIN}` — **not** `PAPER_ORDER`/`LIVE_ORDER`, so the gateway
  will not submit orders for the owner regardless (defense in depth).

## 2. Chosen approach — multi-issuer gateway verification (Approach A)

Teach the gateway's `_TokenVerifier` to verify a token against a **list** of Supabase
projects (aibxl first, GLACIAL second). The GLACIAL backend forwards the user's JWT. The
gateway's existing owner-email/claims authorization is reused unchanged. This is additive,
reversible, needs no long-lived service credential, and is the natural substrate for the
multi-user future (each GLACIAL user gets `cengine_accounts` claims when they connect their
own Alpaca — the `brokerage_connections` table already exists).

Rejected: a service-credential bridge (Approach B) — needs either a 1-hour-token refresh loop
or a brand-new shared-secret auth path on the live trading gateway (weaker, novel surface).

## 3. Data flow

```
Browser (GLACIAL JWT)
  │  REST: https://glacial.cool/api/trading/{account}/...
  │  WS:   wss://glacial.cool/ws/trading/{account}/terminal?access_token=<GLACIAL JWT>
  ▼
nginx (glacial.cool vhost)
  ├─ /api/   → 127.0.0.1:8080  (observatory backend)
  └─ /ws/trading/ → 127.0.0.1:8793  (gateway, WS upgrade) ── NEW location
  ▼ (REST only)
observatory backend :8080
  ├─ current_principal: verify GLACIAL JWT via GLACIAL JWKS
  ├─ OwnerMembershipRepository: email → tenant "operator" → {account01, account02}
  ├─ _authorize_account  (GLACIAL-side gate)
  └─ HttpGatewayTransport.get_json(path, token=<GLACIAL JWT>)  ── forwards Authorization
       ▼
cengine-gateway :8793
  └─ _TokenVerifier.verify → multi-issuer: aibxl /auth/v1/user (1st), GLACIAL (2nd)
     → owner-email → {READ, ADMIN}, all accounts → real engine artifacts
```

The **live Engine Terminal** WS is proxied by nginx **directly** to the gateway (no backend
relay); the gateway's own `_ws_authorize` (shared `_TokenVerifier`) authorizes the GLACIAL
token because of the multi-issuer change.

## 4. Components & changes

### 4a. Gateway — `opsgateway/auth.py` + config (additive)
- `GatewaySettings`: add an ordered list of identity projects
  `[(supabase_url, anon_key), …]`, built from existing env plus new additive env
  `CENGINE_GATEWAY_SUPABASE_URL_2` / `CENGINE_GATEWAY_SUPABASE_ANON_KEY_2` (GLACIAL). aibxl
  stays index 0 (unchanged default).
- `_TokenVerifier._fetch_user_remote(token)`: iterate projects in order. Return the first
  `200` user body. If **all** return `401/403` → raise `401`. If none accept **and** any
  project raised a network/5xx error → raise `503` (preserve "IdP outage ≠ logout"). The
  `exp` pre-check, `sha256(token)` cache, and `_build_principal` are unchanged.
- Applies to **both** REST (`build_auth_dependency`) and WS (`_ws_authorize`) because they
  share `_TokenVerifier.verify`.
- Tests: aibxl-token still resolves identically; GLACIAL owner-token resolves to full read;
  token rejected by both → `401`; one project errors + other rejects → `503`; cache behavior
  unchanged. Existing gateway tests must stay green.
- Deploy target: source in the C-Engine `opsgateway` package; deployed copy at
  `/home/ubuntu/cengine-gateway` (non-git rsync). Deploy with backup + restart + rollback
  (see §6).

### 4b. Backend — `OwnerMembershipRepository` (new, `services/api/glacial_api/repo.py`)
- Implements the existing `MembershipRepository` protocol. Env-configured:
  `GLACIAL_OWNER_EMAIL`, `GLACIAL_OWNER_TENANT_ID` (default `operator`),
  `GLACIAL_OWNER_ACCOUNTS` (default `account01,account02`).
- The `MembershipRepository` protocol's `memberships_for` gains an optional keyword:
  `memberships_for(user_id, *, email=None)` (backward compatible — `InMemoryMembershipRepository`
  ignores `email`). `OwnerMembershipRepository.memberships_for(user_id, *, email=None)` returns a
  single owner membership **iff** `email` case-insensitively equals the configured
  `GLACIAL_OWNER_EMAIL`; otherwise `[]`. `accounts_for_tenant("operator")` → the configured
  accounts. (Matching on email, not `user_id`, avoids needing the operator's Supabase `sub`
  ahead of time.)
- Explicitly a **stepping-stone**: documented `# FUTURE` note that a
  `PostgresMembershipRepository` (service-role psycopg3, like `PostgresUniverseRepository`)
  keyed on `tenant_memberships` + `tenant_accounts` + `brokerage_connections` replaces it for
  multi-user / per-user-Alpaca.

### 4c. Backend — owner resolution in `current_principal`
- `current_principal` already reads `claims.get("email")`. Change the one call site from
  `repo.memberships_for(user_id)` to `repo.memberships_for(user_id, email=claims.get("email"))`
  (the protocol change in §4b). The `OwnerMembershipRepository` matches on the configured
  `GLACIAL_OWNER_EMAIL`. Keep the `dev_allow_anon` path intact (it also gains the `email=None`
  default, a no-op).

### 4d. Backend — JWT forwarding (`adapters/cengine.py` + `app.py` + market-data router)
- **Mechanism (revised during planning):** the `CEngineReadOnlyAdapter` has ~20 methods, all
  funnelling through `transport.get_json(path)`. Threading a `token` param through every one is
  pervasive churn. Instead use a **request-scoped `ContextVar`**
  `gateway_bearer: ContextVar[Optional[str]]` (in `adapters/cengine.py`), set by a small **async**
  dependency `bind_gateway_bearer(authorization: Optional[str] = Header(None))` that stores the
  raw bearer. `HttpGatewayTransport.get_json` reads `gateway_bearer.get()` and, when present,
  attaches `Authorization: Bearer <token>` + the gateway anon `apikey` header. `FixtureGatewayTransport`
  ignores it.
- **Why async-dependency, not sync-dep / middleware:** FastAPI runs *sync* dependencies in a
  threadpool (ContextVar writes don't propagate back) and Starlette's `BaseHTTPMiddleware` runs the
  endpoint in a separate task (ContextVar writes don't propagate). An **async** dependency runs in
  the endpoint's own task, so the write is visible to the (synchronous) adapter/`httpx` call inside
  the endpoint. Verified-correct propagation path.
- **Wiring:** add `dependencies=[Depends(bind_gateway_bearer)]` to the market-data `APIRouter`, and
  `Depends(bind_gateway_bearer)` to each inline `/api/trading/*` read route. Adapter methods are
  **unchanged** (no signature churn). Testable by setting the ContextVar directly, or by testing
  `HttpGatewayTransport.get_json` with the var set/unset.

### 4e. Backend — production wiring (`services/api/index.py`)
- Construct `OwnerMembershipRepository` from env and pass to `create_app(repo=…)` so the
  trading adapter + `authz` are built. Set `GLACIAL_CENGINE_GATEWAY_URL=http://127.0.0.1:8793`
  in `/etc/glacial/glacial-api.env`. `GLACIAL_FIXTURE_MODE=0` already set.

### 4f. nginx — `glacial.cool` vhost (additive `/ws/trading/` location)
- Add a `location /ws/trading/ { proxy_pass http://127.0.0.1:8793; <WS upgrade headers>; }`
  mirroring the `glacial-api` (`api.glacial.cool`) block: `proxy_http_version 1.1`,
  `Upgrade`/`Connection $connection_upgrade`, `proxy_read_timeout 3600s`, `proxy_buffering
  off`. REST `/api/` continues to the backend. No change to `glacial-api`/`default`.

## 5. Safety invariants (unchanged / enforced)
- **Read-only.** Only `/api/trading/*` GET reads and the terminal WS are enabled. The
  backend keeps `t_live_authorize`/`t_live_order`/`t_write` as `WriteDisabled`;
  `allow_live_activation=0`, `read_only=1`. The gateway owner principal has no order
  permission; its order endpoints also stay disabled by its own env flags.
- **Two-sided account authz.** Backend `_authorize_account` (owner repo) **and** the
  gateway's `allowed_accounts` both gate every account — a GLACIAL user can only reach
  accounts the backend maps *and* the gateway authorizes.
- **Dashboard untouched.** aibxl is tried first and resolves byte-identically; the
  `glacial-api` vhost and gateway order/env flags are unchanged.
- **Trading untouched.** The gateway is a read-only observer; its restart is brief. ATLAS is
  untouched and remains loopback-only. No change to any trade.py runtime.

## 6. Deploy & rollback
- **Gateway:** back up `opsgateway/auth.py`, `opsgateway/config.py`, and the env; rsync the
  change to `/home/ubuntu/cengine-gateway`; `systemctl restart cengine-gateway`; verify
  (a) `api.glacial.cool` dashboard still authenticates with an aibxl token, (b) a GLACIAL
  owner token is now accepted, (c) unauth still `401`. On any regression, restore the backup
  + restart (seconds).
- **Backend:** copy updated source to `/opt/glacial/src`, `pip install`, add the gateway URL
  + owner env to `/etc/glacial/glacial-api.env`, `systemctl restart glacial-observatory-api`.
- **Frontend:** no change required (already calls `/api/trading` + `/ws/trading`). Rebuild
  only if any client code changes; otherwise the deployed bundle is unchanged.
- Verify live trading health (trading runtime CPU, gateway `/health`, ATLAS loopback) before
  and after each step.

## 7. Testing
- **Gateway unit:** multi-issuer resolution matrix (aibxl-ok / GLACIAL-owner-ok /
  both-reject→401 / one-errors+other-rejects→503 / cache unchanged); existing suite green.
- **Backend unit:** `OwnerMembershipRepository` (owner match / non-owner empty); JWT-forward
  (transport attaches bearer; adapter threads token); `current_principal` owner-by-email.
- **E2E (loopback on OCI):** with a real GLACIAL owner JWT →
  `GET /api/trading/account01/portfolio` → `200` real data; a non-owner JWT → `403`/empty;
  WS `…/terminal` authorizes and streams for the owner. Unauth → `401`.

## 8. Out of scope (v1)
- Multi-tenant / per-user Alpaca onboarding (future `PostgresMembershipRepository` +
  `brokerage_connections` + per-user `cengine_accounts` claims).
- Any write/order path (stays hard-disabled).
- Changing the aibxl project or the existing dashboard.

## 9. Future (noted, not built now)
- `PostgresMembershipRepository` over GLACIAL Supabase (`tenant_memberships`,
  `tenant_accounts`, `brokerage_connections`), replacing the owner repo without touching
  routes. Per-user accounts come from each user's `cengine_accounts` claim (set at Alpaca
  connect), which the gateway already honors.
