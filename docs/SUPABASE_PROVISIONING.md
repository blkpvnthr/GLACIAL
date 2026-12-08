# GLACIAL Supabase Provisioning

GLACIAL requires its **own** Supabase project (never the BLKPVNTHR.OS one). I do not create
external accounts or provision paid cloud resources; this requires owner action.

## Required owner inputs (before cloud provisioning)
| Item | Needed |
|---|---|
| Account access | Supabase account with permission to create a project |
| Organization | target org |
| Project name | e.g. `glacial-prod` / `glacial-staging` |
| Region | deployment region (latency to the OCI/C-Engine host) |
| Pricing tier | Free (dev) vs Pro (prod; cost implication) |
| Credentials | project URL, anon key, service-role key (server-side only), JWT settings |

## Verification assets (ready to run once provisioned)
- Schema: `supabase/migrations/0001_glacial_foundation.sql` + `0002_grants.sql`.
- Real-auth 2-tenant RLS harness: `infrastructure/verify/real_auth_rls.py` — creates two real
  GoTrue users, signs them in for real JWTs, and asserts isolation at BOTH PostgREST (real
  `auth.uid()` RLS) and the GLACIAL backend (JWT verify + tenant authz).
- The backend reads a gitignored `.env.local.supabase` (status env); on cloud, set
  `GLACIAL_SUPABASE_URL` + keys in server-side env (never the frontend/commits/logs).

## Flows to verify (M2.1 acceptance, against the provisioned project)
registration · login · logout · session restoration · session expiration · token refresh ·
tenant creation · membership · tenant selection · RBAC · account ownership · preferences · real
two-tenant RLS.

## Local status (this session)
GLACIAL's local stack (`supabase start`, own 546xx ports to coexist with the BLKPVNTHR-OS and
`admin` stacks) applied both migrations to a **real Supabase Postgres** — the 5 tenant tables +
RLS + grants are present. The full real-GoTrue-JWT end-to-end run was **blocked by local Docker
resource contention** (three coexisting Supabase stacks saturated the host; the gateway/db became
unresponsive). This is an environment limit, not a code defect — the scripts above run against the
provisioned project or a dedicated stable environment. The RLS policy logic is independently
verified on a disposable Postgres (`infrastructure/verify/01_rls_test.sql`).

Apply migrations to a dedicated **test/staging** environment before the production project.
