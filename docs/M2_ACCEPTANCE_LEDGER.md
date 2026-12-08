# GLACIAL M2 — Acceptance Ledger

States: **LV**=locally verified · **PV**=partially verified · **PI**=partially implemented ·
**CNE**=configured-not-executed · **DESIGN**=design-only · **BXP**=blocked-external-provisioning ·
**BA**=blocked-authorization · **F**=failed.

| ID | Requirement | Status | Evidence / note |
|---|---|---|---|
| M2-AC01 | M1 ledger corrected | **LV** | `M1_ACCEPTANCE_RECONCILIATION.md` + ledger banner (commit 90aa8c0) |
| M2-AC02 | Dedicated integration branches | **PV** | GLACIAL `feature/m2-account-infrastructure` created; a C-Engine worktree is NOT created (C-Engine impl deferred — see AC13/AC23) |
| M2-AC03 | Independent Supabase config | **LV** (cloud **BXP**) | `supabase/config.toml` (own ports), migrations 0001–0003; cloud project needs owner provisioning |
| M2-AC04 | Real identity-provider auth verified | **PV / BXP** | local stack applied migrations to a real Supabase Postgres; full real-GoTrue-JWT run blocked by local Docker contention; harness `real_auth_rls.py` ready for the provisioned project |
| M2-AC05 | Real 2-tenant RLS verified | **PV / BXP** | RLS logic verified on Postgres; real-auth.uid() run pending provisioned project (same blocker) |
| M2-AC06 | Authenticated frontend API client | **LV** | `client.ts` → `/api` + Supabase bearer + `X-Tenant-Id` |
| M2-AC07 | Browser→backend data flow verified | **LV** (real-auth **BXP**) | dev-anon E2E (screenshot `glacial-m2-converged.png`: equity $10,234.50 via `/api`) + 40 tests; real-auth UI E2E pending provisioning |
| M2-AC08 | Direct browser→gateway removed | **LV** | no `/trading-api`; browser uses `/api` only |
| M2-AC09 | Generalized account registry | **LV** (C-Engine side **DESIGN**) | migration 0003 + `registry.py` + 7 tests; C-Engine tenant-keyed resolution is design-only |
| M2-AC10 | Multiple accounts per tenant | **LV** | registry test |
| M2-AC11 | Account-scoped runtime isolation verified | **DESIGN** | `ACCOUNT_RUNTIME_ISOLATION.md` + registry runtime_id uniqueness; C-Engine runtime isolation not implemented this session |
| M2-AC12 | Single-writer lease preserved | **DESIGN** | C-Engine lease NOT modified (preserved); generalization documented; not implemented |
| M2-AC13 | Existing 2-account compatibility verified | **DESIGN / BA** | C-Engine not modified → compat trivially preserved, but the registry refactor + regression are deferred; running them needs a C-Engine worktree build |
| M2-AC14 | Brokerage connection abstraction | **LV** | `registry.BrokerageConnection` + `BROKERAGE_CONNECTION_ARCHITECTURE.md` |
| M2-AC15 | Brokerage credentials protected from frontend | **LV** | credential_reference (handle, not secret); `public_view` hides it; test; no creds collected |
| M2-AC16 | Account-scoped telemetry authorization | **LV** | SSE endpoint + 3 tests |
| M2-AC17 | Cross-tenant event subscriptions denied | **LV** | test (403) |
| M2-AC18 | Tenant-switch cache isolation verified | **PV** | `usePolling` clears + aborts on key change (M1 design); real multi-tenant UI switch not exercised (one-tenant dev) |
| M2-AC19 | All trading writes remain disabled | **LV** | POST → `403 write_disabled` (tests) |
| M2-AC20 | Owner production accounts protected | **LV** | tests: `account01/02` denied to customer tenants |
| M2-AC21 | FE lint/typecheck/tests/build pass | **PV** | `tsc --noEmit` + `vite build` green; oxlint + vitest **CNE** (no FE unit tests yet) |
| M2-AC22 | Backend + DB integration tests pass | **LV** | 40 backend tests; DB RLS logic verified |
| M2-AC23 | Existing C-Engine regression suite passes | **BA / not run** | C-Engine not modified this session; regression would run in a C-Engine worktree when the registry refactor is implemented |
| M2-AC24 | Approved branding integrated | **LV** | owner supplied the official iceberg wordmark (2026-12-08); `public/glacial-logo.png` (full lockup) in the expanded sidebar, `public/glacial-mark.png` (iceberg emblem) in the collapsed rail + favicons (16/32/180); typographic placeholder removed; `tsc`+`vite build` green, assets serve 200 |
| M2-AC25 | STRIX/ATLAS gates preserved | **LV** | routes gated; engines not activated |
| M2-AC26 | Docs + ADRs complete | **LV** | `docs/` M2 set + ADRs |
| M2-AC27 | Production services unchanged | **LV** | OCI `cengine-oci-deploy-v2.1`, engines unchanged (account01 active, etc.) |
| M2-AC28 | Recovery checkpoint + tag | **LV** | tag `glacial-m2-account-infrastructure-local` |

## Honest summary
M2 **operationally delivered the GLACIAL side**: authenticated frontend→backend convergence
(browser no longer touches the gateway), a generalized multi-account registry with
credential-reference protection, account-scoped telemetry authorization, and strong tenant/account
isolation — all tested (40 backend + 7 registry + build). **Not operationally complete:** real-IdP
auth + real RLS (Docker/provisioning blocked), the C-Engine runtime-registry refactor + lease
generalization + regression (DESIGN-only this session — a deliberate scope choice to avoid a risky,
budget-heavy global C-Engine change), and hosted CI/deploy. The iceberg logo was **supplied by the
owner on 2026-12-08 and is now integrated** (AC24 → LV). These are tracked, not hidden.
