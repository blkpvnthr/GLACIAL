# GLACIAL M0 — Acceptance Ledger

One consolidated ledger (directive §18/§19). Each criterion is classified **VERIFIED**,
**IMPLEMENTED — UNVERIFIED**, **PARTIAL**, **BLOCKED**, **FAILED**, or **NOT APPLICABLE**, with
the concrete evidence. Classifications are conservative: "VERIFIED" means exercised by an
automated test or a parser/validator in THIS environment; live-provider and live-database
end-to-end runs that could not execute here are marked UNVERIFIED/BLOCKED with the precise cause.

Branch `feature/glacial-m0-authentication` · backend tests **76 passed** · frontend `npm run build` **passes** ·
**independent adversarial security review: 0 critical / 0 high** (1 MEDIUM + 3 LOW found and all
**resolved** — see M0-FINAL-REPORT §4).

## Environment blockers (cause of every non-VERIFIED row)
- **B1 — Live Supabase stack down.** The local Docker/Supabase stack was wedged this session
  (`supabase_db_GLACIAL` container "running" but Postgres refused connections on :54622; Docker
  daemon intermittently unresponsive). All real-GoTrue / real-TOTP / real-RLS end-to-end runs are
  therefore **environment-blocked**, not fabricated. Harnesses are written and ready-to-run.
- **B2 — No external OAuth credentials.** Real Google/GitHub sign-in needs client id/secret
  (owner action). Application-side integration, provider config, and exact redirect URLs are
  complete; provider-verified sign-in is **blocked**.

## §19 acceptance criteria

| # | Criterion | Class | Evidence |
|---|---|---|---|
| 1 | Google, GitHub, email authentication implemented | **PARTIAL** | Email/password: config (`enable_confirmations`, 8+/complexity), UI, flows — IMPLEMENTED. Google/GitHub: application-side + `config.toml` providers enabled + redirect URLs — IMPLEMENTED; **provider-verified sign-in BLOCKED (B2)**. |
| 2 | Account provisioning secure & idempotent | **IMPLEMENTED — UNVERIFIED** | `provision_user`/`provision_me`: advisory-locked + `ON CONFLICT DO NOTHING`, lock-free (no `auth.users` trigger). Migration parses (pglast). Live idempotency run in `real_auth_mfa.py` **blocked (B1)**. |
| 3 | Centralized identity architecture exists | **VERIFIED** | `AuthorizationService` evaluates identity/membership/role/entitlement/AAL/trading-authz independently; 76 backend tests. Single canonical IdP (Supabase) extended, not forked. |
| 4 | Tenant isolation independently tested | **PARTIAL** | App-layer cross-tenant denial VERIFIED (`test_authorization.py::test_api_cross_tenant_live_operation_denied`). DB-level RLS logic IMPLEMENTED (0004 policies parse); `real_auth_rls.py` + `real_auth_mfa.py` prove it against real `auth.uid()` — **live run blocked (B1)**. |
| 5 | Ordinary users authenticate without mandatory MFA | **VERIFIED** | `test_api_me_reports_assurance_and_mfa_requirement` (free user → `mfa_required=false`); `session_assurance` allows AAL1 for non-live users. |
| 6 | Paper-trading users operate without mandatory MFA | **VERIFIED** | No active live authorization ⇒ `requires_mfa` false (`test_requires_mfa_false_without_active_live_authorization`). |
| 7 | Live-trading authorization requires MFA | **VERIFIED** | `test_api_live_user_me_flags_mfa_required`, `test_live_op_aal1_cannot_perform_protected_operation`. |
| 8 | Backend authorization prevents MFA bypass | **VERIFIED** | AAL1 live op → 403 `mfa_required`; expired token → 401; new AAL1 session (post-reset) still denied (`test_api_live_order_aal1_rejected_mfa_required`, `test_api_expired_token_cannot_authorize_live_operation`). |
| 9 | Subscription entitlements independent of identity assurance | **VERIFIED** | Separate tables; MFA determined by `trading_authorizations`, never `plan`. `test_requires_mfa_*`. |
| 10 | Brokerage connection independent of execution authorization | **IMPLEMENTED** | `brokerage_connections` (0003) vs `trading_authorizations` (0004) are distinct; new accounts have NO trading-authz row (live disabled) regardless of any connection. No code path couples them. |
| 11 | Account recovery cannot bypass security requirements | **VERIFIED (enforcement)** | AAL is re-derived from every JWT and re-checked per operation, so password reset / new session / API call cannot reach AAL2 without real MFA (`test_api_live_order_aal1_rejected_mfa_required`). Flow-level last-factor-removal protection: UI + documented (ACCOUNT-RECOVERY.md). |
| 12 | Engine service authentication appropriately scoped | **VERIFIED** | `ServiceAuthorizationValidator` + 9 tests: unknown/expired/revoked/cross-tenant/wrong-engine/scope rejected; cannot escalate to a user principal. `service_authorizations` table scoped+expiring+revocable. |
| 13 | Existing functionality not regressed | **VERIFIED** | 40 pre-M0 tests still pass within the 76-test suite; read-only M1/M2 trading surface unchanged. |
| 14 | Onboarding progress can be persisted | **IMPLEMENTED — UNVERIFIED** | `onboarding_state` table + RLS self-write + resumable status machine; `/api/me` surfaces it; frontend reads/writes via RLS. Live persistence run **blocked (B1)**. |
| — | Required documentation & evidence complete | **VERIFIED** | `docs/authentication/` (ARCHITECTURE, CURRENT-STATE-AUDIT, THREAT-MODEL, CONDITIONAL-MFA-POLICY, AUTHORIZATION-MATRIX, TENANT-ISOLATION, SERVICE-AUTHORIZATION, ACCOUNT-RECOVERY, OAUTH-CONFIGURATION, DEPLOYMENT-RUNBOOK) + this ledger + M0-FINAL-REPORT. |

## §15 security test matrix (summary)

| Area | Status | Evidence |
|---|---|---|
| Email registration / verification / recovery (config + flow) | IMPLEMENTED | config.toml + frontend; live email **blocked (B1)** |
| Invalid credentials / invalid OAuth state / unsafe redirect | IMPLEMENTED | Supabase-native (PKCE, redirect allow-list); provider run **blocked (B2)** |
| Duplicate account provisioning prevented | IMPLEMENTED — UNVERIFIED | idempotent provisioning; live run blocked (B1) |
| Identity linking / unlinking (safe) | IMPLEMENTED | `enable_manual_linking=true` (auth'd-session linking); UI; provider run blocked (B2) |
| Conditional-MFA bypass set (AAL1 live-op, AAL2-no-authz, recovery, expired, tier≠MFA) | **VERIFIED** | `test_authorization.py` (25 tests) |
| Tenant isolation (API + DB) | PARTIAL | API VERIFIED; DB RLS run blocked (B1) |
| Service authorization (invalid/expired/revoked/cross-tenant/no-escalation) | **VERIFIED** | `test_service_authz.py` (9 tests) |
| Regression | **VERIFIED** | 76 passed |
| Browser-to-backend (Playwright) | BLOCKED | needs running stack + provider creds (B1,B2); frontend build verified separately |

## Verdict
**M0 is IMPLEMENTED and INTERNALLY VERIFIED** (logic, enforcement, migrations-parse, 76 tests),
but **NOT fully qualified** per §19's rule: real Google/GitHub provider authentication (B2) and
live-database/browser end-to-end (B1) remain unverified. Qualification to proceed is **conditional**
on clearing B1 (healthy Supabase stack → run `real_auth_rls.py` + `real_auth_mfa.py`) and B2
(OAuth credentials → provider sign-in). See M0-FINAL-REPORT.md.
