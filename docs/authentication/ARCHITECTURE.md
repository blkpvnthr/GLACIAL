# GLACIAL M0 — Authentication Architecture

Centralized identity, a single server-side authorization boundary, and engines that execute
under scoped grants rather than browser sessions. Supabase Auth (GoTrue) is the canonical
identity provider; M0 **extends** it (no second provider is introduced).

## Layers

```
Browser (supabase-js, PKCE)  ──►  GoTrue (canonical identity, JWT)
        │  Bearer JWT
        ▼
GLACIAL backend (FastAPI)  ── the authoritative security boundary
   JwtVerifier → Principal (+ Assurance/AAL) → AuthorizationService
        │  scoped, server-side
        ▼
Engines (C-Engine / ATLAS / STRIX)  ── run under service_authorizations
```

1. **Identity (Supabase/GoTrue).** External identities live in Supabase `auth.identities` and
   are **not** duplicated in GLACIAL tables. The browser uses `supabase-js` with the PKCE flow;
   the frontend owns the `${origin}/auth/callback` code exchange (`apps/web/src/lib/supabase/client.ts`,
   `detectSessionInUrl:false`). GoTrue signs the access token, stamping `aal`, `amr`, `session_id`.

2. **Gateway / backend (the boundary).** Every account-scoped route resolves a `Principal` from a
   **verified** JWT (`security/jwt_verify.py` — explicit algorithms, `iss`/`aud`/`exp`, no `alg:none`),
   never from a client-supplied tenant id. `AuthorizationService` (`authorization.py`) then evaluates
   the request. Frontend route guards are supplementary and never authoritative (directive §6/§8).

3. **Engines.** Autonomous engine execution does not depend on a browser session. Each engine
   operates under a scoped, expiring, revocable `service_authorizations` row
   (`supabase/migrations/0004_glacial_m0_auth.sql`). The resolved secret is referenced by opaque
   handle and never reaches the frontend or AI agent.

## Independent authorization concepts

The backend evaluates these **independently** — never collapsed into one role or boolean
(`authorization.py`):

| Concept | Source of truth |
|---|---|
| Identity | verified JWT `sub` |
| Workspace membership + role | `tenant_memberships` (`repo.memberships_for`) |
| Subscription entitlement | `subscription_entitlements` (plan permits live trading *as a capability*) |
| Authentication assurance (AAL) | `aal` claim only (`security/assurance.py`), fail-closed to AAL1 |
| Trading authorization | `trading_authorizations` (default disabled) |

A **live** operation requires **all** of: membership, a live-capable entitlement, an *active*
trading authorization, **and** AAL2 (plus optional recent re-auth). AAL2 alone never authorizes
trading; an active authorization never bypasses MFA.

## Where enforcement lives

- **Token verification:** `security/jwt_verify.py` → 401 on failure, 503 on IdP outage.
- **Cross-tenant / membership:** `Principal.may_access_tenant` + `require_tenant`/`current_tenant`
  dependencies (`app.py`).
- **Live-operation gate chain:** `AuthorizationService.authorize_live_operation` /
  `authorize_enable_live_trading`, enforced at `POST /api/trading/{account}/live/orders` and
  `/live/authorize` (`app.py`). Live activation stays disabled in M0 (`allow_live_activation=False`,
  directive §7) — gates are enforced, but the live bit is never flipped.
- **Database (defense in depth):** RLS + `SECURITY DEFINER` helpers in `0004`/`0001`.

## Verification status

- Backend suite (`services/api/tests/`, ~74 tests and growing): the MFA/authz/JWT properties are in
  `test_authorization.py`, `test_security.py`, and `test_service_authz.py`; driven by locally-minted
  HS256 tokens carrying real `aal`/`amr` claims (no network).
- Real GoTrue JWT + real RLS (2-tenant isolation) → `infrastructure/verify/real_auth_rls.py`.
- Real TOTP → real AAL2 + idempotent provisioning + new-table RLS → `infrastructure/verify/real_auth_mfa.py`
  (enrolls a real factor, verifies a real 6-digit code, asserts the backend accepts the resulting
  AAL2 token past the assurance gate). Both harnesses run against a live Supabase and fail fast with
  `ENVIRONMENT_BLOCKED` if the stack is unreachable.
- Frontend integration (`apps/web/src/lib/supabase/auth.ts`, `oauth-callback.ts`) delegates entirely
  to `supabase-js` — email/password, Google/GitHub OAuth, TOTP enroll/verify, identity link/unlink,
  `provision_me` RPC; never hand-rolls crypto/PKCE.
- **External blockers:** real Google/GitHub sign-in needs client credentials (not provisioned); no
  staging/production cloud Supabase project is provisioned (local stack only); the local Docker stack
  was intermittently resource-saturated this session, so the real harnesses are run-ready but not
  green-captured here (an environment limit, not a code defect).
