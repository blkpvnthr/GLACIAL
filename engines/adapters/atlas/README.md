# ATLAS adapter contract (documented; integration GATED, M1)

ATLAS is GLACIAL's Rust-native quantum scientific computing infrastructure behind
C-Engine. **Not modified or activated in M1** — contract + mechanism decision documented.

## Integration mechanism (owner correction, ADR-0006)

Preferred initial C-Engine↔ATLAS boundary is a **persistent Rust computational worker over
local IPC (Unix domain socket), framed request/response** — NOT PyO3, NOT a public HTTP
server. A new Rust subprocess per request is avoided; the runtime is never exposed to the
public internet. GLACIAL's backend may expose authenticated HTTP/SSE/WS to customers and a
separately authorized telemetry relay to the ATLAS Quantum Observatory, without ATLAS being
a public web service.

```
GLACIAL FE → GLACIAL backend → C-Engine → versioned computational adapter
           → persistent-worker IPC → ATLAS Rust runtime → workers/backends
```

## Contracts (reconciled from actual code)

- **Computational request/result:** `atlas-optimize::OptimizationRequest/Result` (M10;
  "ATLAS never accesses raw datasets — the caller supplies train-only coefficients").
- **Telemetry events:** `atlas-observatory::ObservatoryEvent` (`schema_version`, `sequence`,
  `wall_clock_ns`, 14 payload variants incl. `Amplitudes`→Q-sphere, `OptimizationConvergence`,
  `CircuitDefined`, `AlgorithmSelected`). GLACIAL adds a `tenant_id`/`workload_id` envelope
  (ATLAS events carry only a sequence; no tenant today).
- **Provider policy:** fail-closed zero-cost ($0 default; paid/physical QPUs disabled).
  Quantum = exact classical simulation + optional framework simulators, never real hardware.

## Reconciliation + pin (ADR-0005)

The M0 "working tree does not compile" state is **resolved**: `m9.1-convergence` HEAD
(`c774e18`) is clean and its committed `Cargo.toml` is the 14-member workspace. The M10
service/IPC work (`atlas-optimize`, `atlas-service`) is on the separate **`m10-integration`**
branch and has not landed to a tag. **Pin GLACIAL integration to tag `atlas-m9.1-checkpoint`**
for the computational core; track `m10-integration` for the IPC/service layer. Do NOT pin to
auto-advancing branch HEADs. ATLAS stays **feature-gated OFF** until M10 lands compiling to a
verified tag with a persistent-worker IPC + telemetry relay.

Canonical ATLAS repo is preserved and untouched.
