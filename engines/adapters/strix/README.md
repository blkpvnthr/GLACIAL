# STRIX adapter contract (documented; integration GATED, M1)

STRIX is GLACIAL's independent scientific & evidence verification engine. **Not modified
or activated in M1** — contract documented only.

- **Boundary:** GLACIAL backend → STRIX versioned `/v1` HTTP service (`src/strix/service.py`),
  NOT the browser-facing FastAPI `/api/*`. Auth = `Authorization: Bearer <STRIX_INTERNAL_TOKEN>`
  + `X-STRIX-Tenant` / `X-STRIX-User` / `X-STRIX-Role` headers (tenant-isolated, idempotent
  by `tenant:mandate:version`). GLACIAL maps its `tenant_id` → `X-STRIX-Tenant`.
- **Capabilities:** gate on `GET /v1/capabilities` (`research_enabled`, `scheduler_enabled`,
  `real_trading:false`). **Research is disabled by default** (`STRIX_RESEARCH_ENABLED=false`).
- **Verdicts (reuse):** `VerificationOutcome{VERIFIED,CONTRADICTED,INSUFFICIENT_EVIDENCE,
  UNVERIFIABLE,STALE,INVALID_EVIDENCE,INTEGRITY_FAILURE,UNRESOLVED_CONFLICT}`,
  `AdmissionOutcome{ADMITTED,REJECTED,ABSTAINED}`, `EpistemicDisposition`.
- **Scope decision (owner):** financial verification first (works today); **scientific
  verification remains a mandatory product deliverable** — see `docs/STRIX_DOMAIN_EXPANSION.md`.
- **Observatory:** requires STRIX-side work (wire its tested SQLite outbox to emit
  verification events + a relay); currently poll-only. The GLACIAL "STRIX Scientific
  Observatory" route is gated until a real event plane exists — no fabricated verdicts.

**Pin:** a real STRIX tag/commit (e.g. `rc1-v0.1.0`), never the auto-advancing branch HEAD.
Canonical STRIX repo is preserved and untouched.
