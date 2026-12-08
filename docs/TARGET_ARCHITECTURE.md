# GLACIAL Target Architecture

```
GLACIAL (apps/web)  ──►  GLACIAL backend (services/api)  ──►  engines/adapters/*
  React/TS SPA            FastAPI: Supabase-JWT auth,            C-Engine (read-only HTTP)
  own shell/theme         tenant context, RBAC, audit,          STRIX (/v1 token, gated)
  gated routes            read-only C-Engine adapter            ATLAS (persistent-worker IPC, gated)
        │                        │                                      │
   Supabase (own project)   Postgres RLS (tenant isolation)        versioned contracts
```

## Implemented (M1)
- `apps/web` — standalone Vite+React+TS; extracted dashboard; GLACIAL branding; full nav with
  gated routes.
- `services/api` — FastAPI auth/tenant/RBAC/audit + read-only C-Engine adapter; 22 tests.
- `supabase/migrations` — tenants/memberships/invitations/accounts/audit/preferences + RLS
  (DB-verified).
- `packages/schemas` — ownership envelope + draft strategy spec.
- `engines/adapters/{cengine,strix,atlas}` — documented contracts; STRIX/ATLAS gated OFF.
- `infrastructure/{ci,verify}` — CI config + RLS verification harness.

## Boundaries (preserved)
GLACIAL consumes C-Engine/STRIX/ATLAS through versioned adapters; it never forks or modifies
them, and does not require BLKPVNTHR.OS to run. C-Engine owns financial execution + risk; STRIX
owns verification; ATLAS owns computation; GLACIAL orchestrates. See the full target hierarchy
and integration architecture in `M0_REPOSITORY_ASSESSMENT.md` §F.
