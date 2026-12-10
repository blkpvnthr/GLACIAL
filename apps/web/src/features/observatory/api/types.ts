/**
 * Versioned GLACIAL ↔ ATLAS Quantum-Observatory contract (v1).
 *
 * This mirrors the ACTUAL `atlas-service` wire DTOs (crates/atlas-service/src/model.rs) as
 * reconciled against the running engine — NOT the original directive's proposed event contract
 * (which did not exist in ATLAS). GLACIAL consumes ATLAS strictly through this versioned
 * interface; computation stays in ATLAS. Fields ATLAS does not (yet) provide are explicitly
 * optional/null — the Observatory never fabricates missing computational data.
 *
 * Reconciliation notes (see reports): full amplitudes/phases/per-layer snapshots are delivered
 * by REST `GET /runs/{id}.result` (≤12 qubits full; >12 truncated); the WebSocket carries only
 * bounded lifecycle/layer/trajectory/evidence events. Basis-state labels are NOT serialized by
 * ATLAS — derive them little-endian from the array index (see quantum.ts).
 */

export const OBSERVATORY_CONTRACT_VERSION = 'glacial-atlas-observatory-1.0.0'

// ─── lifecycle ────────────────────────────────────────────────────────────────────────
export type RunStatus =
  | 'submitted' | 'validating' | 'queued' | 'running' | 'verifying'
  | 'completed' | 'failed' | 'cancelled' | 'rejected'

export const TERMINAL_STATUSES: readonly RunStatus[] = [
  'completed', 'failed', 'cancelled', 'rejected',
]
export function isTerminal(s: RunStatus): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(s)
}

/** How the observable information was produced — drives adaptive UI + honest labelling (§13). */
export type ExecutionMode =
  | 'statevector_simulation' // exact complex amplitudes + analytic probabilities
  | 'density_matrix'         // mixed states / modeled noise
  | 'matrix_product_state'   // bounded bond dimension
  | 'shot_sampled'           // sampled measurement distribution (empirical frequencies)
  | 'classical_optimization' // variables/objective/convergence — NO quantum state
  | 'unknown'

/** The three explicit Observatory modes (directive). */
export type ObservatoryMode = 'live_execution' | 'recorded_playback' | 'historical_replay'

// ─── circuit ─────────────────────────────────────────────────────────────────────────
export interface GateView {
  op: string          // mixed-case: H,X,Y,Z,S,T,Rx,Ry,Rz,Phase,Cx,Cz,Rzz,Cp
  qubits: number[]    // flat index list (controls first for controlled gates)
  params: number[]    // scalar radians
}
export interface CircuitView {
  n_qubits: number
  gates: GateView[]   // depth/gate_count derived from gates.length
}

// ─── quantum state (per-layer + final) ─────────────────────────────────────────────────
export interface StateView {
  amplitudes: Array<[number, number]> // [re, im] per retained basis state
  probabilities: number[]             // |amp|^2 per retained basis state
  phases: number[]                    // arg(amp) in radians per retained basis state
  truncated: boolean
  // Resource-aware top-k (ATLAS WS3): when truncated, the arrays above hold only the retained
  // highest-probability states and basis_indices gives their GLOBAL basis index (same order).
  basis_indices?: number[]
  omitted_probability_mass?: number   // 1 − Σ(retained); states are NEVER renormalized
}
export interface LayerView extends StateView {
  index: number
  label: string                       // e.g. "initial |0…0⟩", "after H [0]"
  entanglement_entropy: number        // bipartite, qubit 0 vs rest, bits
}

/**
 * Resource-aware representation metadata (ATLAS WS3 top-k extension). Optional for
 * forward-compat: when absent, interpret `StateView.truncated` as all-or-nothing (legacy
 * ≤12-qubit behavior). When present, the arrays hold only the retained (top-k) basis states.
 */
export interface RepresentationDetail {
  mode: 'full' | 'top_k' | 'marginal' | 'omitted'
  kept: number
  total: number
  retained_probability_mass: number
  omitted_probability_mass: number
  basis_indices?: number[] // explicit indices for the retained basis states (top_k)
}

// ─── verification + result ─────────────────────────────────────────────────────────────
export interface VerificationView {
  method: string
  reference: string
  error: number | null
  verdict: string      // e.g. "Verified"
  evaluator: string    // e.g. "atlas_local_harness" — NOT independent STRIX
  notes: string
}

/** Seeded measurement sampling (ATLAS WS3 extension). Absent on exact-only runs. */
export interface MeasurementView {
  requested_shots: number
  executed_shots: number
  counts: Record<string, number>        // basis-label -> count
  frequencies: Record<string, number>   // basis-label -> empirical frequency
  basis: string                         // e.g. "computational"
  seed: number | null
  sampling_uncertainty: number | null   // e.g. max stderr
  max_total_variation_vs_exact: number | null
}

/** Optimization trajectory (from /optimize observables; richer fields when ATLAS exposes them). */
export interface OptimizationTrajectoryPoint {
  iter: number
  objective: number
  gradient_norm?: number | null
  parameters?: number[] | null
}
/** A single hard-constraint satisfaction record (ATLAS OptimizationResult.constraint_reports). */
export interface ConstraintReport {
  name: string
  satisfied: boolean
  detail: string
}
export interface OptimizationView {
  selected_algorithm?: string
  selection_rationale?: string
  objective_value?: number | null
  optimality_gap?: number | null
  convergence?: string               // "optimal"|"converged"|"budget_exhausted"|"failed"
  termination_reason?: string | null
  trajectory: OptimizationTrajectoryPoint[]
  // Richer genuine fields extracted from the ATLAS OptimizationResult (never fabricated):
  best_params?: number[] | null
  solution?: unknown                 // free-form (selected indices / weights / assignment)
  constraints_satisfied?: boolean | null
  constraint_reports?: ConstraintReport[]
  backend?: string | null
  runtime_ms?: number | null
  provenance?: string | null
  qualification_note?: string | null
}

// ─── mathematical-optimization submission (CP6; mirrors ATLAS atlas.optimize.v1 request) ───
/** Objective sense. */
export type ObjectiveSense = 'minimize' | 'maximize'

/**
 * A math-optimization request forwarded to ATLAS `POST /optimize` through the GLACIAL proxy. The
 * ``objective`` is a type-tagged ATLAS Objective (qubo / feature_selection / continuous /
 * multi_objective / expert_weight / registered). ``budgets.external_spend_usd`` is ALWAYS 0 — the
 * backend proxy pins it regardless and rejects any nonzero spend (zero-cost policy).
 */
export interface OptimizationRequest {
  workload: string                                   // an ATLAS OptimizationKind (snake_case)
  objective: Record<string, unknown>                 // type-tagged ATLAS Objective
  permitted_algorithms?: string[]                    // empty / omitted ⇒ ATLAS auto-selects
  seed?: number
  budgets?: { runtime_ms?: number; memory_bytes?: number; external_spend_usd: 0 }
  experiment_id?: string
  input_fingerprint?: string
  reproducibility?: Record<string, unknown>
  // Opaque (to ATLAS) partition/stream metadata. The Observatory uses
  // `{observatory_stream:{pacing_ms}}` to request PACED per-iteration streaming of the genuine
  // trajectory (long-running live observation); ATLAS clamps the pacing (admission-safe).
  partition_metadata?: Record<string, unknown>
  contract?: string
}

/** ATLAS-discovered optimization capabilities (GET /optimize/capabilities). Never hardcoded. */
export interface OptimizeCapabilities {
  contract?: string
  algorithms: string[]        // e.g. exact, greedy, simulated_annealing, qaoa, nelder_mead_multistart
  kinds: string[]             // workload families (feature_selection, multi_objective, …)
  objectives: string[]        // qubo, feature_selection, continuous, multi_objective, …
  compute_endpoints?: string[]
  data_access?: string
}

export interface RunResult {
  n_qubits: number
  circuit: CircuitView
  requested_backend: string
  selected_backend: string
  executing_backend: string
  requested_representation: string
  selected_representation: string
  actual_representation: string
  precision: string                  // "complex64" | "complex32" | ...
  layers: LayerView[]                // per-circuit-step snapshots (≤48, strided)
  final_state: StateView
  observables: Record<string, unknown>
  verification: VerificationView | null
  cost_usd: number                   // always 0.0 (zero-cost fail-closed)
  evidence_hash: string | null
  provenance: string
  // GLACIAL-normalized / ATLAS-extension fields (optional, forward-compat):
  representation_detail?: RepresentationDetail | null
  measurement?: MeasurementView | null
  optimization?: OptimizationView | null
}

export interface ExperimentRequest {
  algorithm: string                  // ghz|bell|qft|qaoa|vqe|grover|custom
  qubits: number                     // 1..=20 (ATLAS cap)
  params?: Record<string, unknown>
  backend?: string                   // native|rust.statevector|qiskit.aer|cirq.*|pennylane.*
  representation?: string            // auto|exact_statevector|complex32|metal_gpu|density_matrix|mps
  precision?: 'f64' | 'f32'
  seed?: number
  shots?: number
  record_layers?: boolean
}

export interface RunRecord {
  run_id: string
  kind: 'experiment' | 'optimization'
  status: RunStatus
  request: ExperimentRequest | Record<string, unknown>
  created_ms: number
  updated_ms: number
  started_ms: number | null
  completed_ms: number | null
  error: { code: string; message: string } | null
  result: RunResult | null
}

// ─── capability discovery (from /algorithms,/backends,/representations,/hardware) ───────
export interface AlgorithmInfo {
  id: string
  description: string
  family: string
  maturity: string          // "verified" etc.
  viz_profile: string       // ATLAS-provided UI hint ("qaoa","grover",…)
  backend_compat: string[]
  problem_compat?: string[]
  measurement?: string
  version?: string
}
export interface BackendInfo {
  id: string
  name: string
  execution_kind: string    // "simulation"
  cost_class: string        // "local_free"
  enabled: boolean
  status: string
}
export interface RepresentationInfo {
  id: string
  precision: string
  maturity: string
  note: string
}
export interface Capabilities {
  algorithms: AlgorithmInfo[]
  backends: BackendInfo[]
  representations: RepresentationInfo[]
  hardware: Record<string, unknown> | null // { profile, metal, note } — cpu/metal probe
  native_always_available: string          // "rust.statevector"
  policy: Record<string, unknown> | null   // {max_budget_usd:0, fail_closed, physical_disabled}
}

// ─── live event stream (REAL atlas-service envelope: model.rs Event) ────────────────────
export type AtlasEventKind =
  | 'status' | 'layer' | 'trajectory' | 'verification' | 'evidence' | 'log' | 'error' | 'completed'

export interface AtlasEvent {
  seq: number           // monotonic per-run (ordering + dedup + resume cursor)
  run_id: string
  ts_ms: number
  schema: string        // "atlas.v1"
  kind: AtlasEventKind
  payload: Record<string, unknown>
}

// ─── GLACIAL runtime telemetry (from /telemetry + /hardware; honest unavailable) ────────
export interface ObservatoryTelemetry {
  // queue/worker view (always available)
  max_concurrency: number | null
  available_slots: number | null
  queued: number | null
  max_queue: number | null
  total_runs: number | null
  // host/process metrics (ATLAS WS3 extension; null => render UNAVAILABLE, never fabricate)
  cpu_utilization: number | null
  process_memory_mb: number | null
  throughput: number | null
  hardware: Record<string, unknown> | null
}

// ─── durable, owner-scoped saved experiments (GLACIAL persistence; survives ATLAS restart) ──
/**
 * A summary row of a saved experiment, as returned by `GET /saved` and `POST .../save`. Every
 * field is the genuine value GLACIAL extracted from the ATLAS-fetched RunRecord at save time —
 * never fabricated. The full replay source is fetched separately via `GET /saved/{run_id}`.
 */
export interface SavedExperimentSummary {
  run_id: string
  algorithm: string | null
  qubits: number | null
  evidence_hash: string | null
  created_ms: number | null
  status: RunStatus | string | null
  kind: string | null
}

/** Result of `GET /saved/{run_id}/integrity` — the stored record is intact + carries its hash. */
export interface SavedIntegrity {
  ok: boolean
  run_id: string
  evidence_hash: string | null
  embedded_evidence_hash?: string | null
  well_formed?: boolean
  evidence_hash_matches?: boolean
  content_sha256?: string
  detail?: string
}

// ─── GLACIAL honest envelope (mirrors trading Envelope: ok/stale/unavailable) ───────────
export type DataState = 'ok' | 'stale' | 'unavailable'
export interface Envelope<T> {
  state: DataState
  as_of_ns: number | null
  source: string
  detail: string | null
  data: T | null
}
