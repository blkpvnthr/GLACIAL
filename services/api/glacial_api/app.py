"""GLACIAL backend application (M1.5/M1.6).

Security posture: every account-scoped route resolves the authenticated principal from a
verified Supabase JWT, then authorizes against the principal's OWN tenant memberships
(from the DB/repo) — a client-supplied tenant id is NEVER trusted. All trading is
read-only in M1; write routes return 403 write_disabled.
"""

from __future__ import annotations

import logging
import time
import uuid
from typing import Any, Optional

from fastapi import Depends, FastAPI, Header, Path, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from . import observatory_ws
from .adapters.atlas import (
    AdmissionCaps, AtlasObservatoryAdapter, HttpAtlasTransport, OBSERVATORY_CONTRACT_VERSION,
)
from .adapters.cengine import (
    CEngineReadOnlyAdapter,
    FixtureGatewayTransport,
    HttpGatewayTransport,
    bind_gateway_bearer,
)
from .authorization import AuthorizationService, AuthzReason, Decision
from .config import Settings, load_settings
from .errors import (
    ApiError,
    CrossTenantDenied,
    EntitlementInsufficient,
    Forbidden,
    MfaRequired,
    NotFound,
    ReauthRequired,
    RoleInsufficient,
    TradingNotAuthorized,
    Unauthenticated,
    UpstreamUnavailable,
    WriteDisabled,
)
from .contracts.universe import UniverseRepository
from .observatory_store import ObservatoryStore
from .repo import MembershipRepository
from .routes.market_data import build_market_data_router
from .routes.universes import build_universe_router
from .universe_repo import InMemoryUniverseRepository, PostgresUniverseRepository
from .security.assurance import AAL, assurance_from_claims
from .security.jwt_verify import JwtError, JwtVerifier
from .security.principal import Principal

# AuthzReason → typed API error (all 403; 401 is reserved for authentication).
_DENY_ERROR = {
    AuthzReason.CROSS_TENANT_DENIED: CrossTenantDenied,
    AuthzReason.ROLE_INSUFFICIENT: RoleInsufficient,
    AuthzReason.ENTITLEMENT_INSUFFICIENT: EntitlementInsufficient,
    AuthzReason.TRADING_NOT_AUTHORIZED: TradingNotAuthorized,
    AuthzReason.MFA_REQUIRED: MfaRequired,
    AuthzReason.REAUTH_REQUIRED: ReauthRequired,
}


def _raise_on_deny(decision: Decision) -> None:
    """Map a denied authorization Decision to its typed 403 error (fail-closed default)."""
    if decision.allowed:
        return
    err = _DENY_ERROR.get(decision.reason, Forbidden)
    raise err(decision.detail or decision.reason.value)

_audit = logging.getLogger("glacial.audit")


def _build_verifier(settings: Settings) -> Optional[JwtVerifier]:
    if settings.supabase_hs256_secret:
        return JwtVerifier(issuer=settings.supabase_issuer, audience=settings.supabase_audience,
                           hs256_secret=settings.supabase_hs256_secret)
    if settings.supabase_jwks_url:
        return JwtVerifier(issuer=settings.supabase_issuer, audience=settings.supabase_audience,
                           jwks_url=settings.supabase_jwks_url)
    return None


def create_app(
    settings: Optional[Settings] = None,
    *,
    repo: Optional[MembershipRepository] = None,
    verifier: Optional[JwtVerifier] = None,
    adapter: Optional[CEngineReadOnlyAdapter] = None,
    atlas: Optional[AtlasObservatoryAdapter] = None,
    observatory_store: Optional[ObservatoryStore] = None,
    universe_repo: Optional[UniverseRepository] = None,
) -> FastAPI:
    settings = settings or load_settings()
    verifier = verifier or _build_verifier(settings)
    if adapter is None and repo is not None:
        transport = (FixtureGatewayTransport({}) if settings.fixture_mode or not settings.cengine_gateway_base_url
                     else HttpGatewayTransport(settings.cengine_gateway_base_url))
        adapter = CEngineReadOnlyAdapter(transport, repo)
    # ATLAS observatory proxy: the token lives server-side only. In fixture mode we leave it
    # unset (routes return the honest 'unavailable' envelope); otherwise bind the live
    # HTTP transport from settings. A caller-injected adapter (tests) always wins.
    if atlas is None and not settings.fixture_mode:
        atlas = AtlasObservatoryAdapter(
            HttpAtlasTransport(settings.atlas_base_url, settings.atlas_api_token),
            admission=AdmissionCaps(
                max_qubits=settings.obs_max_qubits,
                record_layers_max_qubits=settings.obs_record_layers_max_qubits,
                max_shots=settings.obs_max_shots,
                max_stream_pacing_ms=settings.obs_max_stream_pacing_ms,
            ),
        )
    # Durable, owner-scoped saved-experiment store. A caller-injected store (tests) always wins;
    # otherwise it is built from settings (default ./state/observatory.sqlite). This is GLACIAL's
    # own persistence — ATLAS remains the authoritative COMPUTE engine.
    if observatory_store is None:
        observatory_store = ObservatoryStore(settings.observatory_db_path)

    # M7.3 trading-universe persistence (Supabase, service role). A caller-injected repo (tests)
    # always wins; otherwise use Postgres when a DSN is configured, else fall back to the in-memory
    # repo so the app boots WITHOUT a live database (directive: do not require a live DB to boot).
    if universe_repo is None:
        if settings.universe_db_dsn:
            universe_repo = PostgresUniverseRepository(settings.universe_db_dsn)
        else:
            universe_repo = InMemoryUniverseRepository()

    # Centralized authorization boundary (directive §6/§8). Deterministic; routes inject now().
    authz = (AuthorizationService(repo, reauth_max_age_seconds=settings.reauth_max_age_seconds)
             if repo is not None else None)

    app = FastAPI(title="GLACIAL API", version="0.1.0", docs_url=None, redoc_url=None)
    app.state.settings = settings
    app.state.authz = authz

    if settings.allowed_origins:
        app.add_middleware(
            CORSMiddleware, allow_origins=list(settings.allowed_origins),
            allow_credentials=True, allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type", "X-Correlation-ID"],
        )

    # ---- correlation id + audit middleware -----------------------------------
    @app.middleware("http")
    async def _correlate(request: Request, call_next):
        cid = request.headers.get("X-Correlation-ID") or uuid.uuid4().hex
        request.state.correlation_id = cid
        response = await call_next(request)
        response.headers["X-Correlation-ID"] = cid
        return response

    # ---- error handlers ------------------------------------------------------
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError):
        cid = getattr(request.state, "correlation_id", "")
        _audit.warning("api_error code=%s status=%s cid=%s path=%s", exc.code, exc.status, cid, request.url.path)
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "detail": exc.message, "correlation_id": cid})

    # ---- auth dependency -----------------------------------------------------
    def current_principal(authorization: Optional[str] = Header(default=None)) -> Principal:
        if settings.dev_allow_anon:
            memberships = tuple(repo.memberships_for("dev-anon")) if repo else ()
            return Principal(user_id="dev-anon", email=None, memberships=memberships)
        if verifier is None:
            raise ApiError("auth not configured", status=503, code="auth_unconfigured")
        if not authorization or not authorization.lower().startswith("bearer "):
            raise Unauthenticated("missing bearer token")
        token = authorization.split(" ", 1)[1].strip()
        try:
            claims = verifier.verify(token)
        except JwtError as exc:
            raise Unauthenticated(str(exc)) from exc
        user_id = claims.get("sub")
        if not user_id:
            raise Unauthenticated("token has no subject")
        memberships = tuple(repo.memberships_for(user_id, email=claims.get("email"))) if repo else ()
        # Assurance (AAL/recent-auth/session) is derived ONLY from the verified claims.
        return Principal(user_id=user_id, email=claims.get("email"), memberships=memberships,
                         assurance=assurance_from_claims(claims))

    def _enforce_session_assurance(principal: Principal) -> None:
        # A user with an ACTIVE live-trading authorization must present AAL2 for ANY protected
        # tenant route, not only live writes (directive §6, defense in depth). Users without a
        # live authorization are unaffected — session_assurance returns ALLOW for them.
        if authz is not None:
            _raise_on_deny(authz.session_assurance(principal))

    def require_tenant(
        tenant_id: str = Path(..., min_length=1),
        principal: Principal = Depends(current_principal),
    ) -> tuple[str, Principal]:
        # Never trust the path tenant id without verifying membership of the AUTHENTICATED user.
        if not principal.may_access_tenant(tenant_id):
            raise CrossTenantDenied(f"not a member of tenant {tenant_id!r}")
        _enforce_session_assurance(principal)
        return tenant_id, principal

    # ---- routes --------------------------------------------------------------
    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {"status": "ok", "service": "glacial-api", "version": "0.1.0"}

    @app.get("/ready")
    async def ready() -> dict[str, Any]:
        return {"ready": True, "auth_configured": settings.auth_configured, "read_only": settings.read_only}

    @app.get("/api/me")
    async def me(principal: Principal = Depends(current_principal)) -> dict[str, Any]:
        # The frontend uses this post-login to decide step-up (mfa_required), onboarding
        # routing, and entitlement-gated UI. Authorization itself is ALWAYS re-checked
        # server-side per operation — these values are for UX, never the security boundary.
        requires_mfa = bool(authz.requires_mfa(principal)) if authz else False
        tenants = []
        for m in principal.memberships:
            ent = repo.entitlement_for(m.tenant_id) if repo else None
            ob = repo.onboarding_for(principal.user_id, m.tenant_id) if repo else None
            tenants.append({
                "tenant_id": m.tenant_id,
                "role": m.role.value,
                "entitlement": ({"plan": ent.plan, "status": ent.status,
                                 "live_trading_capable": ent.live_trading_capable} if ent else None),
                "onboarding": ({"status": ob.status, "current_step": ob.current_step,
                                "last_completed_step": ob.last_completed_step} if ob else None),
            })
        return {
            "user_id": principal.user_id,
            "email": principal.email,
            "assurance": {
                "aal": principal.aal.value,
                "mfa_required": requires_mfa,
                "mfa_satisfied": principal.assurance.satisfies(AAL.AAL2),
            },
            "tenants": tenants,
        }

    @app.get("/api/tenants/{tenant_id}/accounts")
    async def accounts(ctx: tuple = Depends(require_tenant)) -> dict[str, Any]:
        tenant_id, _ = ctx
        return {"tenant_id": tenant_id, "accounts": adapter.accounts(tenant_id) if adapter else []}

    @app.get("/api/tenants/{tenant_id}/accounts/{account}/portfolio")
    async def portfolio(account: str, ctx: tuple = Depends(require_tenant)) -> Any:
        tenant_id, _ = ctx
        return adapter.portfolio(tenant_id, account)

    @app.get("/api/tenants/{tenant_id}/accounts/{account}/positions")
    async def positions(account: str, ctx: tuple = Depends(require_tenant)) -> Any:
        tenant_id, _ = ctx
        return adapter.positions(tenant_id, account)

    @app.get("/api/tenants/{tenant_id}/accounts/{account}/orders")
    async def orders(account: str, ctx: tuple = Depends(require_tenant)) -> Any:
        tenant_id, _ = ctx
        return adapter.orders(tenant_id, account)

    # ---- write routes: explicitly DISABLED in M1 -----------------------------
    @app.post("/api/tenants/{tenant_id}/accounts/{account}/orders")
    async def submit_order(account: str, ctx: tuple = Depends(require_tenant)) -> Any:
        raise WriteDisabled("order submission is disabled in the M1 foundation (read-only)")

    @app.post("/api/tenants/{tenant_id}/accounts/{account}/orders/{order_id}/cancel")
    async def cancel_order(account: str, order_id: str, ctx: tuple = Depends(require_tenant)) -> Any:
        raise WriteDisabled("order cancellation is disabled in the M1 foundation (read-only)")

    # ─────────── M2.2 convergence: tenant-scoped /api/trading surface ───────────
    # The browser talks ONLY to this authenticated backend (never the gateway directly).
    # Tenant is resolved from X-Tenant-Id (validated against membership) or the sole tenant.
    def current_tenant(
        x_tenant_id: Optional[str] = Header(default=None),
        principal: Principal = Depends(current_principal),
    ) -> tuple[str, Principal]:
        if x_tenant_id:
            if not principal.may_access_tenant(x_tenant_id):
                raise CrossTenantDenied(f"not a member of tenant {x_tenant_id!r}")
            tenant = x_tenant_id
        elif len(principal.memberships) == 1:
            tenant = principal.memberships[0].tenant_id
        else:
            raise Forbidden("ambiguous tenant; supply X-Tenant-Id")
        _enforce_session_assurance(principal)
        return tenant, principal

    def _unavailable(account: str, detail: str) -> dict:
        return {"account": account, "state": "unavailable", "as_of_ns": None,
                "source": "glacial-backend", "detail": detail, "data": None}

    def _authorize_account(tenant_id: str, account: str) -> None:
        allowed = repo.accounts_for_tenant(tenant_id) if repo else []
        if account not in allowed:
            raise CrossTenantDenied(f"account {account!r} is not owned by this tenant")

    @app.get("/api/trading/accounts")
    async def trading_accounts(ctx: tuple = Depends(current_tenant),
                               _b: None = Depends(bind_gateway_bearer)) -> dict[str, Any]:
        tenant_id, _ = ctx
        accounts = []
        for a in (repo.accounts_for_tenant(tenant_id) if repo else []):
            running = False
            try:
                env = adapter.runtime_status(tenant_id, a) if adapter else {}
                running = bool((env.get("data") or {}).get("running")) if isinstance(env, dict) else False
            except Exception:  # noqa: BLE001
                running = False
            accounts.append({"account": a, "environment": "paper", "configured": True,
                             "engine_running": running, "broker_connected": running,
                             "masked_account_number": None, "label": f"{a} · PAPER"})
        return {"accounts": accounts}

    def _adapter_read(method: str, tenant_id: str, account: str) -> Any:
        _authorize_account(tenant_id, account)
        if adapter is None:
            return _unavailable(account, "trading backend not configured")
        try:
            return getattr(adapter, method)(tenant_id, account)
        except Exception as exc:  # noqa: BLE001 — honest unavailable, never fabricated
            return _unavailable(account, f"upstream unavailable: {type(exc).__name__}")

    @app.get("/api/trading/{account}/portfolio")
    async def t_portfolio(account: str, ctx: tuple = Depends(current_tenant),
                          _b: None = Depends(bind_gateway_bearer)) -> Any:
        return _adapter_read("portfolio", ctx[0], account)

    @app.get("/api/trading/{account}/positions")
    async def t_positions(account: str, ctx: tuple = Depends(current_tenant),
                          _b: None = Depends(bind_gateway_bearer)) -> Any:
        return _adapter_read("positions", ctx[0], account)

    @app.get("/api/trading/{account}/orders")
    async def t_orders(account: str, ctx: tuple = Depends(current_tenant),
                       _b: None = Depends(bind_gateway_bearer)) -> Any:
        return _adapter_read("orders", ctx[0], account)

    @app.get("/api/trading/{account}/runtime/status")
    async def t_status(account: str, ctx: tuple = Depends(current_tenant),
                       _b: None = Depends(bind_gateway_bearer)) -> Any:
        return _adapter_read("runtime_status", ctx[0], account)

    # M2.8 account-scoped telemetry (SSE). Every subscription is authenticated + tenant/account
    # authorized; every event carries explicit account+tenant ownership; fixture events are
    # labeled test_data so they can never be mistaken for operational telemetry.
    @app.get("/api/trading/{account}/events")
    async def t_events(account: str, ctx: tuple = Depends(current_tenant),
                       _b: None = Depends(bind_gateway_bearer)) -> Any:
        tenant_id, _ = ctx
        _authorize_account(tenant_id, account)  # cross-tenant/unauthorized → 403 before streaming

        async def gen():
            import json
            for seq in range(3):
                evt = {"type": "telemetry", "account": account, "tenant_id": tenant_id, "seq": seq,
                       "source": "glacial-backend", "test_data": True,
                       "payload": {"kind": "runtime_health", "ok": True}}
                yield f"data: {json.dumps(evt)}\n\n"

        return StreamingResponse(gen(), media_type="text/event-stream")

    # M7.2 read-only market-data proxy routes. Declared BEFORE the catch-all so explicit
    # market-data paths (clock/snapshots/bars/catalog/movers/scanner/screen/quote/assets/
    # universe/active/watchlist/portfolio history/feeds) are matched instead of falling
    # through to 'unavailable'. Market data is READ — the M1 write rail does not gate it.
    app.include_router(build_market_data_router(
        adapter=adapter, current_tenant=current_tenant,
        authorize_account=_authorize_account, unavailable=_unavailable))

    # M7.3 trading-universe persistence routes (/api/universes/*). These are WRITES to GLACIAL's
    # OWN user data (Supabase), like user preferences — NOT trading order flow — so they are
    # governed by neither the M1 `read_only` write rail nor the M0 live-trading boundary. Tenant
    # plan is resolved server-side from the membership repo so the repository enforces the count
    # limit against the correct allowance. Declared before the /api/trading catch-all.
    def _plan_for_tenant(tenant_id: str) -> Optional[str]:
        ent = repo.entitlement_for(tenant_id) if repo else None
        return ent.plan if ent else None

    app.include_router(build_universe_router(
        universe_repo=universe_repo, current_tenant=current_tenant, plan_for=_plan_for_tenant))

    # Remaining read surfaces have no M2 backend yet → honest 'unavailable' (never fabricated).
    @app.get("/api/trading/{account}/{sub:path}")
    async def t_other(account: str, sub: str, ctx: tuple = Depends(current_tenant),
                      _b: None = Depends(bind_gateway_bearer)) -> Any:
        _authorize_account(ctx[0], account)
        return _unavailable(account, f"'{sub}' not available in the M2 read-only foundation")

    # ───────────── M0: live-trading operations — the enforced authorization boundary ──────────
    # Live trading is NOT activated in M0 (directive §7). These endpoints EXIST so the backend
    # can DEMONSTRABLY reject unauthorized live operations with precise, independent reasons
    # (mfa_required / trading_not_authorized / entitlement_insufficient / role_insufficient /
    # reauth_required / cross_tenant_denied). Declared BEFORE the write catch-all so the
    # specific paths match first.
    def _require_authz() -> AuthorizationService:
        if authz is None:
            raise ApiError("authorization not configured", status=503, code="authz_unconfigured")
        return authz

    @app.post("/api/trading/{account}/live/authorize")
    async def t_live_authorize(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        tenant_id, principal = ctx
        _authorize_account(tenant_id, account)
        decision = _require_authz().authorize_enable_live_trading(
            principal, tenant_id, account, now=int(time.time()))
        _raise_on_deny(decision)  # 403 + precise reason if any gate fails
        # Every identity/role/entitlement/assurance/reauth gate passed. Activation itself is
        # disabled in M0 — NEVER flip the live bit here (directive §7).
        if not settings.allow_live_activation:
            return {"account": account, "status": "prerequisites_satisfied", "activated": False,
                    "detail": "live-trading activation is disabled in M0 (directive §7)"}
        raise WriteDisabled("live activation path is not implemented in M0")

    @app.post("/api/trading/{account}/live/orders")
    async def t_live_order(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        tenant_id, principal = ctx
        _authorize_account(tenant_id, account)
        decision = _require_authz().authorize_live_operation(
            principal, tenant_id, account, now=int(time.time()), require_recent_reauth=True)
        _raise_on_deny(decision)  # in M0 no account is authorized → 403 (never reaches submission)
        raise WriteDisabled("live order submission is disabled in M0 (directive §7)")

    # Writes: disabled everywhere in M2 (read-only).
    @app.post("/api/trading/{account}/{sub:path}")
    async def t_write(account: str, sub: str, ctx: tuple = Depends(current_tenant)) -> Any:
        raise WriteDisabled("all trading writes are disabled in M2 (read-only)")

    # ─────────── ATLAS Quantum-Observatory proxy (read-only, $0 simulation) ───────────
    # The browser drives quantum experiments and reads results ONLY through this backend —
    # it never holds the ATLAS base URL or bearer token. These are compute routes (not
    # account-scoped), so they authenticate the principal but do NOT resolve a tenant.
    # On upstream failure we return the honest 'unavailable' envelope (mirrors the trading
    # surface) rather than a 500; malformed/budgeted requests are rejected as typed 400s.
    def _obs_unavailable(detail: str) -> dict:
        return {"state": "unavailable", "as_of_ns": None,
                "source": "glacial-backend", "detail": detail, "data": None}

    def _observatory(call) -> Any:
        if atlas is None:
            return _obs_unavailable("observatory backend not configured")
        try:
            return call(atlas)
        except UpstreamUnavailable as exc:  # honest unavailable, never fabricated
            return _obs_unavailable(str(exc))
        # InvalidRequest (forbidden/budgeted/malformed) is NOT caught here → typed 400.

    @app.get("/api/observatory/capabilities")
    async def obs_capabilities(principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.capabilities())

    @app.post("/api/observatory/experiments")
    async def obs_submit(body: dict[str, Any], principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.submit_experiment(body))

    # ── Mathematical optimization (CP6): discover ATLAS capabilities + submit a user problem ──
    # Optimization runs (QUBO/Ising/feature-selection/continuous/multi-objective/registered) go
    # through the SAME run/WS/persistence path as experiments — only the submit + capability
    # discovery differ. Capabilities are discovered from ATLAS (never hardcoded in the browser).
    @app.get("/api/observatory/optimize/capabilities")
    async def obs_optimize_capabilities(principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.optimize_capabilities())

    @app.post("/api/observatory/optimize")
    async def obs_optimize(body: dict[str, Any], principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.submit_optimization(body))

    @app.get("/api/observatory/runs")
    async def obs_list_runs(limit: Optional[int] = None,
                            principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.list_runs(limit))

    @app.get("/api/observatory/runs/{run_id}")
    async def obs_get_run(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.get_run(run_id))

    @app.post("/api/observatory/runs/{run_id}/cancel")
    async def obs_cancel(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.cancel(run_id))

    @app.post("/api/observatory/ws-ticket")
    async def obs_ws_ticket(principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.ws_ticket())

    @app.get("/api/observatory/telemetry")
    async def obs_telemetry(principal: Principal = Depends(current_principal)) -> Any:
        return _observatory(lambda a: a.telemetry())

    # Versioned API compatibility (CP7): the client compares its contract version against this to
    # detect a mismatch. The ATLAS optimize-contract is read live (honest 'unavailable' if down).
    @app.get("/api/observatory/version")
    async def obs_version(principal: Principal = Depends(current_principal)) -> Any:
        atlas_contract = None
        atlas_reachable = False
        if atlas is not None:
            try:
                caps = atlas.optimize_capabilities()
                atlas_contract = caps.get("contract") if isinstance(caps, dict) else None
                atlas_reachable = True
            except UpstreamUnavailable:
                atlas_reachable = False
        return {
            "observatory_contract": OBSERVATORY_CONTRACT_VERSION,
            "atlas_optimize_contract": atlas_contract,  # e.g. "atlas.optimize.v1" (live) or null
            "atlas_reachable": atlas_reachable,
            "admission": {
                "max_qubits": settings.obs_max_qubits,
                "record_layers_max_qubits": settings.obs_record_layers_max_qubits,
                "max_shots": settings.obs_max_shots,
                "max_stream_pacing_ms": settings.obs_max_stream_pacing_ms,
            },
        }

    # Deep readiness probe (CP7): unlike the shallow /ready, this probes BOTH dependencies the
    # Observatory actually needs — ATLAS reachability and the persistence store — so an orchestrator
    # can gate traffic. Returns 503 until both are ready. Authenticated (no dependency internals leak
    # to anonymous callers).
    @app.get("/api/observatory/ready")
    async def obs_ready(principal: Principal = Depends(current_principal)) -> Any:
        atlas_ok = False
        if atlas is not None:
            try:
                atlas.telemetry()  # cheap, read-only
                atlas_ok = True
            except UpstreamUnavailable:
                atlas_ok = False
        store_ok = False
        if observatory_store is not None:
            try:
                observatory_store.list(principal.user_id, limit=1)  # exercises a read on the store
                store_ok = True
            except Exception:  # noqa: BLE001 — a failing store is 'not ready', never a 500
                store_ok = False
        ready = atlas_ok and store_ok
        body = {"ready": ready, "atlas": atlas_ok, "store": store_ok,
                "contract": OBSERVATORY_CONTRACT_VERSION}
        return body if ready else JSONResponse(body, status_code=503)

    # ─────────── Durable, owner-scoped saved experiments (replay survives ATLAS restart) ───────────
    # ATLAS's run store is in-memory; GLACIAL persists the authoritative RunRecord a user chose to
    # keep so it survives a browser reload AND an ATLAS restart. EVERY route is owner-scoped —
    # owner == principal.user_id — so a caller can only ever touch its OWN saved runs. The backend
    # FETCHES the record from ATLAS itself on save (never trusting a client-supplied body).
    # Replay/export read ONLY from this store and never touch ATLAS; rerun is the only path back to
    # ATLAS and goes through the zero-cost sanitizing adapter.
    def _store_unavailable() -> dict:
        return _obs_unavailable("saved-experiment store not configured")

    @app.post("/api/observatory/experiments/{run_id}/save")
    async def obs_save(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            return _store_unavailable()
        if atlas is None:
            return _obs_unavailable("observatory backend not configured")
        try:
            record = atlas.get_run(run_id)  # fetched from ATLAS — NOT a client-supplied body
        except UpstreamUnavailable as exc:
            return _obs_unavailable(str(exc))
        if not isinstance(record, dict) or not record.get("run_id"):
            return _obs_unavailable(f"run {run_id!r} is unknown to ATLAS or malformed")
        return observatory_store.save(principal.user_id, record)

    @app.get("/api/observatory/saved")
    async def obs_saved_list(q: Optional[str] = None, limit: int = 100,
                             principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            return _store_unavailable()
        return observatory_store.list(principal.user_id, q=q, limit=limit)

    @app.get("/api/observatory/saved/{run_id}")
    async def obs_saved_get(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            return _store_unavailable()
        rec = observatory_store.get(principal.user_id, run_id)
        if rec is None:  # not owned / missing — never serve another user's saved run
            raise NotFound(f"no saved experiment {run_id!r}")
        return rec

    @app.get("/api/observatory/saved/{run_id}/export")
    async def obs_saved_export(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            raise NotFound("saved-experiment store not configured")
        rec = observatory_store.get(principal.user_id, run_id)
        if rec is None:
            raise NotFound(f"no saved experiment {run_id!r}")
        safe = "".join(c for c in run_id if c.isalnum() or c in ("-", "_")) or "run"
        return JSONResponse(
            rec, headers={"Content-Disposition": f'attachment; filename="{safe}.json"'}
        )

    @app.get("/api/observatory/saved/{run_id}/integrity")
    async def obs_saved_integrity(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            raise NotFound("saved-experiment store not configured")
        result = observatory_store.verify_integrity(principal.user_id, run_id)
        if result is None:
            raise NotFound(f"no saved experiment {run_id!r}")
        return result

    @app.post("/api/observatory/saved/{run_id}/rerun")
    async def obs_saved_rerun(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        # Re-submit the STORED request to ATLAS → a NEW run. Explicit and separate from replay.
        # Zero-cost sanitation still applies (the adapter drops/rejects budget/physical fields).
        if observatory_store is None:
            return _store_unavailable()
        rec = observatory_store.get(principal.user_id, run_id)
        if rec is None:
            raise NotFound(f"no saved experiment {run_id!r}")
        if atlas is None:
            return _obs_unavailable("observatory backend not configured")
        stored_request = rec.get("request") if isinstance(rec.get("request"), dict) else {}
        # Dispatch by the stored request's shape: an optimization request carries workload+objective;
        # an experiment carries algorithm+qubits. Each goes through its own zero-cost sanitizer.
        is_optimization = "objective" in stored_request and "workload" in stored_request
        if is_optimization:
            return _observatory(lambda a: a.submit_optimization(stored_request))
        return _observatory(lambda a: a.submit_experiment(stored_request))

    @app.delete("/api/observatory/saved/{run_id}")
    async def obs_saved_delete(run_id: str, principal: Principal = Depends(current_principal)) -> Any:
        if observatory_store is None:
            return _store_unavailable()
        if not observatory_store.delete(principal.user_id, run_id):  # owner-scoped
            raise NotFound(f"no saved experiment {run_id!r}")
        return {"run_id": run_id, "deleted": True}

    # ─────────── ATLAS live-telemetry WebSocket PROXY (browser ↔ backend ↔ ATLAS) ───────────
    # The browser subscribes to run events ONLY through this backend: it never holds the ATLAS
    # base URL or token. The handler verifies the Supabase JWT from the ?access_token query param
    # (browsers cannot set WS auth headers), mints a single-use ws-ticket server-side, opens the
    # upstream ATLAS WS itself, and relays each upstream frame verbatim. Resume via ?after_seq;
    # honest 'error' frame (never fabricated data) when upstream is unavailable.
    @app.websocket("/api/observatory/runs/{run_id}/events")
    async def obs_run_events(websocket: WebSocket, run_id: str) -> None:
        await observatory_ws.handle(
            websocket, run_id,
            dev_allow_anon=settings.dev_allow_anon,
            verifier=verifier,
            atlas=atlas,
            atlas_base_url=settings.atlas_base_url,
        )

    # SSE transport for the SAME live telemetry — for hosts without long-lived server WebSockets
    # (e.g. Vercel Functions). Authenticated via the Authorization header like every REST route
    # (fetch-streams can set headers; the browser never holds the ATLAS URL or token). Resume via
    # the Last-Event-ID header (native) or ?after_seq; the frame's seq is the SSE event id.
    @app.get("/api/observatory/runs/{run_id}/events/sse")
    async def obs_run_events_sse(
        run_id: str,
        request: Request,
        _principal: Principal = Depends(current_principal),
    ) -> StreamingResponse:
        after_seq = observatory_ws.resume_from(
            request.headers.get("last-event-id"), request.query_params.get("after_seq")
        )
        stream = observatory_ws.sse_stream(
            run_id, after_seq=after_seq, atlas=atlas, atlas_base_url=settings.atlas_base_url,
        )
        return StreamingResponse(
            stream,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
        )

    return app
