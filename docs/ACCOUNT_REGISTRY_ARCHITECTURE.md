# Account Registry Architecture (M2.3)

Separates the identities the platform must not conflate: **user** (auth.users) · **tenant**
(tenants) · **internal account** (`tenant_accounts.id` = account_id) · **brokerage account**
(`brokerage_provider` + `provider_account_id`) · **brokerage connection** (`brokerage_connections.
connection_id`, one credential set) · **environment** (paper/live) · **engine runtime** (`runtime_id`) ·
**strategy deployment** (future).

## GLACIAL side (implemented)
- `supabase/migrations/0003_account_registry.sql`: `brokerage_connections` + registry columns on
  `tenant_accounts`, with:
  - `uq_account_provider` — one registry row per real brokerage account (no two records/tenants claim
    the same account).
  - `uq_account_runtime` — at most one engine runtime per account (no competing runtimes).
  - RLS (members read their tenant's accounts; connections readable only by admin/owner) + grants.
- `services/api/glacial_api/registry.py`: `AccountRecord`, `BrokerageConnection`, `CredentialStore`
  (server-side only; `NullCredentialStore` default), `InMemoryAccountRegistry` enforcing the invariants.
  `credential_reference` is an opaque handle into a secure store — **never a plaintext key**;
  `AccountRecord.public_view()` never serializes credential/connection internals to the frontend.

## Invariants (tested)
- a tenant may own many accounts; accounts are tenant-isolated;
- a real brokerage account maps to exactly one registry row;
- an account has at most one runtime;
- a credential_reference that looks like a raw secret is rejected.

## C-Engine side (DESIGN — not implemented this session)
Generalize the hardcoded 2-account `cengine/instance_config.py` (`VALID_ACCOUNTS`, `*2`-suffixed
credentials, per-account systemd) into a **tenant-keyed resolver** that resolves ANY account from an
injected registry, with `account01`/`account02` as the backward-compatible default path. Additive,
isolated worktree, regression-gated. See `ACCOUNT_RUNTIME_ISOLATION.md` + `BACKWARD_COMPATIBILITY_REPORT.md`.
