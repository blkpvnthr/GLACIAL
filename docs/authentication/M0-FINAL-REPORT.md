# GLACIAL M0 — Commercial Authentication, Identity & Conditional MFA — Final Report

**Milestone:** M0 (Commercial Authentication, Identity & Conditional MFA)
**Repository:** `/Users/blkpvnthr/GLACIAL` (standalone; engines unmodified)
**Branch:** `feature/glacial-m0-authentication` (off M2 tip `2d70d64`)
**Commits:** `afb1d40` backend → `77a56c4` frontend → `0439d77` docs → `af3ddc7` security hardening
**Recovery tag:** `glacial-m0-authentication-local`
**Backend tests:** 76 passed · **Migrations:** parse-valid (pglast) · **Frontend:** `npm run build` passes (§7)

---

## 1. What was implemented

GLACIAL already had a tenancy/RLS foundation (M1) and an account registry (M2) on **Supabase Auth**.
M0 **extends** that canonical identity provider — it does not introduce a second one — with the full
commercial authentication, identity, centralized authorization, and **conditional MFA** substrate.

**Authentication (Supabase/GoTrue, PKCE):**
- Email + password with **email verification**, password recovery/reset, an 8-char **complexity**
  policy, auth rate limits, and account-enumeration-safe Supabase-native flows.
- **Google** and **GitHub** OAuth (application-side complete; `config.toml` providers enabled; exact
  redirect URLs documented). GitHub private-email handling via the `user:email` scope.
- **Safe identity linking** (`enable_manual_linking=true`) — linking requires an authenticated
  session, so no unverified-email merges and no takeover-by-linking.
- Session security: refresh-token rotation, 24h timebox / 8h inactivity timeout, JWT iss/aud/exp +
  explicit-algorithm verification (no `alg:none`), global sign-out.

**Centralized authorization (the §6/§8 core):**
- `AuthorizationService` evaluates **independent** concepts — identity, workspace membership + role,
  subscription entitlement, authentication assurance (AAL), trading authorization — and never
  collapses them into one flag.
- **Conditional MFA:** mandatory **only** for accounts with an **active live-trading authorization**;
  optional for everyone else (free/pro/premium/paper/read-only). Determined by authorization state,
  **not** subscription tier. AAL is read **only** from the verified JWT (fail-closed to AAL1).
- Live-trading operations enforced at the **backend boundary** with precise 403 reason codes
  (`mfa_required`, `trading_not_authorized`, `entitlement_insufficient`, `role_insufficient`,
  `reauth_required`, `cross_tenant_denied`); 401 for authentication failure. Frontend guards are
  explicitly supplementary.
- **Live activation stays disabled in M0 (§7):** all new accounts default live-trading disabled; the
  arming endpoint enforces every prerequisite and then stops short of flipping the live bit.
- **Engine service authorization:** scoped, expiring, revocable per-engine authorizations with a
  fail-closed `ServiceAuthorizationValidator`; a service credential can never become a user principal.

**Persistence (migrations 0004/0005):** `subscription_entitlements`, `trading_authorizations`
(live default-disabled), `security_preferences`, `onboarding_state`, `service_authorizations`;
RLS on every table (members read their tenant's rows; privilege-bearing tables are
service-role-write-only; self-write only on non-privilege preference tables); conditional-MFA helper
functions; and **idempotent, lock-free** provisioning (`provision_user` / `provision_me`,
advisory-locked + `ON CONFLICT`, **no `auth.users` trigger**) that creates profile + personal
workspace + owner membership + FREE entitlement + onboarding — once, race-safely.

**Frontend (apps/web):** `lib/supabase/auth.ts` + `oauth-callback.ts` (email/OAuth/TOTP/identity/
provision helpers) plus the login/register/verify/recovery/callback/MFA/account-security views and
route guards — see §7 for the build result.

**Documentation:** `docs/authentication/` — ARCHITECTURE, CURRENT-STATE-AUDIT, THREAT-MODEL,
CONDITIONAL-MFA-POLICY, AUTHORIZATION-MATRIX, TENANT-ISOLATION, SERVICE-AUTHORIZATION,
ACCOUNT-RECOVERY, OAUTH-CONFIGURATION, DEPLOYMENT-RUNBOOK, ACCEPTANCE-LEDGER, and this report.

## 2. Independently verified (this environment)
- Conditional-MFA enforcement + the independent authorization gate chain — `test_authorization.py`
  (25 tests, minted JWTs with real `aal`/`amr` claims).
- Engine service-authorization rejection logic — `test_service_authz.py` (9 tests).
- JWT verification (iss/aud/exp, bad-signature, `alg:none` downgrade) — `test_security.py`.
- No regression — 40 pre-M0 tests still pass (74 total).
- All 5 migrations parse as valid PostgreSQL (pglast); `config.toml` parses with the intended auth
  settings.

## 3. Implemented but UNVERIFIED (live run blocked)
- Real GoTrue + real TOTP → real AAL2, idempotent provisioning, and M0-table RLS — fully coded in
  `infrastructure/verify/real_auth_mfa.py` and `real_auth_rls.py`, **ready-to-run**, blocked by B1.
- DB-level RLS runtime behavior and the provisioning side effects — logic implemented, live run
  blocked by B1.

## 4. Security findings & resolution
An **independent adversarial security review** (static/logic) attacked all seven binding properties
(conditional-MFA bypass, tenant isolation/RLS, authorization gaps, provisioning, secret exposure, JWT/
session, identity linking). It found **no CRITICAL and no HIGH findings** and confirmed the core
properties HOLD (AAL spoofing impossible — `aal` only from a signature-verified JWT; AAL2 checked
independently of and after authorization; route ordering sound; privilege tables service-role-write-
only; provisioning idempotent/race-safe; no secret exposure; JWT iss/aud/exp/alg verified; linking
requires an authenticated session). Pre-review fixes and the review's findings were all resolved:

- **Lock-contention / sign-up fragility of an `auth.users` INSERT trigger** (found when the first
  migration apply deadlocked against GoTrue) → **resolved**: replaced with idempotent, advisory-locked,
  backend-invoked `provision_user`/`provision_me` (lock-free; cannot break sign-up on error).
- **Plain `supabase/.env` not gitignored** → **resolved**: added `.env` to `supabase/.gitignore`.
- **[MEDIUM] `user_requires_mfa(uuid)` over-granted to `authenticated`** (a SECURITY DEFINER function
  taking an arbitrary user id → could disclose any user's live-trading/MFA status) → **resolved**:
  `REVOKE … FROM PUBLIC`, `GRANT … TO service_role` only; the self-scoped `current_user_requires_mfa()`
  remains exposed (0005).
- **[LOW] `onboarding_state` INSERT/UPDATE scoped only to `user_id`** (could write rows for a foreign
  tenant id) → **resolved**: added `public.is_tenant_member(tenant_id)` to the write `WITH CHECK` (0004).
- **[LOW] `session_assurance` defined/tested but not wired** → **resolved**: enforced in the tenant-route
  dependencies so a live-authorized user's AAL1 session is blocked from ALL protected routes, not just
  live writes (defense in depth; +2 tests).
- **[LOW] provisioning slug truncated to 16 hex chars** (theoretical ~2⁶⁰ collision → cross-tenant
  owner-membership injection) → **resolved**: slug now uses the full, collision-free user id (0004).
- **[INFO] residuals (documented, no code change):** `GLACIAL_DEV_ALLOW_ANON` is a dev-only auth bypass
  that must stay false in any non-local deployment; production must use JWKS (asymmetric) JWT
  verification, not the HS256 shared-secret path. Both are called out in DEPLOYMENT-RUNBOOK.

Post-fix: backend suite **76 passed**; all migrations re-parse valid.

## 5. Database changes
- `supabase/migrations/0004_glacial_m0_auth.sql` (36 stmts) — 5 tables + RLS + helper fns + provisioning.
- `supabase/migrations/0005_grants_m0.sql` (16 stmts) — grants + function execute privileges.
- No change to existing migrations 0001–0003.

## 6. Authentication provider decision
Supabase Auth (GoTrue) is confirmed canonical and **extended** (OAuth, identity linking, TOTP MFA,
AAL, JWT assurance). No second identity provider was introduced (directive §3).

## 7. Frontend build & browser qualification
- **`npm run build` (tsc --noEmit && vite build) PASSES** — independently re-run; 2911 modules; all
  auth views code-split (LoginPage, RegisterPage, VerifyEmailPage, ForgotPasswordPage,
  ResetPasswordPage, AuthCallbackPage, MfaEnrollPage, MfaChallengePage, AccountSecurityPage). oxlint
  clean for new code. 18 new files under `apps/web/src/` + edits to `router.tsx`/`main.tsx`.
- Auth UX: Login (Google/GitHub + email/password + visibility toggle + create-account/forgot/ToS/
  Privacy), Register (no mandatory MFA), email verify, password recovery/reset, PKCE callback
  (bare-code `exchangeCodeForSession`), TOTP enroll + step-up (`getAuthenticatorAssuranceLevel` →
  `/mfa-challenge` when `nextLevel==='aal2'`), Account Security (identities with last-method guard,
  MFA, sessions, live-trading status from `/api/me`). `RequireAuth` guard is supplementary; the
  backend is authoritative.
- **Browser qualification (Playwright/screenshot): BLOCKED (B1/B2)** — needs a running stack +
  provider credentials; the claude-in-chrome extension was not connected this session. The build +
  type-check + code-split chunks are the frontend evidence captured here.

## 8. External configuration requirements (consolidated owner request)
1. **Google OAuth app** → set `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `_SECRET`; redirect URI
   `https://<ref>.supabase.co/auth/v1/callback` (+ local `http://127.0.0.1:54621/auth/v1/callback`).
2. **GitHub OAuth app** (scope `user:email`) → set `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID` / `_SECRET`;
   same callback URLs.
3. **Supabase project (staging + prod)** → provision; apply migrations; set frontend `VITE_SUPABASE_*`
   and backend `GLACIAL_SUPABASE_*`. (TOTP MFA requires the Pro plan.)
4. Full details without secret values in `docs/authentication/OAUTH-CONFIGURATION.md` +
   `DEPLOYMENT-RUNBOOK.md`.

## 9. Deployment prerequisites
Healthy Supabase stack (local or hosted) to apply migrations and run the real-auth harnesses; OAuth
credentials for provider sign-in; Vercel (frontend) + OCI (backend) env configured per the runbook.

## 10. Blockers
- **B1 — live Supabase stack down this session** (Docker/Postgres wedged) → all live E2E blocked.
- **B2 — no Google/GitHub OAuth credentials** → provider sign-in unverified.

## 11. Verdict
**M0 is IMPLEMENTED and INTERNALLY VERIFIED** (enforcement logic, migrations-parse, 74 tests, docs).
Per directive §19 it is **NOT fully qualified** while B1 (live DB/E2E) and B2 (provider auth) remain
unverified. **Qualified to proceed is CONDITIONAL** on clearing B1 and B2. No merge, push, production
config change, or live-trading activation was performed. Stop at the M0 recovery checkpoint; do not
begin M1 without explicit authorization.
