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

from typing import Any, Protocol

from ..errors import CrossTenantDenied, UpstreamUnavailable
from ..repo import MembershipRepository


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

        try:
            resp = httpx.get(f"{self._base}{path}", timeout=self._timeout)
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
