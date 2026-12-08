# STRIX Integration

Contract: `engines/adapters/strix/README.md`. Domain roadmap: `STRIX_DOMAIN_EXPANSION.md`.

- Consume via STRIX's versioned `/v1` HTTP service (`src/strix/service.py`) — internal-token +
  `X-STRIX-Tenant/User/Role`; GLACIAL maps `tenant_id → X-STRIX-Tenant`. NOT the browser-facing
  `/api/*`.
- Gate on `GET /v1/capabilities`; research is disabled by default (`STRIX_RESEARCH_ENABLED=false`).
- Reuse verdict enums (`VerificationOutcome`, `AdmissionOutcome`, `EpistemicDisposition`).
- Scientific scope is mandatory (financial first). Observatory needs STRIX-side event-plane work
  (wire the tested SQLite outbox + relay). Gated OFF in GLACIAL until a real event plane exists —
  no fabricated verdicts/citations.
- Pin a real STRIX tag; canonical STRIX repo preserved and untouched.
