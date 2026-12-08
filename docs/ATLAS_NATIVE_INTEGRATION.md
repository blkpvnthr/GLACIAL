# ATLAS Native Integration (persistent-worker IPC)

Owner correction to the M0 recommendation: prefer a **persistent Rust computational worker over
local IPC (Unix domain socket), framed request/response** over PyO3 or a public HTTP server.

## Why
- **Persistent** worker → no new Rust subprocess per request (the current `atlas-interop` bridge
  spawns Python per call; the inverse boundary for C-Engine→ATLAS must not repeat that).
- **Local IPC (UDS)** → the computational runtime is never exposed to the public internet;
  GLACIAL's backend exposes authenticated HTTP/SSE/WS to customers and a separately authorized
  telemetry relay to the Observatory, without ATLAS being a public service.
- **Framed, versioned contracts** → `atlas-optimize::OptimizationRequest/Result` + the
  `atlas-observatory::ObservatoryEvent` stream, with a GLACIAL tenant/workload envelope added at
  the adapter.

## Mechanism selection (to validate with benchmarks before committing)
Evaluate per workload: persistent worker, UDS, framed protocol, async execution, bounded request
queue, worker lifecycle, cancellation, timeouts, backpressure, resource isolation, event
streaming, deterministic fallback. Select by latency/throughput/isolation/correctness evidence;
record in ADR-0006. PyO3/HTTP are not introduced speculatively.

## Prerequisites (gated OFF until met)
1. ATLAS M10 (`atlas-service`/`atlas-optimize` on `m10-integration`) lands **compiling** to a
   verified tag. (M0's compile break is resolved at `c774e18`; M10 itself is not yet tagged.)
2. A persistent-worker IPC endpoint + framed protocol exists and is benchmarked on ARM64.
3. A telemetry relay drains `ObservatoryEvent` → GLACIAL (adding tenant/workload identity).
4. Numerical correctness + classical baselines verified (ATLAS already ships these via
   `atlas-verify` + criterion benches); C-Engine validates ATLAS outputs before use, with a
   deterministic native fallback when ATLAS is unavailable.

## Scope boundaries
ATLAS never authorizes orders. Quantum = exact classical simulation + optional framework
simulators (fail-closed zero-cost; no paid/physical QPUs). Independent verification via STRIX is
PENDING (`atlas-verify::submit_to_strix` errors rather than fabricating). Canonical ATLAS repo is
preserved and untouched by GLACIAL.
