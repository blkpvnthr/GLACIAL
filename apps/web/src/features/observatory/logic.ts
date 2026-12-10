/**
 * Pure, renderer-free Observatory selectors and view helpers (unit-tested in logic.test.ts).
 *
 * These only reshape genuine ATLAS data into view-model structures — top-N probability bars,
 * layer-index clamping, and the circuit gate↔layer mapping used to highlight the active gate
 * during playback. NONE of them invent amplitudes/probabilities/phases: when ATLAS did not
 * transmit a full statevector (`truncated`/empty arrays) the callers render explicit notices.
 */
import type {
  ConstraintReport, GateView, LayerView, OptimizationTrajectoryPoint, OptimizationView,
  RunRecord, RunResult, StateView,
} from './api/types'
import { ket } from './api/quantum'

/** Clamp a (possibly fractional / out-of-range / NaN) index into [0, count-1]; empty → 0. */
export function clampLayerIndex(index: number, layerCount: number): number {
  if (layerCount <= 0) return 0
  if (!Number.isFinite(index)) return 0
  return Math.max(0, Math.min(Math.trunc(index), layerCount - 1))
}

export interface ProbBar {
  index: number
  ket: string
  probability: number
}

/**
 * Top-N basis states by probability (descending; ties broken by lower basis index for a stable
 * ordering). `n <= 0` → empty. Never pads: returns at most `probabilities.length` bars.
 */
export function topNProbabilities(probabilities: number[], nQubits: number, n: number): ProbBar[] {
  const bars: ProbBar[] = probabilities.map((probability, index) => ({
    index,
    ket: ket(index, nQubits),
    probability,
  }))
  bars.sort((a, b) => (b.probability - a.probability) || (a.index - b.index))
  return bars.slice(0, Math.max(0, Math.trunc(n)))
}

/**
 * Gate indices "newly applied" to reach the layer at array position `p`.
 *
 * `LayerView.index` is the cumulative count of gates applied at that snapshot (layer 0 = initial,
 * no gates). For contiguous recordings this yields the single most-recent gate; for strided
 * recordings (ATLAS caps layers at ≤48) it yields the whole range of gates folded into that step.
 * Returns [] for the initial layer or any out-of-range `p`.
 */
export function highlightedGateIndices(layers: Pick<LayerView, 'index'>[], p: number): number[] {
  if (p <= 0 || p >= layers.length) return []
  const cur = layers[p].index
  const prev = layers[p - 1].index
  const out: number[] = []
  for (let g = Math.max(0, prev); g < cur; g++) out.push(g)
  return out
}

/** Number of gates applied at the layer at array position `p` (cumulative). */
export function gatesAppliedAtLayer(layers: Pick<LayerView, 'index'>[], p: number): number {
  if (!layers.length) return 0
  const i = clampLayerIndex(p, layers.length)
  return Math.max(0, layers[i].index)
}

export interface LayerSelection {
  state: StateView | null
  label: string
  /** array position actually used (after clamping) */
  position: number
  /** total recorded layers */
  total: number
}

/**
 * Resolve the StateView to visualize for a given layer index. Falls back to the final state when
 * no per-layer snapshots were recorded. Returns `state: null` when there is no result at all.
 */
export function layerStateView(record: RunRecord | null, layerIndex: number): LayerSelection {
  const res = record?.result ?? null
  if (!res) return { state: null, label: '', position: 0, total: 0 }
  const layers = res.layers ?? []
  if (layers.length === 0) {
    return { state: res.final_state, label: 'final state', position: 0, total: 0 }
  }
  const position = clampLayerIndex(layerIndex, layers.length)
  const layer = layers[position]
  return { state: layer, label: layer.label, position, total: layers.length }
}

/** True when a StateView carries no usable amplitudes/probabilities (truncated or empty). */
export function isStateTruncated(state: StateView | null): boolean {
  if (!state) return true
  if (state.truncated) return true
  return state.probabilities.length === 0 && state.amplitudes.length === 0
}

/**
 * Greedy ASAP circuit depth: the number of parallel layers when each gate is scheduled into the
 * earliest column in which all its qubits are free. Pure; used only for the circuit stat line.
 */
export function circuitDepth(gates: GateView[]): number {
  const free: Record<number, number> = {}
  let depth = 0
  for (const g of gates) {
    let col = 0
    for (const q of g.qubits) col = Math.max(col, free[q] ?? 0)
    const next = col + 1
    for (const q of g.qubits) free[q] = next
    depth = Math.max(depth, next)
  }
  return depth
}

// ─── optimization result normalization (observables → OptimizationView) ─────────────────
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function coerceTrajectory(v: unknown): OptimizationTrajectoryPoint[] {
  if (!Array.isArray(v)) return []
  const out: OptimizationTrajectoryPoint[] = []
  for (const p of v) {
    const r = p as { iter?: unknown; objective?: unknown; gradient_norm?: unknown }
    const iter = num(r?.iter)
    const objective = num(r?.objective)
    if (iter == null || objective == null) continue
    out.push({ iter, objective, gradient_norm: num(r?.gradient_norm) })
  }
  return out
}

function coerceConstraintReports(v: unknown): ConstraintReport[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((c) => {
    const r = c as { name?: unknown; satisfied?: unknown; detail?: unknown }
    if (typeof r?.name !== 'string') return []
    return [{ name: r.name, satisfied: r.satisfied === true, detail: typeof r.detail === 'string' ? r.detail : '' }]
  })
}

/**
 * Build an {@link OptimizationView} from a RunResult whose ``observables`` is an ATLAS
 * ``OptimizationResult`` (the shape `/optimize` returns). Returns null for non-optimization runs.
 * Purely reshapes genuine ATLAS fields — never fabricates a trajectory or a gap.
 */
export function optimizationViewFromResult(result: RunResult | null): OptimizationView | null {
  const obs = result?.observables as Record<string, unknown> | undefined
  if (!obs || typeof obs !== 'object') return null
  // Must carry the signature fields of an OptimizationResult (not a measurement/counts observable).
  const algo = obs['selected_algorithm']
  if (typeof algo !== 'string') return null
  const hasTraj = Array.isArray(obs['trajectory'])
  const hasObjective = 'objective_value' in obs
  if (!hasTraj && !hasObjective) return null
  const conv = obs['convergence']
  const term = obs['termination_reason']
  const bp = obs['best_params']
  return {
    selected_algorithm: algo,
    selection_rationale: typeof obs['selection_rationale'] === 'string' ? (obs['selection_rationale'] as string) : undefined,
    objective_value: num(obs['objective_value']),
    optimality_gap: num(obs['optimality_gap']),
    convergence: typeof conv === 'string' ? conv : undefined,
    termination_reason: typeof term === 'string' ? term : null,
    trajectory: coerceTrajectory(obs['trajectory']),
    best_params: Array.isArray(bp) ? (bp.filter((x) => typeof x === 'number') as number[]) : null,
    solution: obs['solution'] ?? null,
    constraints_satisfied: typeof obs['constraints_satisfied'] === 'boolean' ? (obs['constraints_satisfied'] as boolean) : null,
    constraint_reports: coerceConstraintReports(obs['constraint_reports']),
    backend: typeof obs['backend'] === 'string' ? (obs['backend'] as string) : null,
    runtime_ms: num(obs['runtime_ms']),
    provenance: typeof obs['provenance'] === 'string' ? (obs['provenance'] as string) : null,
    qualification_note: typeof obs['qualification_note'] === 'string' ? (obs['qualification_note'] as string) : null,
  }
}

/**
 * Non-mutating normalization applied when a record enters the viewer: if the run is an
 * optimization (its ``observables`` is an OptimizationResult) and ``result.optimization`` is not
 * already populated, attach the derived {@link OptimizationView}. Returns the SAME record object
 * when nothing changes (so fixtures/live records are never needlessly cloned or mutated).
 */
export function normalizeRecord(record: RunRecord | null): RunRecord | null {
  if (!record || !record.result || record.result.optimization) return record
  const opt = optimizationViewFromResult(record.result)
  if (!opt) return record
  return { ...record, result: { ...record.result, optimization: opt } }
}

/** True when a loaded run is a classical optimization (no quantum state to render). */
export function isClassicalOptimization(result: RunResult | null): boolean {
  if (!result) return false
  return !!result.optimization && (result.n_qubits ?? 0) === 0
}

/** Wall-clock runtime of a run in milliseconds, or null if timestamps are unavailable. */
export function runtimeMs(record: RunRecord | null): number | null {
  if (!record) return null
  const start = record.started_ms ?? record.created_ms
  const end = record.completed_ms ?? record.updated_ms
  if (start == null || end == null) return null
  const d = end - start
  return d >= 0 ? d : null
}
