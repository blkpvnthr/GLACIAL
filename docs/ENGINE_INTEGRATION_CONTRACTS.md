# Engine Integration Contracts (index)

GLACIAL consumes each engine through a documented, versioned adapter boundary. Every engine
payload is wrapped in the GLACIAL ownership envelope (`packages/schemas/envelope.schema.json`)
adding `tenant_id`/`workload_id`.

| Engine | Contract | Mechanism | M1 status |
|---|---|---|---|
| C-Engine | `engines/adapters/cengine/README.md`; `CENGINE_INTEGRATION.md` | backend-mediated read-only HTTP to the opsgateway; adapter in `services/api` | implemented (fixture); live = authorized |
| STRIX | `engines/adapters/strix/README.md`; `STRIX_INTEGRATION.md`; `STRIX_DOMAIN_EXPANSION.md` | `/v1` internal-token HTTP + `X-STRIX-*` headers; verdict enums reused | documented, gated OFF |
| ATLAS | `engines/adapters/atlas/README.md`; `ATLAS_NATIVE_INTEGRATION.md`; `ATLAS_COMPUTATIONAL_ARCHITECTURE.md` | persistent-worker IPC (ADR-0006); `OptimizationRequest/Result` + `ObservatoryEvent` | documented, gated OFF |

Schemas: `packages/schemas/{envelope,strategy-spec}.schema.json`. Engines are never modified or
activated from GLACIAL; integrations are behind feature gates and pinned to verified tags
(`COORDINATION_MANIFEST.md`).
