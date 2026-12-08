# C-Engine Integration

Contract: `engines/adapters/cengine/README.md`. Adapter: `services/api/glacial_api/adapters/cengine.py`.

- Backend-mediated, read-only (M1). Reads: health/account/portfolio/positions/orders/
  runtime-status/terminal via the opsgateway contract. Writes disabled.
- Account authorization: every read checked against the tenant's own `tenant_accounts` (RLS) —
  owner `account01`/`account02` never reachable by customers.
- Pins: OCI deploy `cengine-oci-deploy-v2.1` (df4e678); dashboard source `blkos-trading-dash@223a1393`.
- M2: tenant-aware account architecture (refactor the hardcoded 2-account `instance_config` into a
  tenant-keyed registry; preserve isolation primitives + single-writer lease). Order submission
  (future) flows through C-Engine's existing `CandidateRouter → OrderManager.submit` chokepoint —
  never a competing broker path.
