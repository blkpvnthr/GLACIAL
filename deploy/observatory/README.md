# deploy/observatory — ATLAS Quantum Observatory release artifacts (CP7)

**Preparation only. No production service is started by anything here.** Activation is gated
on explicit authorization. External execution budget: **$0.00**.

The full runbook is **[`docs/observatory/DEPLOYMENT_CP7.md`](../../docs/observatory/DEPLOYMENT_CP7.md)** —
start there. It explains the trust boundary, every config value, the OCI resource-admission caps,
and the app-code follow-ups.

| File | What it is |
|---|---|
| `glacial-api.env.production.example` | GLACIAL backend env template (server-side secrets: Supabase, ATLAS token/URL, DB path). Install as `/etc/glacial/glacial-api.env`, mode `0600`. |
| `web.env.production.example` | GLACIAL web build env template — PUBLIC `VITE_*` values only (never a secret). Copy to `apps/web/.env.production`. |
| `Dockerfile.glacial-api` | GLACIAL backend image, Linux ARM64, non-root, single uvicorn worker. Build context = `services/api`. |
| `glacial-observatory-api.service` | systemd unit for the backend (bare-metal/VM alternative to Docker). |
| `nginx-observatory.conf` | TLS reverse proxy: serves the SPA, proxies `/api/*` → `:8080`, upgrades `wss` for the events route. ATLAS `:8099` is NOT exposed. |

**ATLAS artifacts are NOT duplicated here** — reuse `../../../Desktop/ATLAS/deploy/`
(`Dockerfile`, `atlas-service.service`, `atlas-service.env.example`, `README.md`).

## Trust boundary (one line)
Browser → nginx(TLS) → GLACIAL backend (holds ATLAS token, mints WS tickets, enforces $0) →
ATLAS (loopback only). The browser never receives the ATLAS URL or token.

## Before activating (summary — full checklist in the runbook)
1. Real Supabase configured; dev bypass unset (backend) and absent from the prod web bundle.
2. ATLAS loopback-only with a strong token; `ATLAS_MAX_CONCURRENCY=1`, conservative `MemoryMax`.
3. TLS issued; `nginx -t` passes; no `:8099` location.
4. Health-gate green (both `/health` 200; ATLAS `version.contract == atlas.v1`; GHZ renders).
5. Mind the §6 admission caps and the app-code follow-ups.
