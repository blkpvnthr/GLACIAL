# GLACIAL M2 — Tenant-Aware Account Infrastructure — Implementation Report

**Scope:** M2 only, strictly read-only. No order submission, no customer runtimes, no production
change. GLACIAL branch `feature/m2-account-infrastructure`; tag `glacial-m2-account-infrastructure-local`.
Canonical C-Engine/STRIX/ATLAS/BLKPVNTHR.OS preserved and unmodified; OCI untouched.

## Delivered (GLACIAL side — tested)
1. **M1 reconciliation** — corrected overstated M1 ACs (stub/fixture/minted-token → PV/PI/CNE);
   M1 tag not moved. (`M1_ACCEPTANCE_RECONCILIATION.md`)
2. **Frontend↔backend convergence (M2.2, resolves AC13)** — the browser now talks ONLY to the
   authenticated GLACIAL backend (`/api`); the direct browser→C-Engine-gateway path (`/trading-api`)
   is removed. Backend serves tenant-scoped, backend-mediated `/api/trading/*` reads via the adapter;
   writes 403; unmapped reads → honest `unavailable`. Verified in-browser (equity $10,234.50 via
   `/api`; history "not fabricated"). Screenshot `screenshots/glacial-m2-converged.png`.
3. **Generalized account registry (M2.3)** — migration 0003 (`brokerage_connections` + registry
   columns on `tenant_accounts`: provider/provider_account_id/connection_id/runtime_id/status/
   capabilities; uniqueness per brokerage account + per runtime; RLS/grants) + `registry.py`
   (identity separation; `credential_reference` → secure store, never plaintext; `public_view`
   hides secrets; invariants: multi-account/tenant, no competing runtime). Tested.
4. **Account-scoped telemetry authorization (M2.8)** — authenticated SSE; every subscription
   tenant/account-authorized; events carry account+tenant context; fixture events labeled `test_data`.
   Cross-tenant/unauth denied.
5. **Supabase foundation (M2.1)** — migrations 0001–0003 applied to a real Supabase Postgres (own
   local stack on dedicated ports, coexisting with other stacks); grants added so RLS applies to
   `authenticated`. Real-auth-JWT RLS harness written; full run blocked by local Docker contention.
6. **Security** — JWT verify (sig/iss/aud/exp/alg-none), tenant membership + RBAC, cross-tenant +
   account-IDOR + owner-account denial, writes disabled. **40 backend + 7 registry tests pass.**

## Design-only this session (not implemented — honest)
- **C-Engine runtime-registry refactor (M2.3/M2.4/M2.5)** — generalizing the hardcoded 2-account
  `instance_config` into a tenant-keyed registry, account-scoped runtime isolation, and single-writer
  lease generalization are **design-only** (`ACCOUNT_REGISTRY_ARCHITECTURE.md`,
  `ACCOUNT_RUNTIME_ISOLATION.md`, `BACKWARD_COMPATIBILITY_REPORT.md`). This is a deliberate scope
  choice: the change is globally coupled and risky; it belongs in an isolated C-Engine worktree with
  the full regression suite, not a rushed pass. The existing 2-account production path is untouched
  (compat trivially preserved).
- **OCI gateway live connection (M2.6)** — plan documented; connection to production accounts is
  owner-gated (fixtures used). (`OCI_GATEWAY_INTEGRATION.md`)
- **Brokerage commercial onboarding (M2.7)** — abstraction + model documented; no real customer
  credentials collected. (`BROKERAGE_CONNECTION_ARCHITECTURE.md`)

## External blockers
Real-IdP auth + real RLS (local Docker contention / cloud provisioning), hosted CI + preview deploy,
the iceberg logo asset (owner-supplied). See `M2_ACCEPTANCE_LEDGER.md`.

## Proposed M3
Declarative strategy specification + safe compiler (`STRATEGY_SPECIFICATION_ARCHITECTURE.md`). Before
M3, the C-Engine registry refactor + regression should be completed in a worktree (or explicitly
sequenced), and GLACIAL's Supabase project provisioned to close AC04/AC05/AC07.
