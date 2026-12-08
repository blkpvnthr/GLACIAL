# GLACIAL M0 — Current-State Audit

What existed before the M0 authentication milestone, and what M0 added. (Note: migration
headers number the tenancy foundation **M1/M2** and the auth milestone **M0** — the numbering is
non-linear; this doc follows the code's own labels.)

## Pre-M0 foundation (already present)

| Area | Where | What it gave us |
|---|---|---|
| Tenancy schema + RLS | `supabase/migrations/0001_glacial_foundation.sql` | `profiles`, `tenants`, `tenant_memberships`, `tenant_invitations`, `tenant_accounts`, `audit_events`, `app_preferences`; RLS via `is_tenant_member()` / `tenant_role()` (SECURITY DEFINER, no recursion) |
| Account registry | `0003_account_registry.sql` | `brokerage_connections` (opaque `credential_reference`), `tenant_accounts` extended into an internal-account registry; one row per real brokerage account; one runtime per account |
| JWT verification | `services/api/glacial_api/security/jwt_verify.py` | explicit algorithms, `iss`/`aud`/`exp`, no `alg:none`; 401 vs 503 |
| Principal + RBAC | `security/principal.py`, `security/roles.py` | `may_access_tenant`, ordered roles viewer<analyst<admin<owner |
| Read-only trading surface | `app.py` (`/api/trading/*`) | account reads mediated by the backend; all writes `write_disabled` |
| Real-RLS harness | `infrastructure/verify/real_auth_rls.py` | 2 real GoTrue users → real JWTs → isolation asserted at PostgREST **and** the backend |

Verified before M0: cross-tenant substitution, account IDOR, unauthenticated, owner-account
access all denied; `RLS_ISOLATION_VERIFIED` on disposable Postgres
(`docs/MULTI_TENANT_SECURITY_MODEL.md`).

## What M0 added

### Schema — `0004_glacial_m0_auth.sql` + grants `0005_grants_m0.sql`

- **`subscription_entitlements`** (per tenant) — `plan` (free/pro/premium), `status`,
  `live_trading_capable` (plan *permits* live trading; default free → not capable). Members read;
  no client writes.
- **`trading_authorizations`** (per tenant+account) — THE live-execution gate; `live_trading_enabled`
  **defaults false**, `status` in disabled/pending/active/suspended/revoked, `scope` jsonb, with a
  `live_requires_active` check constraint. Members read; no client writes.
- **`security_preferences`** (per user) — non-privilege-bearing MFA opt-in / preferred factor;
  self read/write.
- **`onboarding_state`** (per user+tenant) — resumable state machine
  (not_started/in_progress/skipped/completed); self read/write.
- **`service_authorizations`** — scoped, expiring, revocable per-engine (cengine/atlas/strix) grants;
  opaque `credential_reference`, `correlation_id`; admins/owners read; no client writes.
- **Determinant helpers (SECURITY DEFINER, self-scoped):** `user_requires_mfa`,
  `current_user_requires_mfa`, `live_trading_enabled`.
- **Provisioning:** `provision_user(uuid)` (service-role) + `provision_me()` (authenticated,
  self-only) — advisory-locked, idempotent, `ON CONFLICT` guarded; creates profile + personal
  workspace + owner membership + FREE entitlement + onboarding(not_started) + security_preferences.
  **No `trading_authorizations` row** → live trading disabled by default. No `auth.users` trigger
  (deliberate ADR — avoids lock contention with GoTrue).

### Config — `supabase/config.toml`

Google + GitHub OAuth (`enabled`, env-referenced credentials), email+password with email
verification, password policy (min 8 + `lower_upper_letters_digits`), manual identity linking
enabled, TOTP MFA enabled, session timebox 24h / inactivity 8h, auth rate limits.

### Backend — `services/api/glacial_api/`

- `security/assurance.py` — AAL (aal1/aal2) + recent-auth, derived **only** from verified claims,
  fail-closed.
- `authorization.py` — `AuthorizationService`: `requires_mfa`, `session_assurance`,
  `authorize_live_operation`, `authorize_enable_live_trading`.
- `repo.py` — `Entitlement` / `TradingAuthorization` / `OnboardingState` domain types +
  `MembershipRepository` protocol + in-memory impl mirroring the SQL determinant.
- `errors.py` — stable 403 codes (`mfa_required`, `reauth_required`, `trading_not_authorized`,
  `entitlement_insufficient`, `role_insufficient`, `cross_tenant_denied`).
- `app.py` — `/api/me` assurance/mfa/onboarding payload; `/api/trading/{account}/live/authorize`
  and `/live/orders` as the enforced boundary.
- `config.py` — `reauth_max_age_seconds`, `allow_live_activation` (default False).
- `service_authz.py` — `ServiceAuthorizationValidator` (6 fail-closed reason codes) + the
  `ServiceAuthorization` domain type and `repo.service_authorization(...)` lookup.

### Frontend — `apps/web/src/lib/supabase/`

- `client.ts` — PKCE, `detectSessionInUrl:false`; guest/mock mode when env unset.
- `auth.ts` — typed wrapper over `supabase.auth`: email/password, Google/GitHub OAuth, session,
  TOTP MFA (enroll/challengeAndVerify/getAssuranceLevel/unenroll), identity link/unlink, `provisionMe`.
- `oauth-callback.ts` — owns the `/auth/callback` code exchange; no silent guest fallback.

### Verification harnesses

- `infrastructure/verify/real_auth_rls.py` — real GoTrue + real RLS, 2-tenant isolation.
- `infrastructure/verify/real_auth_mfa.py` — real TOTP → real AAL2, idempotent provisioning, M0-table RLS.

### Tests

`test_authorization.py` (conditional-MFA rule + independent gate chain), `test_security.py` (JWT +
RBAC), `test_service_authz.py` (engine-grant validator). ~74 backend test functions total across the
suite (actively growing during this session).
