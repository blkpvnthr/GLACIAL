# GLACIAL Risk Register

| # | Risk | Sev | Status | Mitigation |
|---|---|---|---|---|
| R1 | Live trading regulatory (adviser/automated-trading, market-data licensing, disclosures) | Critical | Open | Live BLOCKED; §31 commercial/regulatory track before any public live; payment never bypasses safeguards |
| R2 | Cross-tenant data leakage | Critical | Mitigated (M1) | DB RLS + backend authz + adapter account checks; verified API+DB; re-verify WS/SSE/cache/agent as built |
| R3 | Owner production accounts exposed to customers | Critical | Mitigated (M1) | `account01/02` never in a tenant account set; tests prove denial |
| R4 | User strategy specs executing arbitrary code | High | Design (M3) | Allowlisted declarative spec + safe compiler; no eval/shell/network/creds (STRATEGY_SPEC doc) |
| R5 | Prompt injection via retrieved research / specs | High | Design | Treat retrieved docs as untrusted data; allowlisted tools; deterministic boundaries; agent cannot grant privileges |
| R6 | ATLAS integration surface absent / tree churn | High | Reconciled | Resolved at `c774e18`; pin `atlas-m9.1-checkpoint`; gated OFF until M10 lands to a tag |
| R7 | Secret exposure (service-role/broker creds) | High | Mitigated | Secrets server-side only; `.gitignore` excludes `.env*`; never in FE/agent/specs; CI secret-scan |
| R8 | Supabase own-project not provisioned | Med | Blocked (external) | Owner must provision GLACIAL's project; schema/auth locally verified against stub/local PG |
| R9 | STRIX scientific domain + event plane unwired | Med | Open | STRIX_DOMAIN_EXPANSION roadmap; Observatory gated until real events exist |
| R10 | `.remember` daemon auto-advances canonical branches | Low | Managed | Pin tags/commits in COORDINATION_MANIFEST; never pin branch HEADs |
| R11 | Logo asset not supplied | Low | **Closed (2026-12-08)** | Owner supplied the official iceberg wordmark; integrated as `public/glacial-logo.png` (lockup) + `public/glacial-mark.png` (emblem) + favicons; placeholder + mis-supplied IP-pyramid removed |
| R12 | Decorative Observatories presenting fake data | Med | Mitigated | Observatories gated to explicit NOT-YET-AVAILABLE; no fabricated telemetry/verdicts |
