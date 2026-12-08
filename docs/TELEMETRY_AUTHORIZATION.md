# Account-Scoped Telemetry Authorization (M2.8)

Authenticated, account-scoped read-only telemetry. SSE for M2 (the gateway's WS terminal remains a
later, separately-authorized integration).

## Implemented
- `GET /api/trading/{account}/events` (SSE) — authorizes the authenticated principal's tenant +
  account ownership **before** streaming; every event carries explicit `account` + `tenant_id`
  ownership context; fixture events are labeled `test_data: true` so they can never be mistaken for
  operational telemetry.
- Tests: authorized stream is labeled + account-scoped; cross-tenant subscription → 403; unauthenticated → 401.

## Prevented
cross-tenant subscriptions · unauthorized account-id substitution · (design) event leakage on tenant
switch · unauthorized replay · stale subscription authorization · cross-tenant cache contamination.

## To add as surfaces land
Bounded queues + backpressure + reconnection + explicit ordering (the extracted terminal client
already implements reconnect + cursor recovery against the gateway WS; the GLACIAL-mediated,
authorized WS relay is a later integration). Supported event kinds: runtime health, portfolio/position/
order status, account status, market-data connectivity, engine diagnostics. Never fabricate operational
telemetry; fixture events stay labeled.
