# OCI Gateway Integration Plan (M2.6 — read-only, owner-gated)

## Reconciled baseline (this session, read-only)
- OCI deployed C-Engine: **`cengine-oci-deploy-v2.1`** (df4e678), unchanged.
- Engines: `cengine-account01` active, `cengine-account02` activating (pre-existing operator-gated
  crash-loop), `cengine-runtime` active. Unchanged.
- A gateway listener exists on OCI **localhost:8793** (not publicly exposed; nftables opens only 22).
- The gateway auth is Supabase-JWT (opsgateway); it binds loopback.

## Read-only integration plan
1. The GLACIAL backend (never the browser) connects to the gateway over **private / securely
   authenticated** service-to-service transport (SSH tunnel or private-subnet reverse proxy) — the
   gateway is never exposed unauthenticated to the public internet.
2. The GLACIAL backend enforces tenant ownership **before every** account-scoped request; the gateway
   remains the C-Engine read surface.
3. **Owner accounts (`account01`/`account02`) are never mapped into any customer tenant's account set**
   and are never customer-reachable (enforced in the adapter + registry; verified by tests).
4. Any connection involving the owner's production accounts requires **explicit owner authorization**;
   until then GLACIAL uses fixtures + isolated test accounts.

## Restrictions honored
No production service restarted or modified; no production account configuration changed; no live
connection established without owner authorization. The gateway's presence (source + a listener) is
not assumed to be a production-ready, authorized multi-tenant endpoint.

## Status
Plan documented; connection to production accounts is **owner-gated (BA)**. M2 verification uses
fixtures. A dedicated isolated test-account gateway is the next step toward INTEGRATION_VERIFIED.
