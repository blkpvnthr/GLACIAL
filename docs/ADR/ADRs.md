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
