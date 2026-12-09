# ATLAS Quantum Observatory — E2E acceptance suite

Durable Playwright acceptance tests that drive the **real rendered** Quantum Observatory against the
**live** stack and assert **genuine** behaviour (no mocks, no fabricated values).

## Running

The suite targets an already-running stack (it does **not** start any server):

- `atlas-serve` on `:8099`
- GLACIAL backend (`dev_server.py`, dev-anon) on `:8080`
- vite on `:5173`, started with `VITE_DEV_AUTH_BYPASS=1` so `/quantum-observatory` renders without
  Supabase (dev-only, double-gated auth bypass; the backend JWT remains authoritative)

```bash
cd apps/web
npm run e2e          # playwright test  (headless chromium, single worker)
npm run e2e:report   # open the last HTML report
```

Config: `apps/web/playwright.config.ts` (baseURL `http://localhost:5173`, no `webServer`).

## What the browser suite covers (`observatory.spec.ts`)

| Test | Directive | What is asserted (all genuine) |
|------|-----------|--------------------------------|
| **H** | Browser qualification | Page renders; nav shows "Quantum Observatory"; a `<canvas>` exists in the Q-sphere region (R3F 3D); status strip shows Algorithm/Backend/Qubits; Circuit Explorer, Measurement, Verification, Telemetry, and Experiment History cards are present. Screenshot → `__screenshots__/observatory.png`. |
| **A** | Quantum-state accuracy | Auto-loaded genuine GHZ fixture (3q): Verification = **Verified**; State Inspector entropy S(q0) = **1.0000 bits**, norm Σp = **1.000000**; Measurement shows exactly two populated basis states **\|000⟩** and **\|111⟩**, each **0.500000** (read back via bar-selection → State Inspector); Circuit Explorer = **3 gates**. These are the real captured ATLAS values, not fabricated. |
| **D** | Playback independence | Submit a **live qft (3q)**, wait for terminal RECORDED PLAYBACK; the run is **completed** before and after using the playback Pause control (compute is unaffected by pausing); stepping changes the displayed layer label (Q-sphere caption), and the run stays completed. |
| **E** | Persistence + replay | Submit a **live qft (3q)**, **Save current run** into GLACIAL persistence, **reload** the page, confirm the run appears under "Saved experiments (yours · persisted)", **Replay** it → **HISTORICAL REPLAY** badge + populated Q-sphere/State Inspector (record served from GLACIAL storage, independent of ATLAS). Screenshot → `__screenshots__/replay.png`. |

## What is NOT browser-driven — and why (Tests B, C, F, G)

These directive tests are covered by backend **pytest** and frontend **vitest** instead of the browser
E2E. The reason is honest and structural, not a convenience:

### Test B — actual optimization workload (QAOA selection / circuit / convergence)
- **Not E2E because:** the Observatory submit form (`AlgorithmSelector`) targets the `/experiments`
  route only. The `/optimize` path (feature_selection / qubo, with the richer convergence + gradient
  telemetry) is **not yet exposed as a UI submission** — the Submit dropdown offers circuit algorithms
  (qaoa/grover/qft/qpe/durr_hoyer/qae/vqe). Submitting `qaoa` as an experiment does not exercise the
  optimization convergence surface the way the `/optimize` workload does.
- **Covered by:** ATLAS `atlas-optimize` crate tests (`qaoa`, `qaoa_gradient` trajectory + gradient +
  best_params) and the live `/optimize` API round-trip (80-point trajectory), plus the frontend
  convergence view logic. Frontend: `src/features/observatory/api/quantum.test.ts`.

### Test C — classical workload with no fabricated quantum states
- **Not E2E because:** classical-optimization runs are reached via `/optimize` (see Test B), which the
  UI does not currently submit. The honest-rendering guarantee it must prove — *a classical workload
  renders NO Q-sphere of invented amplitudes* — is a pure, deterministic classification decision.
- **Covered by:** `src/features/observatory/api/quantum.test.ts`
  (`classifyExecutionMode` → `classical_optimization` ⇒ no statevector / no Q-sphere). Deterministic at
  the unit layer; a browser render adds no additional signal.

### Test F — streaming resilience (reconnect / duplicate / out-of-order / missing / backend-fail / large payload)
- **Not E2E because:** these are deterministic properties of the stream-reconciliation logic (seq
  dedup, resume-via-cursor, bounded buffer) and of the backend WS proxy. Adversarial out-of-order /
  packet-loss injection against the real socket would require a fault-injecting proxy, which is not a
  browser E2E; a browser cannot deterministically force duplicate/out-of-order frames.
- **Covered by:**
  - Frontend: `src/features/observatory/api/streamLogic.test.ts` (seq dedup, resume cursor `after_seq`,
    out-of-order/duplicate handling, bounded buffer).
  - Backend: `services/api/tests/test_observatory.py` (WS proxy route behaviour, `after_seq` resume
    framing, heartbeat/error frames, unconfigured-adapter honest error-frame-then-close).
  - Large payload: live top-k state relay (resource-aware truncation) exercised by the backend adapter
    tests.

### Test G — security matrix (auth / tenant / ownership / event-authz / artifact-authz / resource limits)
- **Not E2E because:** these are server-side authorization invariants, deterministic at the unit/API
  layer and independent of the rendered page. Driving them through the browser (which here runs under a
  dev-only auth bypass) would be weaker and less complete than asserting them directly against the
  backend boundary with minted tokens carrying real claims.
- **Covered by:**
  - `services/api/tests/test_observatory.py` — every route requires auth (401 unauthenticated);
    forbidden/budgeted-field rejection (typed 400); zero-cost/read-only enforcement; WS handshake
    rejection; upstream-unavailable honest envelope (never fabricated).
  - `services/api/tests/test_observatory_store.py` — owner-scoped persistence; ownership isolation is a
    hard invariant (no method reads/mutates across owners); save/replay/integrity semantics.
  - `services/api/tests/test_authorization.py` — conditional-MFA + centralized authorization gate chain
    (AAL1 cannot perform live ops; AAL2 alone cannot trade; tier does not determine MFA).
  - `services/api/tests/test_service_authz.py` — engine service-authorization (invalid/expired/revoked
    rejected, cross-tenant + wrong-engine rejected, scope enforcement, no privilege escalation).

## Notes

- `__screenshots__/*.png` are committed evidence. `playwright-report/` and `test-results/` are
  git-ignored (see `apps/web/.gitignore`).
- The suite is single-worker and non-parallel (`fullyParallel: false`) because it submits real
  experiments and saves/replays persisted records against one live backend.
