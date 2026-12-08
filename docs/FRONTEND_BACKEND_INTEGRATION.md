# Frontend ↔ Backend Integration (M2.2)

Resolves M1-AC13. The browser communicates **exclusively** with the authenticated GLACIAL backend.

## Path
```
Browser → (Supabase bearer + X-Tenant-Id) → GLACIAL backend /api/trading/*
       → JWT verify → tenant resolve (X-Tenant-Id validated, or sole membership)
       → account authorization (account ∈ tenant's accounts) → C-Engine read-only adapter
       → envelope response → browser
```

## Changes
- `apps/web/.../api/client.ts`: base `/trading-api` → **`/api`** (GLACIAL backend); attaches the
  Supabase access token + `X-Tenant-Id` (from the store). The direct browser→gateway path is gone.
- `store.ts`: added `tenantId` (authorized tenant context, persisted); `account` generalized to a
  registry id; account auto-select from the backend's accounts list.
- Backend `/api/trading/*`: tenant-scoped read-only routes via the adapter; writes 403; unmapped reads
  → honest `unavailable` (never fabricated).

## States (implemented in the extracted dashboard)
loading · empty · disconnected · stale indicators · request cancellation (AbortController) ·
tenant/account-switch invalidation (`usePolling` clears + aborts on key change).

## Verified
dev-anon E2E (no Supabase): Overview renders backend-served data through `/api` (equity $10,234.50);
Portfolio Performance shows "not fabricated" when history is absent; order editor stays disabled.
40 backend tests cover authz/isolation/writes. Real-auth UI E2E pending the provisioned Supabase project.
