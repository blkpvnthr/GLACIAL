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
from fastapi.responses import JSONResponse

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

    return app
