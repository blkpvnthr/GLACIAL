# GLACIAL M0 — Tenant Isolation

Isolation is **database-enforced** (RLS), backend-authorized, and never dependent on the frontend.
A `tenant_id` column is not isolation — the RLS policies are (directive; `MULTI_TENANT_SECURITY_MODEL.md`).

## RLS model

Every M0 table has RLS enabled (`0004_glacial_m0_auth.sql`) and is reachable only via the grants
in `0005_grants_m0.sql` (a table needs **both** a grant and RLS — no grant → invisible; no RLS →
unfiltered).

| Table | Read policy | Write |
|---|---|---|
| `subscription_entitlements` | members (`is_tenant_member(tenant_id)`) | service-role only |
| `trading_authorizations` | members (`is_tenant_member(tenant_id)`) | service-role only |
| `service_authorizations` | admins/owners (`tenant_role(...) in ('admin','owner')`) | service-role only |
| `security_preferences` | self (`user_id = auth.uid()`) | self (insert/update) |
| `onboarding_state` | self (`user_id = auth.uid()`) | self (insert/update) |

Privilege-bearing tables (entitlements, trading authorizations, service authorizations) are
**service-role-write-only**: `authenticated` has `SELECT` only. A user cannot grant themselves an
entitlement or arm their own trading authorization. Only the two non-privilege preference tables
accept self-scoped writes. Policies are declared drop-then-create so the migration is re-runnable.

## SECURITY DEFINER helpers

Resolve membership/role/MFA **without** re-triggering RLS on the membership table (no recursion),
each with a fixed `search_path` and self-scoped so they are safe to expose:

- `is_tenant_member(tenant)` / `tenant_role(tenant)` — `0001`.
- `user_requires_mfa(user)` / `current_user_requires_mfa()` — only reveals the caller's own MFA
  requirement.
- `live_trading_enabled(tenant, account)` — members only; others get `false`.

## Service-role-only provisioning

- `provision_user(uuid)` — `SECURITY DEFINER`, **service-role only** (`EXECUTE` revoked from
  `PUBLIC`, granted to `service_role` in `0005`). Advisory-locked per user id, every insert
  `ON CONFLICT DO NOTHING` → idempotent and race-safe; no duplicate workspace on OAuth retry;
  creates **no** `trading_authorizations` row (live disabled by default).
- `provision_me()` — `authenticated`, provisions **only** `auth.uid()`, so it is safe to expose; a
  user can only ever provision themselves. Both paths converge.
- Deliberately **no `auth.users` trigger** (ADR): a trigger would take an ACCESS EXCLUSIVE lock
  contending with GoTrue and turn a provisioning error into an opaque sign-up 500.

## The owner-account rule

**The owner's production accounts (`account01`/`account02`) are NEVER members of any customer
tenant's account set and are unreachable by customer sessions.** They are never rows in
`tenant_accounts`; the in-memory repo maps customer tenants only to sandbox accounts
(`repo.py` comment); the backend additionally checks each requested account against
`accounts_for_tenant` before any gateway call.

## How isolation is tested

- **Policy logic (offline):** `infrastructure/verify/01_rls_test.sql` on a disposable Postgres →
  `RLS_ISOLATION_VERIFIED` (each tenant sees only its own rows).
- **Real auth (2-tenant, foundation tables):** `infrastructure/verify/real_auth_rls.py` — creates two
  real GoTrue users, signs them in for real JWTs, and asserts isolation at **both** PostgREST (real
  `auth.uid()` RLS) and the GLACIAL backend (JWT verify + tenant authz): A sees exactly its own
  account, A cannot see B's, cross-tenant backend read → 403, no token → 401. Prints
  `REAL_AUTH_RLS_VERIFIED`.
- **Real auth (M0 tables):** `infrastructure/verify/real_auth_mfa.py` additionally asserts a second
  tenant cannot read the first tenant's `subscription_entitlements` / `trading_authorizations` /
  `onboarding_state` rows. Prints `REAL_AUTH_MFA_VERIFIED`.
- **Backend API:** `test_api_cross_tenant_live_operation_denied`, plus the M1 principal/RBAC tests
  (`test_security.py`).

## Status / limits

Real-auth RLS is verifiable against a live local Supabase. The full real-GoTrue end-to-end run has
been intermittently blocked by local Docker resource contention (three coexisting Supabase stacks
saturate the host) — an **environment limit, not a code defect**; run the harness against the
provisioned project or a dedicated stable stack. WS/SSE, cache, and AI-agent-context isolation are
re-verified per the leakage-surface checklist (`MULTI_TENANT_SECURITY_MODEL.md` §26) when those
features are built.
