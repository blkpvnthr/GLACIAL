"""Seeded dev server (NO real auth) to demonstrate the browser → GLACIAL backend → adapter
data path (M2.2). dev_allow_anon gives a single demo tenant with a sandbox account served from
fixtures — proving the converged path without Supabase/Docker. Never used in production."""

from __future__ import annotations

import uvicorn

from glacial_api.adapters.cengine import CEngineReadOnlyAdapter, FixtureGatewayTransport
from glacial_api.app import create_app
from glacial_api.config import Settings
from glacial_api.repo import InMemoryMembershipRepository
from glacial_api.security.principal import TenantMembership
from glacial_api.security.roles import Role

TENANT, ACCT = "demo-tenant", "demo-paper"
repo = InMemoryMembershipRepository(
    memberships={"dev-anon": [TenantMembership(TENANT, Role.ADMIN)]},
    tenant_accounts={TENANT: [ACCT]})
fixtures = {
    f"/api/trading/{ACCT}/runtime/status": {"account": ACCT, "state": "ok", "source": "fixture",
        "data": {"running": True, "environment": "paper", "systemd_state": "active",
                 "systemd_sub_state": "running", "uptime_seconds": 7200, "restart_count": 0,
                 "deployed_tag": "fixture-demo", "broker_connected": True, "pid": 1234}},
    f"/api/trading/{ACCT}/portfolio": {"account": ACCT, "state": "ok", "source": "fixture",
        "data": {"account": ACCT, "environment": "paper", "equity": 10234.5, "last_equity": 10300.0,
                 "cash": 5234.5, "buying_power": 15469.0, "daily_pnl": -65.5, "daily_pnl_pct": -0.64,
                 "long_market_value": 5000.0, "short_market_value": 0.0, "position_market_value": 5000.0,
                 "currency": "USD", "broker_account_status": "ACTIVE"}},
    f"/api/trading/{ACCT}/positions": {"account": ACCT, "state": "ok", "source": "fixture",
        "data": [{"symbol": "DEMO", "asset_class": "us_equity", "side": "long", "qty": 100,
                  "avg_entry_price": 50.0, "current_price": 50.0, "market_value": 5000.0,
                  "cost_basis": 5000.0, "unrealized_pl": 0.0, "unrealized_plpc": 0.0,
                  "unrealized_intraday_pl": 0.0, "unrealized_intraday_plpc": 0.0}]},
    f"/api/trading/{ACCT}/orders": {"account": ACCT, "state": "ok", "source": "fixture", "data": []},
}
app = create_app(
    Settings(dev_allow_anon=True, allowed_origins=("http://localhost:5179", "http://127.0.0.1:5179")),
    repo=repo, verifier=None, adapter=CEngineReadOnlyAdapter(FixtureGatewayTransport(fixtures), repo))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8080, log_level="warning")
