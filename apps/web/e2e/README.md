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
| **A (phase)** | Relative-phase rendering | Bundled genuine capture **custom H·S on 1 qubit → (\|0⟩+i\|1⟩)/√2**; State Inspector renders the genuine relative phases — **\|1⟩ = 1.5708 rad (π/2)** and **\|0⟩ = 0.0000 rad** — proving phase (not just probability) is rendered. Screenshot → `__screenshots__/phase.png`. |
| **B** | Quantum optimization via UI | Switch to **Optimization**, select **qaoa_gradient**, submit the default QUBO; the Optimization Workspace shows the genuine **qaoa_gradient** result: objective **-2.000000**, optimality gap **0.0000**, and a rendered convergence trajectory. Screenshot → `__screenshots__/optimize_quantum.png`. |
| **C** | Classical optimization via UI | Submit **exact** optimization; the workspace shows the **CLASSICAL · NO QUANTUM STATE** badge and the genuine objective **-2.000000**, and the centre column renders **no Q-sphere `<canvas>`** (no fabricated quantum state). |
| **D** | Playback independence (quantum) | Submit a **live qft (3q)**, wait for terminal RECORDED PLAYBACK; the run is **completed** before and after using the playback Pause control; stepping changes the displayed layer label; the run stays completed. |
| **D (active)** | Active-computation independence | Submit a **paced qaoa_gradient** run (genuine trajectory streamed over ~10s). While ATLAS is **still running**, Pause the visualization: the **backend event counter keeps advancing** (poll proves it increases) while the **displayed trajectory stays frozen**; Resume → the run reaches terminal RECORDED PLAYBACK. A completed-and-static run would not pass this. |
| **E** | Persistence + replay | Submit a **live qft (3q)**, **Save current run** into GLACIAL persistence, **reload** the page, confirm the run appears under "Saved experiments (yours · persisted)", **Replay** it → **HISTORICAL REPLAY** badge + populated Q-sphere/State Inspector (record served from GLACIAL storage, independent of ATLAS). Screenshot → `__screenshots__/replay.png`. |
| **H (optimization)** | Optimization controls | Optimization editor renders with **LIVE CAPABILITIES** (discovered from ATLAS) and a genuine formulation preview; **Comparative Benchmark** runs exact vs qaoa_gradient on the same problem and renders both rows + the exact reference. Screenshot → `__screenshots__/benchmark.png`. |
| **G (boundary)** | Browser trust boundary | During normal operation + a submit, **zero** browser requests reach the ATLAS origin (`:8099`) — the ATLAS URL/token stay server-side (proven by capturing all page requests). |

## What is NOT fully browser-driven — and why (Test F, and the auth half of Test G)

These remaining facets are covered by backend **pytest** and frontend **vitest** instead of the browser
E2E. The reason is honest and structural, not a convenience:

> **Tests B and C are now browser-driven (CP6)** — see the table above. The `/optimize` path is
> exposed as a first-class UI submission (the **Optimization** tab + math-problem editor), so the
> genuine quantum-optimization convergence (B) and the classical-no-Q-sphere guarantee (C) are now
> asserted against the real rendered page. The unit/API coverage below is retained as defence in depth.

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
- **Partly browser-driven:** the trust-boundary half (the browser never reaches ATLAS directly) IS a
  browser test — see **Test G (boundary)** above. The remaining auth/tenant-isolation invariants are
  **Supabase-gated** (no live Supabase project here; the browser runs under a dev-only, double-gated
  bypass that grants nothing server-side) and are asserted directly against the backend boundary with
  minted tokens carrying real claims — stronger and more complete than a dev-bypass browser run.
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
