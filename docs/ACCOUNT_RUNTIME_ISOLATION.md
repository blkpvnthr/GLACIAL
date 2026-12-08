# Account Runtime Isolation (M2.4 — DESIGN)

C-Engine retains financial execution authority. GLACIAL's goal: support independent, account-scoped
execution contexts for N tenants without weakening the existing single-writer safety.

## Per-runtime isolation (each account's runtime must have its own)
account config · brokerage credentials (resolved from a secure store by reference) · positions ·
orders · portfolio state · risk state · strategy state · reconciliation state · event identity ·
persistence namespaces · runtime logs · execution lease.

C-Engine already implements most of these per-account (M0 found: immutable per-account config,
namespaced state/lakehouse/Mongo/logs, account-aware event identity, single-writer
`runtime_ownership` lease keyed on the verified brokerage account number). The M2 work is to drive
them from the **registry** (tenant-keyed) rather than the fixed `account01/02`.

## Single-writer lease (preserve + generalize)
Keep the existing `RuntimeOwnershipGuard` (keyed on the verified brokerage account number); it already
prevents two processes managing the same brokerage account. Generalize its identity source from the
2-account env to the registry's `(provider, provider_account_id)` + `runtime_id`. **Process-level
separation alone is not tenant isolation** — the lease + account-scoped state + RLS together are.

## Market data
May be shared as explicitly classified **reference data** (licensing permitting). Account state,
execution state, strategies, and credentials remain isolated.

## Status
DESIGN only. No customer runtimes launched (fixtures/sim for qualification). Implementation belongs in
an isolated C-Engine worktree with the full regression suite (see BACKWARD_COMPATIBILITY_REPORT.md).
