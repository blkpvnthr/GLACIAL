"""Read-only C-Engine adapter (M1.6).

Backend-mediated: the browser never holds a gateway URL and never talks to the gateway
directly. Every account-scoped read is authorized here against the tenant's OWN account
set (from the repo) before any gateway call — a tenant can never read an account it does
not own, and the owner's production accounts are never in any customer tenant's set.

This adapter is READ-ONLY by construction: it exposes no submit/cancel/modify methods.
Transport is pluggable — a live HTTP transport to the gateway, or a fixture transport
(recorded responses) used for M1 verification so no live gateway or owner account is
touched.
"""

from __future__ import annotations

from contextvars import ContextVar
from typing import Any, Optional, Protocol
from urllib.parse import urlencode

from fastapi import Header

from ..errors import CrossTenantDenied, UpstreamUnavailable
from ..repo import MembershipRepository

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


def _unavailable_env(account: str, detail: str) -> dict[str, Any]:
    """Honest 'unavailable' envelope (never fabricated). Mirrors the backend's shape."""
    return {"account": account, "state": "unavailable", "as_of_ns": None,
            "source": "glacial-backend", "detail": detail, "data": None}


class GatewayTransport(Protocol):
    def get_json(self, path: str) -> Any: ...


class FixtureGatewayTransport:
    """Serves recorded gateway responses keyed by path (M1 verification, no network)."""

    def __init__(self, fixtures: dict[str, Any]) -> None:
        self._fixtures = fixtures

    def get_json(self, path: str) -> Any:
        if path not in self._fixtures:
            raise UpstreamUnavailable(f"no fixture for {path}")
        return self._fixtures[path]


class HttpGatewayTransport:
    """Live, server-side read-only HTTP transport to the C-Engine gateway.

    Connecting this to the real OCI gateway is separately authorized (M1 default is
    fixture mode). Only GET is ever issued.
    """

    def __init__(self, base_url: str, timeout: float = 8.0) -> None:
        self._base = base_url.rstrip("/")
        self._timeout = timeout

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


class CEngineReadOnlyAdapter:
    def __init__(self, transport: GatewayTransport, repo: MembershipRepository) -> None:
        self._t = transport
        self._repo = repo

    def _authorize_account(self, tenant_id: str, account: str) -> None:
        if account not in self._repo.accounts_for_tenant(tenant_id):
            raise CrossTenantDenied(
                f"account {account!r} is not owned by tenant {tenant_id!r}"
            )

    def accounts(self, tenant_id: str) -> list[dict[str, Any]]:
        out = []
        for acct in self._repo.accounts_for_tenant(tenant_id):
            try:
                env = self._t.get_json(f"/api/trading/{acct}/runtime/status")
                running = bool((env.get("data") or {}).get("running")) if isinstance(env, dict) else False
            except UpstreamUnavailable:
                running = False
            out.append({"account": acct, "engine_running": running})
        return out

    def portfolio(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._t.get_json(f"/api/trading/{account}/portfolio")

    def positions(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._t.get_json(f"/api/trading/{account}/positions")

    def orders(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._t.get_json(f"/api/trading/{account}/orders")

    def runtime_status(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._t.get_json(f"/api/trading/{account}/runtime/status")

    # ──────────────────────────── M7 market-data read-only proxy ────────────────────────────
    # Each method forwards (read-only) to the opsgateway market-data path and returns the
    # upstream Envelope dict VERBATIM — including the M7 provenance fields
    # (feed/latency/discovery_source/notes). On upstream failure it returns an honest
    # 'unavailable' envelope; it NEVER fabricates data. Account-scoped methods authorize the
    # account against the tenant's OWN account set FIRST (outside the try) so a cross-tenant
    # denial surfaces as a real 403 rather than being masked as 'unavailable'.

    def _market_get(self, path: str, account: str = "market") -> Any:
        try:
            return self._t.get_json(path)
        except UpstreamUnavailable as exc:
            return _unavailable_env(account, f"upstream unavailable: {type(exc).__name__}")
        except Exception as exc:  # noqa: BLE001 — honest unavailable, never fabricated
            return _unavailable_env(account, f"upstream unavailable: {type(exc).__name__}")

    # ---- market-wide (not account-scoped) --------------------------------------
    def clock(self) -> Any:
        return self._market_get("/api/trading/clock", "market")

    def snapshots(self, symbols: list[str], feed: Optional[str] = None) -> Any:
        q: dict[str, Any] = {"symbols": ",".join(symbols)}
        if feed:
            q["feed"] = feed
        return self._market_get("/api/trading/snapshots?" + urlencode(q), "market")

    def bars(self, symbols: list[str], timeframe: str = "1D", feed: Optional[str] = None) -> Any:
        q: dict[str, Any] = {"symbols": ",".join(symbols), "timeframe": timeframe}
        if feed:
            q["feed"] = feed
        return self._market_get("/api/trading/bars?" + urlencode(q), "market")

    def catalog(self, *, asset_class: Optional[str] = None, exchange: Optional[str] = None,
                q: Optional[str] = None, cursor: Optional[str] = None,
                limit: Optional[int] = None) -> Any:
        params: dict[str, Any] = {}
        if asset_class:
            params["asset_class"] = asset_class
        if exchange:
            params["exchange"] = exchange
        if q:
            params["q"] = q
        if cursor:
            params["cursor"] = cursor
        if limit is not None:
            params["limit"] = limit
        path = "/api/trading/catalog"
        if params:
            path += "?" + urlencode(params)
        return self._market_get(path, "market")

    def movers(self, category: str = "gainers", limit: Optional[int] = None) -> Any:
        q: dict[str, Any] = {"category": category}
        if limit is not None:
            q["limit"] = limit
        return self._market_get("/api/trading/movers?" + urlencode(q), "market")

    def scanner(self, limit: Optional[int] = None) -> Any:
        path = "/api/trading/scanner"
        if limit is not None:
            path += "?" + urlencode({"limit": limit})
        return self._market_get(path, "market")

    def screen(self, params: Optional[dict[str, Any]] = None) -> Any:
        path = "/api/trading/screen"
        if params:
            path += "?" + urlencode(params)
        return self._market_get(path, "market")

    def assets_search(self, q: str) -> Any:
        return self._market_get("/api/trading/assets/search?" + urlencode({"q": q}), "assets")

    def quote(self, symbols: list[str], tenant_id: Optional[str] = None,
              account: Optional[str] = None) -> Any:
        q: dict[str, Any] = {"symbols": ",".join(symbols)}
        if account:
            if tenant_id is not None:
                self._authorize_account(tenant_id, account)  # outside the try (real 403)
            q["account"] = account
        return self._market_get("/api/trading/quote?" + urlencode(q), account or "market")

    # ---- account-scoped (authorized against the tenant's own accounts) ---------
    def universe_active(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._market_get(
            "/api/trading/universe/active?" + urlencode({"account": account}), account)

    def watchlist(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._market_get(
            "/api/trading/watchlist?" + urlencode({"account": account}), account)

    def portfolio_history(self, tenant_id: str, account: str, timeframe: str = "1M") -> Any:
        self._authorize_account(tenant_id, account)
        return self._market_get(
            f"/api/trading/{account}/portfolio/history?" + urlencode({"timeframe": timeframe}),
            account)

    def feeds(self, tenant_id: str, account: str) -> Any:
        self._authorize_account(tenant_id, account)
        return self._market_get(f"/api/trading/{account}/feeds", account)
