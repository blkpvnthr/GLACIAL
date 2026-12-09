/**
 * Pure, renderer-free Observatory selectors and view helpers (unit-tested in logic.test.ts).
 *
 * These only reshape genuine ATLAS data into view-model structures — top-N probability bars,
 * layer-index clamping, and the circuit gate↔layer mapping used to highlight the active gate
 * during playback. NONE of them invent amplitudes/probabilities/phases: when ATLAS did not
 * transmit a full statevector (`truncated`/empty arrays) the callers render explicit notices.
 */
import type { GateView, LayerView, RunRecord, StateView } from './api/types'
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

/** Wall-clock runtime of a run in milliseconds, or null if timestamps are unavailable. */
export function runtimeMs(record: RunRecord | null): number | null {
  if (!record) return null
  const start = record.started_ms ?? record.created_ms
  const end = record.completed_ms ?? record.updated_ms
  if (start == null || end == null) return null
  const d = end - start
  return d >= 0 ? d : null
}
