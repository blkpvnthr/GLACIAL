# GLACIAL Multi-Tenant Security Model

## Principles
1. **Defense in depth, DB-enforced.** Isolation is enforced by Postgres RLS (not just the
   backend, and never the frontend). Adding a `tenant_id` column is not isolation; the RLS
   policies are.
2. **Never trust client tenant identity.** The authenticated user id comes from a verified
   Supabase JWT; tenant membership is resolved server-side from `tenant_memberships`. A path
   or body `tenant_id` is authorized against the user's memberships before use.
3. **Least privilege.** Ordered roles viewer<analyst<admin<owner; service-role keys and
   brokerage credentials never reach the frontend or the AI agent.
4. **Owner isolation.** The owner's production accounts (`account01`/`account02`) are never
   members of any customer tenant's account set and are unreachable by customer sessions.

## Layers
- **Token:** `JwtVerifier` — explicit algorithms (no `alg:none`), signature (JWKS/HS256),
  `iss`, `aud`, `exp`. IdP outage → 503 (never 401).
- **Principal/authz:** `Principal.may_access_tenant` (membership required), `has_role`.
  `require_tenant` dependency gates every account-scoped route.
- **Database RLS:** `is_tenant_member()` (SECURITY DEFINER, no recursion) backs SELECT
  policies on tenants/memberships/accounts/audit; preferences are strictly `user_id = auth.uid()`.
- **Adapter:** account reads authorized against `tenant_accounts` before any gateway call.

## Verified (M1)
- API: cross-tenant substitution, account IDOR, unauthenticated, owner-account access → denied.
- DB: `RLS_ISOLATION_VERIFIED` on a disposable Postgres (each tenant sees only its own rows).

## Leakage surfaces to re-verify each milestone (directive §26)
DB queries · background jobs · WebSocket/SSE streams · cached responses · AI agent context ·
research retrieval · object storage · execution logs · computational/quantum artifacts ·
verification reports. (M1 covers DB + API + account data; WS/SSE/agent/cache are gated-off
features whose isolation is re-verified when built.)

## Not yet in scope (future milestones)
Tenant invitations flow, per-tenant encrypted brokerage credentials, rate limiting/quotas,
admin console, session revocation. Schema stubs exist; enforcement lands with the features.
