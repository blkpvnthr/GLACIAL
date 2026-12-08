# Extraction Plan (BLKPVNTHR.OS → GLACIAL)

## Done (M1)
- Lifted `src/features/trading/` (26 files) from `blkos-trading-dash@223a1393` → `apps/web/src/features/trading`.
- Copied the generic Supabase client (`src/lib/supabase/client.ts`) → `apps/web/src/lib/supabase`.
- New standalone app shell (`GlacialLayout`, router, main, globals, config) — the old
  BLKPVNTHR-branded `CEngineLayout` removed.
- Repointed env: `VITE_SUPABASE_*` (own project), `VITE_GLACIAL_API_TARGET`.
- Removed BLKPVNTHR.OS branding (one wordmark string) + the three `NAV_EXTERNAL` links.

## Remaining (M2+)
- Repoint the trading API client to the GLACIAL backend (`/api/trading/*`) with tenant context
  (M1 keeps the client as extracted; backend mediation is proven at the API level).
- Provision GLACIAL's own Supabase project + keys.
- Optional EXTRACT patterns (copy, not couple) when needed: finance_model auth skeleton (already
  re-implemented in `services/api`), `alpaca-proxy` risk-gate edge pattern, UI kit, `demo_requests`.

## Left untouched in BLKPVNTHR.OS (never taken/disturbed)
OS shell/nav/globals.css · Brain/graph (`/os`, graphify) · CFO/admin console (`admin/`,
`finance_model/`) · Research Division (`research_engine/`, strix-research) · OS modules
(blkgr4v1ty/email/missions/memory/vault/legal/plaid) · the shared Supabase project · OCI nginx.
