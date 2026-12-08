# ATLAS Computational Architecture

Native integration: `engines/adapters/atlas/README.md`, `ATLAS_NATIVE_INTEGRATION.md`, ADR-0005/0006.

ATLAS (Rust workspace, pinned `atlas-m9.1-checkpoint`) provides: exact f64 statevector simulation
(14 gates, extract prob/amp/phase/RDM/entropy, parameter-shift gradients, bounded ~24 qubits),
algorithm families (QAOA/VQE/Grover/QAE/QPE/QFT/Dürr–Høyer/quantum-kernel + classical SA/
BruteForce/Nelder–Mead), adaptive meta-optimization (`atlas-meta`), resource analysis
(`atlas-resource`), versioned telemetry (`atlas-observatory::ObservatoryEvent`), experiment
persistence + replay, and a **fail-closed zero-cost** provider policy (no paid/physical QPUs).

Concurrency: tokio (telemetry bus) + rayon (statevector kernels) + std-thread worker pool. Pure
Rust numerics (no BLAS), ARM64-clean (Metal is macOS-gated). Python interop today is Rust→Python
subprocess (framework SDKs); **C-Engine→ATLAS has no binding yet** → build via persistent-worker
IPC (ADR-0006).

Integration is **gated OFF** until ATLAS M10 (`m10-integration`: `atlas-service`/`atlas-optimize`)
lands compiling to a verified tag with a persistent-worker IPC endpoint + telemetry relay.
C-Engine validates ATLAS outputs before use, with a deterministic native fallback. ATLAS never
authorizes orders and never self-certifies its science (STRIX verification is PENDING). Full crate
maturity matrix: `M0_REPOSITORY_ASSESSMENT.md` §C (ATLAS).
