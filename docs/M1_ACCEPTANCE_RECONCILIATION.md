# M1 Acceptance Reconciliation

The M1 report characterized all 24 ACs as LOCALLY_VERIFIED. That overstated several criteria
that were verified with stubs/fixtures/minted tokens rather than real identity, real database
auth, or operational integration. This document corrects the record. **The M1 recovery tag
(`glacial-m1-foundation-local`) is NOT moved**; corrections are recorded here + in the ledger on
the M2 branch.

Added states: **PARTIALLY_IMPLEMENTED (PI)**, **PARTIALLY_VERIFIED (PV)**, **CONFIGURED_NOT_EXECUTED (CNE)**.

| AC | M1 claim | Corrected status | Why | Resolved by |
|---|---|---|---|---|
| AC03 branding | LV | **PI** | GLACIAL wordmark only; approved iceberg logo asset not supplied | M2.9 (owner supplies) |
| AC05 lint+typecheck | LV | **PV** | `tsc --noEmit` passed; **oxlint CNE** (not executed) | M2.21 |
| AC08 authentication | LV | **PV** | verified with locally-minted HS256 tokens, **not a real GoTrue IdP** | M2.1 (local Supabase) |
| AC09 tenant authz | LV | **PV** | correct logic, but exercised with minted tokens, not real sessions | M2.1 |
| AC10 DB RLS policies | LV | **PV** | verified on disposable Postgres with **stubbed `auth.uid()`**, not real Supabase auth | M2.1 (real users) |
| AC11 two-tenant isolation | LV | **PV** | API (minted tokens) + DB (stub); not real end-to-end auth | M2.1/M2.5 |
| AC12 C-Engine adapter | LV | **PV** | verified with **fixtures**; no live gateway | M2.6 (owner-authorized) |
| AC13 browser→backend flow | LV | **PI** | backend serves data in tests, but the **browser still used the extracted `/trading-api` path**, not the authenticated GLACIAL backend | M2.2 (primary M2 goal) |
| AC18 feature gates | LV | **PV** | **UI gating** verified; **backend runtime enforcement** of engine gates not separately verified | M2 (clarified: STRIX/ATLAS have no backend routes to reach) |
| AC20 CI | LV | **CNE** | `ci.yml` present; **no hosted execution** | external (no push authorized) |

Unchanged as **LOCALLY_VERIFIED** (accurate): AC01 (repo), AC02 (extraction), AC04 (no host deps),
AC06 (build), AC07 (backend exists), AC14 (owner accounts denied — logic+tests), AC15 (writes
disabled), AC16/AC17 (contracts documented), AC19 (config/secrets), AC21 (repos preserved),
AC22 (production preserved), AC23 (docs), AC24 (tag).

**Net:** M1 is an accurately-characterized **locally-qualified foundation** — the security *logic*
and *schema* are real and tested, but authentication, RLS, adapter, and browser→backend flow were
verified against stubs/fixtures, and CI/logo/live-integration remain external. M2 upgrades the PV
items to real-auth verification (M2.1/M2.2/M2.5) and keeps genuinely-external items blocked.
