# GLACIAL Financial Intelligence — M0 Repository Assessment & Checkpoint

**Verdict basis:** evidence-cited from actual code in four repositories (not READMEs). Read-only.
**Compliance (§34.8):** NO merge / push / deploy / restart / migrate / live-trade / paid-quantum / M1. Production untouched. This document is the M0 deliverable; it does not create the GLACIAL repo (that is M1, pending approval).

---

## A. Executive summary — reconciling the directive against reality

GLACIAL as specified is a 4-engine commercial multi-tenant platform. The M0 reality:

1. **The trading product already exists and is ~95% extraction-ready.** The C-Engine dashboard (built in prior sessions) is a near-standalone module with a single host dependency. The fastest path to a standalone GLACIAL is to lift it, not rebuild it.
2. **The four "engines" are at very different maturity, and three of the directive's core assumptions are false:**
   - **C-Engine** is a hardened *single-operator, 2-account* trading engine — NOT multi-tenant, and it has **no declarative strategy spec** (strategies are hardcoded Python). The "AI agent → spec → backtest" keystone must be built net-new.
   - **STRIX** is a real, well-tested evidence-verification system — but for **financial/market** claims, NOT scientific publications. Its "Scientific Observatory" event plane is unwired.
   - **ATLAS** is a genuine, ARM64-clean Rust quantum-sim/optimization core — but its **C-Engine integration surface (service + binding) does not exist** and its working tree currently doesn't compile.
3. **Commercial substrate (multi-tenancy, billing, tenant isolation, N-account execution) is essentially absent across all repos** and is the largest net-new build.
4. **Live trading is blocked by design** (regulatory + the engine's 3 live gates + account02's deliberate crash-loop). Nothing here changes that.

**Strategic recommendation:** GLACIAL is viable, but sequence it as (i) extract the standalone trading product + tenancy foundation, (ii) build the declarative strategy-spec + spec-driven backtest service (the true product keystone), (iii) integrate STRIX/ATLAS via their *real* contracts behind feature gates, deferring the two Observatories until their engine event-planes are wired. Do not front-load the quantum Observatory or "scientific" verification — both need engine-side work first.

---

## B. Repository baselines (§34.1)

| Repo | Path | Branch @ commit | Tags | WT | Dirty | Deployed/Notes |
|---|---|---|---|---|---|---|
| C-Engine | /Users/blkpvnthr/C-engine | main @ 16f15b7 (auto-advances) | 53 | 12 | 16 | OCI runs df4e678 / `cengine-oci-deploy-v2.1`; +5 local = `.remember` auto-commits |
| BLKPVNTHR-OS | /Users/blkpvnthr/BLKPVNTHR-OS | STRIX @ f7d208f | 19 | 31 | 92 | Vercel + nginx/OCI; trading dash on worktree `blkos-trading-dash` @ 223a139 |
| STRIX | /Users/blkpvnthr/STRIX | feature/rc1-staging-validation @ 14dc139 | 39 | 30 | 160 | tag rc1-v0.1.0=efd0b3a; +28 sibling STRIX-* = branch snapshots (not components) |
| ATLAS | /Users/blkpvnthr/Desktop/ATLAS | m9.1-convergence @ 5eb1492 | 13 | — | 4 | **working tree does not compile** (half-added atlas-optimize); build off HEAD/tag |

Inaccessible/blocked: none (all four reachable). High dirty/worktree counts = active dev + `.remember` auto-commit daemon. OCI SSH verified (read-only).

---

## C. Engine assessments (condensed; full evidence in §B of working notes)

### C-Engine (financial execution + research)
- **Backtest engine IMPLEMENTED** (`cengine/optimization/exits/experiment_matrix.py::_simulate` next-bar entry + both-side costs + conservative fills; `cengine/optimization/validation.py` purged walk-forward + embargo + sealed `HoldoutSeal`; `cengine/certification/backtest.py` causality cert). **But scores a FIXED incumbent** — cannot backtest an arbitrary user strategy. Slippage = flat bps (no impact model); survivorship/calendar PARTIAL. `trust_backtest.py` = ETF-weight allocator (fixed universe). 228 test files.
- **Strategy spec = MISSING (keystone gap).** Strategies are hardcoded Python classes + literal configs in `trade.py:343,868`. No YAML/JSON/StrategySpec/loader. → NEW constrained spec schema + safe compiler onto existing `*Config`/`FAMILY_SPECS`.
- **Risk** = engine-global flat `RiskLimits` (C++); no per-strategy/declarative risk → NEW layer.
- **Market data/universe/scanner/warmup** = strong REUSE/REFACTOR (`universe.py`, `canonical_universe.py`, `membership.py`, `market_scan/`, `historical_*`).
- **Account model = hardcoded 2-account** (`instance_config.py VALID_ACCOUNTS`, fails closed; `*2` env creds; per-account systemd). Isolation primitives excellent + tested (`tests/multi_account/`) → REFACTOR to tenant-keyed registry.
- **Commercial: auth PARTIAL** (opsgateway Supabase-JWT + per-account allow-list, only in `fronend` worktree). MISSING: multi-tenancy, billing, user mgmt, RBAC. Main engine is headless single-operator (zero auth).

### STRIX (verification)
- Real + well-tested (258 test files, ~42k LoC, mypy strict, CI). Evidence-graph admission engine, temporal/reproducibility/contradiction machinery IMPLEMENTED. Verdict enums reusable (`VerificationOutcome`, `AdmissionOutcome`, `EpistemicDisposition`).
- **Domain = financial/market, NOT scientific.** Only end-to-end verifier = `PROFITABILITY_CHANGE`. Scholarly connectors = STUB (fake-only). 6/11 admission predicates unwired.
- **GLACIAL boundary = `src/strix/service.py` `/v1/*`** (internal-token + `X-STRIX-Tenant/User/Role`, tenant-isolated, idempotent) — **disabled by default** (`STRIX_RESEARCH_ENABLED=false`). Request = `ResearchMandate` (market-research shaped). The FastAPI `/api/*` (Supabase-JWT, serves React SPA) is browser-facing, not the GLACIAL entry.
- **Observatory event plane = SCAFFOLD**: tested SQLite outbox exists but is not wired to the pipeline; UI is poll-based, no SSE. Scholarly KG = ABSENT (generic evidence graph only).

### ATLAS (Rust quantum computing infra)
- Computational core M0–M9.1 = IMPLEMENTED, pure-Rust, ARM64-clean, ~250 tests + criterion benches + classical baselines. Crates: core/opt/quantum/twin/observatory/experiment/algorithms/interop/workload/meta/resource/provider/sim/verify/cli.
- Quantum sim = exact f64 statevector (14 gates, extract prob/amp/phase/RDM/entropy, parameter-shift gradients), bounded by `atlas-twin` (24 qubits/256MiB default); MPS implemented but not yet selector-wired. Algorithm families (QAOA/VQE/Grover/QAE/QPE/QFT/DH/qkernel) genuinely implemented + validated. `atlas-meta` adaptive engine real. Provider = **fail-closed zero-cost** (no paid/physical QPU). `atlas-verify` → STRIX = PENDING (never fabricates).
- **Telemetry (`atlas-observatory`) = real** versioned event bus (14 payload variants incl. Amplitudes→Q-sphere, OptimizationConvergence, CircuitDefined) over bounded Tokio-mpsc — **but no tenant/workload_id fields**.
- **BLOCKERS:** (1) no service layer (`atlas-service` = types only, no HTTP/WS); (2) **no C-Engine binding** (no PyO3; only Rust→Python subprocess — wrong direction); (3) **working tree doesn't compile** (build off HEAD/tag); (4) no real scheduler/multi-tenancy; (5) ARM64 risk = optional Python wheels (qiskit-aer/qsimcirq) not the Rust; (6) scale ceiling ~24 exact qubits.

### BLKPVNTHR-OS (host of the current frontend)
- Trading dashboard ~95% decoupled: ONE host import (`@/lib/supabase/client`). Own shell/UI/theme/store/client. Extraction = lift `src/features/trading/` + copy `src/lib/supabase/*` + repoint 3 env vars + swap 1 branding string + replace 3 NAV_EXTERNAL links.
- Reusable EXTRACT patterns: finance_model auth skeleton (`supabase_jwt.py` 503-not-401, `deps.py`, `roles.py`), `alpaca-proxy` risk-gate edge fn, `strix-research` proxy pattern, shadcn UI kit, `demo_requests`.
- GLACIAL NEW: own Supabase project; tenants table + tenant-scoped RLS (today ALL RLS owner-based; `strix_research_*` has tenant_id column but owner-based policy); billing (zero stripe/subscription in migrations); per-tenant brokerage; watchlist/prefs tables; prod `/trading-api` nginx; GLACIAL branding.
- MUST LEAVE: Brain/graph, CFO/admin console, research engine, OS shell, shared Supabase project, OCI nginx.

---

## D. Consolidated capability & verification matrix (§34.7 #4)

Verification tiers: IMPL=implemented, FX=fixture/unit-verified, SIM=simulation, INT=integration, OPS=operationally-verified, BLK=blocked, —=not implemented, N/A.

| Platform capability | C-Engine | STRIX | ATLAS | BLKPVNTHR-OS | GLACIAL action |
|---|---|---|---|---|---|
| Trading dashboard (overview/positions/orders/terminal) | IMPL/OPS (opsgateway, verified live OCI) | — | — | IMPL (FE) | EXTRACT |
| Backtest engine (costs/CV/holdout/causality) | IMPL/FX | — | — | — | REFACTOR + wrap as service |
| Arbitrary-strategy backtest | — | — | — | — | **NEW** |
| Declarative strategy spec + compiler | — | — | — | — | **NEW (keystone)** |
| Market data / universe builder | IMPL | — | — | — | REFACTOR |
| Risk enforcement (global) | IMPL/OPS | — | — | server-side (alpaca-proxy) | REUSE + per-tenant layer NEW |
| Scientific/evidence verification | — | IMPL/FX (financial domain) | internal only | — | INTEGRATE via /v1 (gated) |
| Scholarly ingestion / science KG | — | STUB | — | — | **NEW** (or descope) |
| Quantum/optimization computation | native C++/Metal | — | IMPL/FX (Rust) | — | INTEGRATE (needs ATLAS service/binding NEW) |
| Computational telemetry/Observatory | — | SCAFFOLD (outbox unwired) | IMPL event bus (no tenant) | — | wire event-plane NEW |
| Conversational AI agent | — | LLM research agent (needs key) | — | — | **NEW** |
| Multi-tenancy / isolation | — (2-account) | /v1 tenant-isolated | — | owner-based RLS | **NEW** (biggest substrate gap) |
| Billing / subscription | — | — | — | — | **NEW** |
| Auth / RBAC | PARTIAL (opsgateway) | /v1 token + FastAPI JWT | — | Supabase + admin_roles | EXTRACT + extend |
| Autonomous paper deployment | IMPL (engine runs persistently) | — | — | — | REFACTOR (tenant-scoped) |
| Live trading | BLK (3 gates, regulatory) | — | — | BLK (deny-switch) | BLK (keep) |

---

## E. Dependency matrix (§34.7 #3) — what GLACIAL depends on, and the coupling risk

| GLACIAL needs | Provided by | Mechanism | Coupling | Risk |
|---|---|---|---|---|
| Trading data/exec | C-Engine (opsgateway + engine) | HTTP/WS `/trading-api` + inbox relay | External, env-driven | LOW (already decoupled) |
| Auth session | Supabase (own project) | JWT bearer | env `VITE_SUPABASE_*` | LOW (copy client, own project) |
| Verification | STRIX | `/v1` internal-token HTTP | `STRIX_RESEARCH_SERVICE_URL`+token, caller-side | MED (disabled-by-default, financial domain, no events) |
| Computation | ATLAS | **none yet** (needs service/binding) | — | **HIGH (integration surface absent; tree won't compile)** |
| Broker | Alpaca | REST (paper/live) | per-tenant creds (encrypted) | MED (live=regulatory BLK) |
| Billing | Stripe (candidate) | API | — | MED (net-new) |

---

## F. Target architecture (reconciled, §34.7 #7) & integration boundaries (#8–#11)

GLACIAL = own repo (monorepo: apps/web + services/{api,agent,backtesting,deployment} + engines/adapters/{cengine,strix,atlas} + packages/schemas + infrastructure). Consume engines through **versioned adapters**, never fork them.

- **C-Engine adapter:** HTTP/WS to the opsgateway (observability + manual-order inbox). For spec-driven backtests, a NEW C-Engine backtest service wrapping `cengine/optimization` + `certification`, fed by the NEW strategy-spec compiler. Account model REFACTORed to tenant-keyed registry (preserve isolation primitives + single-writer lease). Recommendation: **separate GLACIAL tenant engine processes**, never co-tenant on account01/account02.
- **STRIX adapter:** call `/v1/*` (internal-token + `X-STRIX-Tenant`), gate on `/v1/capabilities`. Reuse verdict enums. Observatory requires STRIX-side NEW: wire the existing outbox to emit `MonitoredEventType`/`AdmissionDecision` + a relay. Defer "scientific" domain (financial verification works today).
- **ATLAS adapter:** **Native-integration recommendation** → do NOT attempt PyO3 now. Two options: (a) finish `atlas-service` (axum HTTP/WS) + call it from the GLACIAL computation service (clean process isolation, matches "isolated async services for long-running workloads"); or (b) in-process Rust via a new `atlas-ffi`/PyO3 crate around `atlas-optimize`'s `OptimizationRequest/Result` for latency-sensitive calls. **Prerequisite: land M10 compiling.** Until then, ATLAS is NOT integration-ready — treat as a Phase-IV dependency, feature-gated OFF.

**Workload delegation matrix (C-Engine→ATLAS, §34.7 #12)** — candidates, each gated on ATLAS integration existing + numerical-correctness + classical-baseline:
portfolio allocation (QAOA/QUBO ↔ classical MVO baseline), parameter optimization (meta-engine ↔ Nelder-Mead/SA), Monte-Carlo/stochastic inference, covariance/matrix ops. **Do not delegate to increase utilization**; C-Engine must validate ATLAS outputs + fall back to its native path on unavailability (its existing GPU/CPU fallback pattern applies).

**Resource isolation (§34.7 #13):** separate compute pools — financial execution (existing OCI, untouched) | backtesting | AI agent | STRIX | ATLAS classical | ATLAS quantum-sim | research ingestion. ATLAS quantum sims (memory-heavy) must never share the live-trading host (echoes §7.9). Keep account01/02 on their current host, isolated.

---

## G. Lifecycles (§34.7 #17–19), telemetry (#20), observatories (#21–22), security (#23), lakehouse (#16)

- **Strategy lifecycle:** adopt the directive's DRAFT→…→LIVE_DEPLOYED with NOT_APPLICABLE/UNAVAILABLE for optional stages; separate state machines for dev / verification / computation / backtest / deployment / orders (C-Engine already has order + execution-acceptance state machines to reuse).
- **Verification lifecycle:** map to STRIX `AdmissionOutcome`/`VerificationOutcome` (real). **Computational lifecycle:** the directive's SUBMITTED→…→COMPLETED exists only in ATLAS's uncommitted scaffold → NEW (build in the GLACIAL computation service, not inside ATLAS).
- **Telemetry contracts:** reuse ATLAS `ObservatoryEvent` (add tenant/workload_id envelope at the adapter) + STRIX outbox schema; C-Engine journald/audit events already feed the Engine Terminal.
- **Observatories:** ATLAS Quantum Observatory ← `atlas-observatory` events (Amplitudes→Q-sphere) **once a service/relay exists**; STRIX Scientific Observatory ← wired outbox **once a producer exists**. Both are **real-data-gated**; do not ship decorative versions.
- **Multi-tenant security model:** own Supabase project; `tenants` + `tenant_id` on every row + **tenant-scoped RLS** (today owner-based); encrypted per-tenant brokerage creds (never exposed; reuse alpaca-proxy pattern); tenant-scoped workers/streams/artifacts; prevent cross-tenant leakage in WS/SSE/cache/agent-context/lakehouse. **Never expose the owner's account01/account02 to any customer.** Enforce entitlements server-side.
- **Lakehouse (Bronze/Silver/Gold):** C-Engine (`cengine/lakehouse`) and STRIX (`document_lakehouse`, medallion) both already implement medallion patterns → REUSE/REFACTOR with tenant partitioning + governance (lineage, invalidation, supersession). Separate PERSONAL memory (tenant-private) from institutional Gold (verified).

---

## H. Blockers & risk register (§34.7 #27–28)

| # | Blocker / risk | Severity | Owner-action |
|---|---|---|---|
| 1 | Live trading regulatory (adviser/automated-trading, market-data licensing, disclosures) | CRITICAL | Keep live BLOCKED; legal/compliance track (§31) before any public live |
| 2 | ATLAS integration surface absent + tree doesn't compile | HIGH | Land M10 (atlas-service/atlas-optimize) compiling off a tag before any ATLAS integration; feature-gate OFF meanwhile |
| 3 | No declarative strategy spec / arbitrary-strategy backtest | HIGH | Build spec schema + safe compiler + spec-driven backtest service (product keystone) |
| 4 | Multi-tenancy/billing/isolation essentially absent | HIGH | Net-new tenancy substrate (own Supabase project, tenant RLS, Stripe) |
| 5 | C-Engine hardcoded 2-account model | MED | REFACTOR instance_config → tenant-keyed registry; preserve isolation + lease |
| 6 | STRIX domain = financial not scientific; Observatory unwired; disabled by default | MED | Use financial verification via /v1; descope "scientific" or fund STRIX connectors+event-plane |
| 7 | Security: user-generated strategy specs must not execute arbitrary code; prompt-injection | HIGH | Allowlisted spec compiler + deterministic boundaries; treat retrieved docs as untrusted |
| 8 | `.remember` daemon auto-commits/advances main | LOW | Pin integration targets to tags, not branch HEADs |
| 9 | account02 live crash-loop (operator-gated) | INFO | Pre-existing, by design; not a GLACIAL defect; do not touch |

---

## I. Revised roadmap (§34.7 #29) — key deviations from the proposed sequence

The proposed M0–M18 is sound; M0 reconciliation changes emphasis:
- **Pull the strategy-spec + spec-driven backtest service forward** (it's the product keystone and gates M4/M5/M7). Make it M2/M3-adjacent, not implied by M2.
- **Defer both Observatories** (M11 STRIX, M13 ATLAS) until their engine event-planes are wired — otherwise they can only be decorative (directive forbids that).
- **Gate ATLAS (M3/M12/M13) behind "M10 lands compiling + a service/binding exists."** Treat as Phase-IV; do not block Phase-I/II on it.
- **Treat STRIX "scientific" scope as optional** — ship financial verification first; fund scholarly connectors only if the science-verification product is committed.
- Phase-I (extraction + tenancy + C-Engine integration + spec/backtest) is the commercially critical path and is highly achievable from existing assets.

---

## J. M1 acceptance criteria (§34.7 #30) — proposed, pending approval

M1 = "Independent GLACIAL foundation." Acceptance (all evidence-backed, no mock-only):
1. **Standalone GLACIAL git repo** created (own lifecycle), with the trading dashboard EXTRACTED (`src/features/trading/` lifted), building (`tsc -b && vite build` green) and rendering `/overview` against the live C-Engine gateway over the env-driven `VITE_TRADING_API_BASE` — with zero `@/` host imports remaining and BLKPVNTHR branding removed.
2. **Own Supabase project** wired (own URL/anon key); sign-in works; no dependency on the BLKPVNTHR.OS project; BLKPVNTHR.OS remains fully operational (verified untouched).
3. **Tenant foundation:** `tenants` + `tenant_id` + tenant-scoped RLS on GLACIAL tables; a two-tenant isolation test proving no cross-tenant read (DB + API + WS).
4. **Independent CI/CD** (lint/typecheck/test/build) + own Vercel project (preview deploy) + own backend service skeleton (FastAPI, Supabase-JWT auth extracted from finance_model pattern).
5. **Config/secrets** isolated (own env), documented; no secrets in code/logs/specs.
6. Docs: GLACIAL_PRODUCT_SPECIFICATION, TARGET_ARCHITECTURE, EXTRACTION_PLAN, MULTI_TENANT_SECURITY_MODEL, ACCEPTANCE_LEDGER updated.
7. Recovery checkpoint + M1 tag; C-Engine/STRIX/ATLAS/BLKPVNTHR.OS repos preserved, unmerged, unmodified.

**M1 does NOT include:** AI agent, spec compiler, STRIX/ATLAS integration, billing, live trading (later milestones).

---

## K. M0 CHECKPOINT — STOP for approval

Per §34.8 this is the stop point. Requesting approval to proceed to M1 as scoped in §J, and decisions on: (1) STRIX scientific vs financial scope; (2) whether ATLAS/Observatories are in near-term scope (recommend defer); (3) confirmation to create a standalone GLACIAL repo. No implementation, merge, deploy, or production change will occur without that approval.
