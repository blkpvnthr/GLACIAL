"""GLACIAL backend application (M1.5/M1.6).

Security posture: every account-scoped route resolves the authenticated principal from a
verified Supabase JWT, then authorizes against the principal's OWN tenant memberships
(from the DB/repo) — a client-supplied tenant id is NEVER trusted. All trading is
read-only in M1; write routes return 403 write_disabled.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Optional

from fastapi import Depends, FastAPI, Header, Path, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from .adapters.cengine import (
    CEngineReadOnlyAdapter,
    FixtureGatewayTransport,
    HttpGatewayTransport,
)
from .config import Settings, load_settings
from .errors import ApiError, CrossTenantDenied, Forbidden, Unauthenticated, WriteDisabled
from .repo import MembershipRepository
from .security.jwt_verify import JwtError, JwtVerifier
from .security.principal import Principal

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
) -> FastAPI:
    settings = settings or load_settings()
    verifier = verifier or _build_verifier(settings)
    if adapter is None and repo is not None:
        transport = (FixtureGatewayTransport({}) if settings.fixture_mode or not settings.cengine_gateway_base_url
                     else HttpGatewayTransport(settings.cengine_gateway_base_url))
        adapter = CEngineReadOnlyAdapter(transport, repo)

    app = FastAPI(title="GLACIAL API", version="0.1.0", docs_url=None, redoc_url=None)
    app.state.settings = settings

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
        memberships = tuple(repo.memberships_for(user_id)) if repo else ()
        return Principal(user_id=user_id, email=claims.get("email"), memberships=memberships)

    def require_tenant(
        tenant_id: str = Path(..., min_length=1),
        principal: Principal = Depends(current_principal),
    ) -> tuple[str, Principal]:
        # Never trust the path tenant id without verifying membership of the AUTHENTICATED user.
        if not principal.may_access_tenant(tenant_id):
            raise CrossTenantDenied(f"not a member of tenant {tenant_id!r}")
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
        return {
            "user_id": principal.user_id,
            "email": principal.email,
            "tenants": [{"tenant_id": m.tenant_id, "role": m.role.value} for m in principal.memberships],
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
            return x_tenant_id, principal
        if len(principal.memberships) == 1:
            return principal.memberships[0].tenant_id, principal
        raise Forbidden("ambiguous tenant; supply X-Tenant-Id")

    def _unavailable(account: str, detail: str) -> dict:
        return {"account": account, "state": "unavailable", "as_of_ns": None,
                "source": "glacial-backend", "detail": detail, "data": None}

    def _authorize_account(tenant_id: str, account: str) -> None:
        allowed = repo.accounts_for_tenant(tenant_id) if repo else []
        if account not in allowed:
            raise CrossTenantDenied(f"account {account!r} is not owned by this tenant")

    @app.get("/api/trading/accounts")
    async def trading_accounts(ctx: tuple = Depends(current_tenant)) -> dict[str, Any]:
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
    async def t_portfolio(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        return _adapter_read("portfolio", ctx[0], account)

    @app.get("/api/trading/{account}/positions")
    async def t_positions(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        return _adapter_read("positions", ctx[0], account)

    @app.get("/api/trading/{account}/orders")
    async def t_orders(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        return _adapter_read("orders", ctx[0], account)

    @app.get("/api/trading/{account}/runtime/status")
    async def t_status(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        return _adapter_read("runtime_status", ctx[0], account)

    # M2.8 account-scoped telemetry (SSE). Every subscription is authenticated + tenant/account
    # authorized; every event carries explicit account+tenant ownership; fixture events are
    # labeled test_data so they can never be mistaken for operational telemetry.
    @app.get("/api/trading/{account}/events")
    async def t_events(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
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

    # Remaining read surfaces have no M2 backend yet → honest 'unavailable' (never fabricated).
    @app.get("/api/trading/{account}/{sub:path}")
    async def t_other(account: str, sub: str, ctx: tuple = Depends(current_tenant)) -> Any:
        _authorize_account(ctx[0], account)
        return _unavailable(account, f"'{sub}' not available in the M2 read-only foundation")

    # Writes: disabled everywhere in M2 (read-only).
    @app.post("/api/trading/{account}/{sub:path}")
    async def t_write(account: str, sub: str, ctx: tuple = Depends(current_tenant)) -> Any:
        raise WriteDisabled("all trading writes are disabled in M2 (read-only)")

    return app
