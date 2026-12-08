# C-Engine adapter contract (read-only, M1)

GLACIAL consumes C-Engine's financial data through a **backend-mediated, read-only** HTTP
boundary. The browser never holds a gateway URL and never calls C-Engine directly.

- **Transport:** GLACIAL backend → C-Engine operational gateway (`opsgateway`) read-only
  endpoints (`GET /api/trading/{account}/{portfolio,positions,orders,runtime/status,...}`,
  WS terminal/events). Implemented in `services/api/glacial_api/adapters/cengine.py`
  (`CEngineReadOnlyAdapter`); transport is pluggable (`FixtureGatewayTransport` for M1
  verification, `HttpGatewayTransport` when a gateway connection is separately authorized).
- **Authorization:** every account-scoped read is checked against the tenant's OWN account
  set (`tenant_accounts`, RLS-protected) before any gateway call. A tenant can never read
  an account it does not own; the owner's production `account01`/`account02` are never in
  any customer tenant's set.
- **Writes:** none. The adapter exposes no submit/cancel/modify methods. The backend's
  write routes return `403 write_disabled` in M1.
- **Envelope:** gateway payloads are wrapped in the GLACIAL ownership envelope
  (`packages/schemas/envelope.schema.json`) to attach `tenant_id`/`workload_id`.

**Pinned source:** C-Engine OCI deploy `cengine-oci-deploy-v2.1` (df4e678); the dashboard
was extracted from `blkos-trading-dash@223a1393`. Do not pin to auto-advancing `main`.

**M2 (next):** tenant-aware account architecture — refactor C-Engine's hardcoded
2-account `instance_config` into a tenant-id-keyed registry (preserving its isolation
primitives + single-writer lease). Order submission remains out of scope until the
spec-driven pipeline + deployment safeguards land.
