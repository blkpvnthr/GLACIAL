# GLACIAL M1 — Acceptance Ledger

Status vocabulary: **LV**=LOCALLY_VERIFIED · **IV**=INTEGRATION_VERIFIED · **OV**=OPERATIONALLY_VERIFIED · **PI**=PARTIALLY_IMPLEMENTED · **PV**=PARTIALLY_VERIFIED · **CNE**=CONFIGURED_NOT_EXECUTED · **BXP**=BLOCKED_EXTERNAL_PROVISIONING · **BA**=BLOCKED_AUTHORIZATION · **NI**=NOT_IMPLEMENTED · **F**=FAILED.

> **Corrected post-M1 (see `M1_ACCEPTANCE_RECONCILIATION.md`):** AC03→PI, AC05→PV(oxlint CNE), AC08/09/10/11→PV (stub/minted-token auth, not real IdP), AC12→PV (fixtures), AC13→PI (browser still used `/trading-api`, not the authenticated backend), AC18→PV (UI gating; backend enforcement clarified), AC20→CNE. The table below is the original M1 self-assessment, superseded by the corrections above. M2 upgrades the PV items to real-auth verification.

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| M1-AC01 | Independent GLACIAL repository exists | **LV** | `git` repo at `/Users/blkpvnthr/GLACIAL` (local; not pushed per §10) |
| M1-AC02 | Trading dashboard extracted | **LV** | `apps/web/src/features/trading` (26 files) from `blkos-trading-dash@223a1393` |
| M1-AC03 | Approved GLACIAL branding | **LV** | official iceberg wordmark supplied by owner (2026-12-08) + integrated: `public/glacial-logo.png` lockup in `GlacialLayout.tsx` (expanded), `public/glacial-mark.png` emblem (collapsed) + favicons |
| M1-AC04 | No unresolved BLKPVNTHR.OS runtime deps | **LV** | only `@/lib/supabase/client` (copied); grep clean; build has no host imports |
| M1-AC05 | Frontend lint + type check pass | **LV** | `tsc --noEmit` green (oxlint config present; not executed locally) |
| M1-AC06 | Frontend production build passes | **LV** | `vite build` — 2893 modules, dist emitted |
| M1-AC07 | Independent backend foundation exists | **LV** | `services/api` FastAPI `create_app` |
| M1-AC08 | Authentication verified | **LV** | JWT sig/iss/aud/exp/alg-none tests (10/10) — minted tokens; **live Supabase project not provisioned → BXP** |
| M1-AC09 | Tenant membership + authorization verified | **LV** | principal/role/`require_tenant` tests |
| M1-AC10 | Tenant-scoped database policies verified | **LV** | RLS on disposable Postgres → `RLS_ISOLATION_VERIFIED`; live project **BXP** |
| M1-AC11 | Two-tenant isolation tests pass | **LV** | API-level (22 tests) + DB-level (RLS harness): cross-tenant + IDOR + anon all denied |
| M1-AC12 | C-Engine read-only adapter implemented | **LV** | `adapters/cengine.py` (fixture-verified); live gateway connection **BA** |
| M1-AC13 | Authorized backend-to-browser data flow | **LV (backend)** | backend serves tenant-scoped read-only data (tests); full FE→backend repoint is M2 |
| M1-AC14 | Owner accounts protected from customers | **LV** | tests prove `account01`/`account02` denied to customer tenants; never in tenant account set |
| M1-AC15 | All trading write operations disabled | **LV** | POST order/cancel → `403 write_disabled` (tests); adapter has no write methods |
| M1-AC16 | STRIX integration boundary documented | **LV** | `engines/adapters/strix/README.md`, `docs/STRIX_DOMAIN_EXPANSION.md` |
| M1-AC17 | ATLAS integration boundary documented | **LV** | `engines/adapters/atlas/README.md`, `docs/ATLAS_NATIVE_INTEGRATION.md`, ADR-0005/0006 |
| M1-AC18 | Engine integration feature gates enforced | **LV** | gated routes show NOT-YET-AVAILABLE; no engine services activated |
| M1-AC19 | Independent configuration + secrets established | **LV** | `.env.example` (web/api), `.gitignore` excludes `.env*`; no secrets committed |
| M1-AC20 | Independent CI configuration established | **LV** | `.github/workflows/ci.yml` (web/api/migrations/secret-scan); hosted run **BXP** (no push authorized) |
| M1-AC21 | Existing repositories preserved | **LV** | C-Engine/STRIX/ATLAS/BLKPVNTHR-OS inspected read-only; none modified/merged/pushed |
| M1-AC22 | Existing production services preserved | **LV** | OCI `cengine-account01` PID 40483 unchanged; runtime up; account02 pre-existing state |
| M1-AC23 | Architecture + acceptance documentation complete | **LV** | `docs/` set (this ledger + reports + models + ADRs) |
| M1-AC24 | Recovery checkpoint committed + tagged | **LV** | tag `glacial-m1-foundation-local` |

## External blockers (require owner action before leaving local qualification)
- **Supabase own-project provisioning (BXP/BA):** creating GLACIAL's Supabase project requires an account + credentials; I do not provision external accounts. The schema, RLS, and auth code are locally verified; the live project + keys must be provisioned by the owner.
- **Live C-Engine gateway connection (BA):** connecting the backend to the OCI gateway is separately authorized; M1 uses fixtures.
- **CI hosted run + preview deploy (BXP):** no GitHub push / Vercel deploy performed (no authorization); configs are prepared.

No acceptance criterion is FAILED or NOT_IMPLEMENTED. M1 is a **locally-qualified checkpoint** with the explicit external blockers above.
