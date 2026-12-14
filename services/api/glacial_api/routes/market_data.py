"""M7.2 — GLACIAL backend market-data proxy routes (read-only).

The browser calls THESE routes on the GLACIAL backend; the backend forwards (read-only) to
the C-Engine opsgateway via `CEngineReadOnlyAdapter`. Broker credentials never reach the
browser. No data is fabricated: on upstream failure the adapter returns an honest
'unavailable' Envelope, and the opsgateway Envelope (including the M7 provenance fields
feed/latency/discovery_source/notes) is preserved verbatim.

Every route authenticates the principal and resolves tenant context via `current_tenant`
(identical to the existing /api/trading proxy routes). Market-wide data (clock, snapshots,
bars, catalog, movers, scanner, screen, assets search) is not account-scoped; the
account-bearing routes (universe/active, watchlist, quote, portfolio history, feeds)
authorize the account against the tenant's OWN account set before any upstream call.

These routes are declared BEFORE the `/api/trading/{account}/{sub:path}` catch-all in
`app.py` so they are matched instead of falling through to the 'unavailable' fallback.

Market data is READ — it is governed by neither the M1 `read_only` write rail nor the M0
live-trading authorization boundary.
"""

from __future__ import annotations

from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, Query, Request

from ..adapters.cengine import bind_gateway_bearer

# Dependency/closure types supplied by app.create_app (kept loose to avoid import cycles).
CurrentTenantDep = Callable[..., Any]       # FastAPI dependency → (tenant_id, principal)
AuthorizeAccount = Callable[[str, str], None]
UnavailableFn = Callable[[str, str], dict]


def build_market_data_router(
    *,
    adapter: Any,
    current_tenant: CurrentTenantDep,
    authorize_account: AuthorizeAccount,
    unavailable: UnavailableFn,
) -> APIRouter:
    """Build the market-data APIRouter, bound to the app's adapter + auth closures.

    `app.py` includes this with a single `app.include_router(...)` line, placed before the
    catch-all so the explicit market-data paths win.
    """
    router = APIRouter(dependencies=[Depends(bind_gateway_bearer)])

    def _split(symbols: str) -> list[str]:
        return [s.strip().upper() for s in symbols.split(",") if s.strip()]

    # ──────────────── market-wide (auth + tenant context; no account scope) ────────────────
    @router.get("/api/trading/clock")
    async def clock(ctx: tuple = Depends(current_tenant)) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.clock()

    @router.get("/api/trading/snapshots")
    async def snapshots(
        symbols: str = Query(..., min_length=1),
        feed: Optional[str] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.snapshots(_split(symbols), feed=feed)

    @router.get("/api/trading/bars")
    async def bars(
        symbols: str = Query(..., min_length=1),
        timeframe: str = Query(default="1D"),
        feed: Optional[str] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.bars(_split(symbols), timeframe=timeframe, feed=feed)

    @router.get("/api/trading/catalog")
    async def catalog(
        asset_class: Optional[str] = Query(default=None),
        exchange: Optional[str] = Query(default=None),
        q: Optional[str] = Query(default=None),
        cursor: Optional[str] = Query(default=None),
        limit: Optional[int] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.catalog(asset_class=asset_class, exchange=exchange, q=q,
                               cursor=cursor, limit=limit)

    @router.get("/api/trading/movers")
    async def movers(
        category: str = Query(default="gainers"),
        limit: Optional[int] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.movers(category=category, limit=limit)

    @router.get("/api/trading/scanner")
    async def scanner(
        limit: Optional[int] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        return adapter.scanner(limit=limit)

    @router.get("/api/trading/screen")
    async def screen(request: Request, ctx: tuple = Depends(current_tenant)) -> Any:
        if adapter is None:
            return unavailable("market", "trading backend not configured")
        # Forward all filter/sort/cursor/limit query params verbatim to the opsgateway.
        params = dict(request.query_params)
        return adapter.screen(params)

    @router.get("/api/trading/assets/search")
    async def assets_search(
        q: str = Query(..., min_length=1, max_length=12),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable("assets", "trading backend not configured")
        return adapter.assets_search(q)

    @router.get("/api/trading/quote")
    async def quote(
        symbols: str = Query(..., min_length=1),
        account: Optional[str] = Query(default=None),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        if adapter is None:
            return unavailable(account or "market", "trading backend not configured")
        tenant_id, _ = ctx
        if account:  # authorize the account the quote is billed against (defense in depth)
            authorize_account(tenant_id, account)
        return adapter.quote(_split(symbols), tenant_id=tenant_id, account=account)

    # ──────────────── account-scoped (authorized against the tenant's accounts) ────────────────
    @router.get("/api/trading/universe/active")
    async def universe_active(
        account: str = Query(...),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        tenant_id, _ = ctx
        authorize_account(tenant_id, account)  # 403 before any upstream read
        if adapter is None:
            return unavailable(account, "trading backend not configured")
        return adapter.universe_active(tenant_id, account)

    @router.get("/api/trading/watchlist")
    async def watchlist(
        account: str = Query(...),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        tenant_id, _ = ctx
        authorize_account(tenant_id, account)
        if adapter is None:
            return unavailable(account, "trading backend not configured")
        return adapter.watchlist(tenant_id, account)

    @router.get("/api/trading/{account}/portfolio/history")
    async def portfolio_history(
        account: str,
        timeframe: str = Query(default="1M"),
        ctx: tuple = Depends(current_tenant),
    ) -> Any:
        tenant_id, _ = ctx
        authorize_account(tenant_id, account)
        if adapter is None:
            return unavailable(account, "trading backend not configured")
        return adapter.portfolio_history(tenant_id, account, timeframe=timeframe)

    @router.get("/api/trading/{account}/feeds")
    async def feeds(account: str, ctx: tuple = Depends(current_tenant)) -> Any:
        tenant_id, _ = ctx
        authorize_account(tenant_id, account)
        if adapter is None:
            return unavailable(account, "trading backend not configured")
        return adapter.feeds(tenant_id, account)

    return router
