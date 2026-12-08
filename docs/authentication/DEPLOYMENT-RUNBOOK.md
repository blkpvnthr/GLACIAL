# GLACIAL M0 — Auth Deployment Runbook

Names only — **never** commit, log, or paste secret values. GLACIAL uses its **own** Supabase
project (never the BLKPVNTHR.OS one; `SUPABASE_PROVISIONING.md`).

## Environment variables

### Frontend (public, `VITE_*` — `apps/web/.env.example`)
| Var | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | GLACIAL Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | public anon key (**never** the service-role key) |
| `VITE_GLACIAL_API_TARGET` | backend base for the dev proxy (`vite.config.ts`) |
| `VITE_GLACIAL_API_BASE` | backend base used by the API client (prod: same-origin via nginx) |
| `VITE_APP_VERSION` | build label |

### Backend (`GLACIAL_*` — `services/api/glacial_api/config.py`)
| Var | Purpose / default |
|---|---|
| `GLACIAL_SUPABASE_URL` | project URL (derives issuer + JWKS if those are unset) |
| `GLACIAL_SUPABASE_ISSUER` | JWT `iss` (e.g. `https://<ref>.supabase.co/auth/v1`) |
| `GLACIAL_SUPABASE_AUDIENCE` | JWT `aud` (default `authenticated`) |
| `GLACIAL_SUPABASE_JWKS_URL` | JWKS endpoint (RS256/ES256 — production path) |
| `GLACIAL_SUPABASE_HS256_SECRET` | shared-secret verify (local/testing only) |
| `GLACIAL_ALLOWED_ORIGINS` | CORS allow-list (GLACIAL origins only) |
| `GLACIAL_CENGINE_GATEWAY_URL` | C-Engine gateway base (**server-side only**) |
| `GLACIAL_READ_ONLY` | M1/M2 read-only rail (default on) |
| `GLACIAL_FIXTURE_MODE` | serve recorded fixtures |
| `GLACIAL_DEV_ALLOW_ANON` | local dev only |
| `GLACIAL_REAUTH_MAX_AGE_SECONDS` | recent-reauth window (default 300) |
| `GLACIAL_ALLOW_LIVE_ACTIVATION` | **keep false in M0** — API refuses to flip the live bit (directive §7) |

### GoTrue / provider secrets (server-side; referenced by `config.toml` `env()`)
`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`,
`SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET` (see
`OAUTH-CONFIGURATION.md`). Supabase project also provides the service-role key + JWT secret
(server-side only).

### Verification harness env (gitignored `services/api/.env.local.supabase`)
`API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `JWT_SECRET` — read by `real_auth_rls.py`; never printed.

## Hosting notes

- **Frontend → Vercel** (own GLACIAL project). Set `VITE_*` in Vercel env; preview + production.
  Backend reached same-origin via nginx in prod (`/trading-api` style) or the dev proxy locally.
- **Backend → OCI** (FastAPI). Set `GLACIAL_*` in the server-side environment only. The C-Engine
  gateway URL and any service-role key never reach the browser.
- **account02 is real-money and BLOCKED by design** — do not enable live activation during M0
  deployment (MEMORY; directive §7).

## Applying migrations

Local stack (own 546xx ports to coexist with other Supabase stacks):
```
supabase start
supabase db reset          # applies 0001→0005 fresh to the local Postgres
```
Provisioned (staging first, then prod):
```
supabase db push           # applies pending migrations 0001_… → 0005_grants_m0
```
Order matters: `0004_glacial_m0_auth.sql` (tables + RLS + functions) then `0005_grants_m0.sql`
(grants). Apply to a **test/staging** project before production.

## Running the verification harnesses

```
# Offline RLS policy logic (disposable Postgres) → expect RLS_ISOLATION_VERIFIED
psql ... -f infrastructure/verify/01_rls_test.sql

# Real GoTrue + real RLS, 2-tenant (needs .env.local.supabase) → expect REAL_AUTH_RLS_VERIFIED
python infrastructure/verify/real_auth_rls.py

# Real TOTP → real AAL2 + idempotent provisioning + M0-table RLS → expect REAL_AUTH_MFA_VERIFIED
python infrastructure/verify/real_auth_mfa.py

# Backend suite (~74 tests; MFA/authz/JWT/service-authz in
# test_authorization.py + test_security.py + test_service_authz.py)
cd services/api && pytest
```
Both real harnesses fail fast with `ENVIRONMENT_BLOCKED` if the Supabase stack is unreachable; run
them against the provisioned project or a dedicated healthy local stack.

## Rollback

- **Config / activation:** set `GLACIAL_ALLOW_LIVE_ACTIVATION=false` (default) to guarantee no live
  activation; set `config.toml` provider `enabled=false` to disable OAuth without removing config.
- **Schema:** the M0 migrations are **additive** and there are no down-migrations. Roll back by
  restoring a pre-M0 database snapshot, or by dropping the five M0 tables + helper/provisioning
  functions in reverse dependency order. M0 touches no pre-existing table definitions except by
  addition, so the M1/M2 foundation is unaffected by removing M0 objects.
- The frontend degrades to guest/mock mode when `VITE_SUPABASE_*` are unset (`client.ts`), so a
  frontend rollback is a config change, not a code change.
