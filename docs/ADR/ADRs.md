# GLACIAL Architectural Decision Records

Status: **Accepted** unless marked Provisional.

## ADR-0001 — Standalone repository via extraction (Accepted)
GLACIAL is a new repo extracting the near-standalone trading dashboard (one host import) rather
than forking BLKPVNTHR.OS. Engines are consumed via versioned adapters, not duplicated.
*Consequences:* fast standalone path; BLKPVNTHR.OS untouched; GLACIAL owns its lifecycle.

## ADR-0002 — Supabase for auth + operational DB (Accepted, Provisional on provisioning)
Reuse the proven Supabase-JWT pattern; GLACIAL uses its **own** Supabase project (never the
BLKPVNTHR.OS one). *Consequences:* own project must be provisioned (external blocker); client
code copied verbatim; RLS is the isolation mechanism.

## ADR-0003 — DB-enforced tenant isolation (RLS) (Accepted)
Tenant isolation is enforced by Postgres RLS + backend authz + adapter account checks — not the
frontend, and not by a `tenant_id` column alone. *Consequences:* a SECURITY DEFINER membership
predicate (no recursion); verified on local Postgres.

## ADR-0004 — C-Engine integration is read-only, backend-mediated (Accepted)
The browser never talks to the gateway directly; the backend authorizes every account read
against the tenant's own accounts. Writes disabled in M1. *Consequences:* owner accounts
protected; fixture transport for M1, live connection separately authorized.

## ADR-0005 — Pin engines to verified tags, not branch HEADs (Accepted)
Pin ATLAS `atlas-m9.1-checkpoint` (core; track `m10-integration` for IPC), STRIX a real tag,
C-Engine `cengine-oci-deploy-v2.1`. *Rationale:* a `.remember` daemon auto-advances branches;
M0's ATLAS compile break was transient (resolved at `c774e18`).

## ADR-0006 — ATLAS integration via persistent-worker IPC (Accepted, mechanism Provisional)
Prefer a persistent Rust worker over local UDS with framed, versioned contracts — not PyO3, not
a public HTTP server. Final mechanism validated by benchmarks. Gated OFF until ATLAS M10 lands.
See ATLAS_NATIVE_INTEGRATION.md.

## ADR-0007 — STRIX scientific scope retained; financial first (Accepted)
Consume STRIX via its `/v1` internal-token service; financial verification first, scientific
verification a mandatory deliverable (domain-expansion roadmap). STRIX stays independent; not
duplicated or modified by GLACIAL.

## ADR-0008 — Declarative strategy spec is net-new; safe compiler only (Accepted)
One immutable allowlisted spec drives backtest/risk/optimization/verification/execution. No
arbitrary code/eval/shell/network/creds. Maps onto C-Engine's existing primitives. Implemented in
M3 (authorized separately). See STRATEGY_SPECIFICATION_ARCHITECTURE.md.

## ADR-0009 — Account identity separation (Accepted)
Distinguish user / tenant / internal-account (`account_id`) / brokerage-account (provider +
provider_account_id) / connection / environment / runtime / strategy-deployment. Never use `tenant_id`
as the account identifier. One registry row per brokerage account; one runtime per account.

## ADR-0010 — Credential storage by reference (Accepted)
Registry/connection rows store an opaque `credential_reference` into a secure server-side store, never a
plaintext key; the resolved secret never reaches the frontend/AI agent. `public_view` omits secrets.

## ADR-0011 — Preserve + generalize the single-writer lease (Accepted)
Keep C-Engine's `RuntimeOwnershipGuard`; generalize its identity source from the 2-account env to the
registry. Process separation alone is not tenant isolation (lease + account-scoped state + RLS together).

## ADR-0012 — Legacy 2-account compatibility is non-negotiable (Accepted)
The C-Engine registry refactor is additive (`account01/02` remain the default path); the full regression
suite must pass in an isolated worktree before production. Deferred from M2 (not rushed into the live engine).

## ADR-0013 — Account-scoped telemetry authorization (Accepted)
Every subscription authenticated + tenant/account-authorized; every event carries ownership context;
fixture events labeled. SSE in M2; the gateway WS relay is a later authorized integration.

## ADR-0014 — Commercial brokerage onboarding ≠ owner API keys (Accepted, Provisional)
Owner Alpaca API keys do not authorize a commercial multi-user platform. Commercial onboarding uses Alpaca
OAuth or Broker API (pending commercial/regulatory review), paper-first, live gated by §31. No real
customer credentials collected pre-qualification.
