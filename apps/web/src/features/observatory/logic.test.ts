import { describe, it, expect } from 'vitest'
import {
  clampLayerIndex, topNProbabilities, highlightedGateIndices, gatesAppliedAtLayer,
  circuitDepth, layerStateView, isStateTruncated, runtimeMs,
  optimizationViewFromResult, normalizeRecord, isClassicalOptimization,
} from './logic'
import type { GateView, LayerView, RunRecord, RunResult, StateView } from './api/types'

describe('clampLayerIndex', () => {
  it('clamps into [0, count-1]', () => {
    expect(clampLayerIndex(-3, 4)).toBe(0)
    expect(clampLayerIndex(10, 4)).toBe(3)
    expect(clampLayerIndex(2, 4)).toBe(2)
  })
  it('truncates fractional and guards non-finite / empty', () => {
    expect(clampLayerIndex(2.9, 4)).toBe(2)
    expect(clampLayerIndex(NaN, 4)).toBe(0)
    expect(clampLayerIndex(1, 0)).toBe(0)
  })
})

describe('topNProbabilities', () => {
  it('returns the N highest probabilities, descending', () => {
    const bars = topNProbabilities([0.1, 0.5, 0.4, 0.0], 2, 2)
    expect(bars.map((b) => b.index)).toEqual([1, 2])
    expect(bars[0].probability).toBeCloseTo(0.5)
    expect(bars[0].ket).toBe('|01⟩') // index 1 over 2 qubits
  })
  it('breaks ties by lower basis index for a stable ordering', () => {
    const bars = topNProbabilities([0.5, 0.5, 0.0], 2, 2)
    expect(bars.map((b) => b.index)).toEqual([0, 1])
  })
  it('never pads beyond the available states and handles n<=0', () => {
    expect(topNProbabilities([0.2, 0.8], 1, 5)).toHaveLength(2)
    expect(topNProbabilities([0.2, 0.8], 1, 0)).toHaveLength(0)
  })
})

describe('highlightedGateIndices (gate ↔ layer mapping)', () => {
  const contiguous = [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]
  it('initial layer highlights nothing', () => {
    expect(highlightedGateIndices(contiguous, 0)).toEqual([])
  })
  it('each subsequent layer highlights the one most-recent gate', () => {
    expect(highlightedGateIndices(contiguous, 1)).toEqual([0])
    expect(highlightedGateIndices(contiguous, 2)).toEqual([1])
    expect(highlightedGateIndices(contiguous, 3)).toEqual([2])
  })
  it('a strided recording folds the whole gate range into the step', () => {
    const strided = [{ index: 0 }, { index: 2 }, { index: 5 }]
    expect(highlightedGateIndices(strided, 1)).toEqual([0, 1])
    expect(highlightedGateIndices(strided, 2)).toEqual([2, 3, 4])
  })
  it('out-of-range positions highlight nothing', () => {
    expect(highlightedGateIndices(contiguous, -1)).toEqual([])
    expect(highlightedGateIndices(contiguous, 9)).toEqual([])
    expect(highlightedGateIndices([], 1)).toEqual([])
  })
})

describe('gatesAppliedAtLayer', () => {
  const layers = [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]
  it('returns the cumulative gate count, clamping the position', () => {
    expect(gatesAppliedAtLayer(layers, 0)).toBe(0)
    expect(gatesAppliedAtLayer(layers, 2)).toBe(2)
    expect(gatesAppliedAtLayer(layers, 99)).toBe(3)
    expect(gatesAppliedAtLayer([], 0)).toBe(0)
  })
})

describe('circuitDepth (greedy ASAP packing)', () => {
  const g = (op: string, qubits: number[]): GateView => ({ op, qubits, params: [] })
  it('serial chain has depth = gate count', () => {
    expect(circuitDepth([g('H', [0]), g('Cx', [0, 1]), g('Cx', [1, 2])])).toBe(3)
  })
  it('independent gates pack into one layer', () => {
    expect(circuitDepth([g('H', [0]), g('H', [1]), g('H', [2])])).toBe(1)
  })
  it('empty circuit has depth 0', () => {
    expect(circuitDepth([])).toBe(0)
  })
})

function stateView(partial: Partial<StateView>): StateView {
  return { amplitudes: [], probabilities: [], phases: [], truncated: false, ...partial }
}
function layer(index: number, label: string, probs: number[]): LayerView {
  return {
    index, label, entanglement_entropy: 0, truncated: false,
    amplitudes: probs.map((p) => [Math.sqrt(p), 0]), probabilities: probs, phases: probs.map(() => 0),
  }
}
function record(layers: LayerView[], final: StateView): RunRecord {
  return {
    run_id: 'r1', kind: 'experiment', status: 'completed', request: {},
    created_ms: 0, updated_ms: 0, started_ms: null, completed_ms: null, error: null,
    result: {
      n_qubits: 1, circuit: { n_qubits: 1, gates: [] },
      requested_backend: '', selected_backend: '', executing_backend: '',
      requested_representation: '', selected_representation: '', actual_representation: '', precision: '',
      layers, final_state: final, observables: {}, verification: null, cost_usd: 0, evidence_hash: null, provenance: '',
    },
  }
}

describe('layerStateView', () => {
  it('returns null state when there is no result', () => {
    expect(layerStateView(null, 0).state).toBeNull()
  })
  it('selects and clamps the requested layer', () => {
    const r = record([layer(0, 'init', [1, 0]), layer(1, 'after H', [0.5, 0.5])], stateView({ probabilities: [0.5, 0.5] }))
    expect(layerStateView(r, 1).label).toBe('after H')
    expect(layerStateView(r, 1).position).toBe(1)
    expect(layerStateView(r, 99).position).toBe(1) // clamped to last
    expect(layerStateView(r, 0).total).toBe(2)
  })
  it('falls back to the final state when no layers were recorded', () => {
    const r = record([], stateView({ probabilities: [1, 0] }))
    expect(layerStateView(r, 0).label).toBe('final state')
  })
})

describe('isStateTruncated', () => {
  it('null, truncated flag, and empty arrays all count as truncated', () => {
    expect(isStateTruncated(null)).toBe(true)
    expect(isStateTruncated(stateView({ truncated: true }))).toBe(true)
    expect(isStateTruncated(stateView({ amplitudes: [], probabilities: [] }))).toBe(true)
  })
  it('a populated state is not truncated', () => {
    expect(isStateTruncated(stateView({ amplitudes: [[1, 0]], probabilities: [1] }))).toBe(false)
  })
})

describe('runtimeMs', () => {
  it('uses started/completed when present', () => {
    const r = record([], stateView({}))
    r.started_ms = 1000
    r.completed_ms = 1450
    expect(runtimeMs(r)).toBe(450)
  })
  it('falls back to created/updated and rejects negatives', () => {
    const r = record([], stateView({}))
    r.created_ms = 100
    r.updated_ms = 90
    expect(runtimeMs(r)).toBeNull()
  })
  it('null record → null', () => {
    expect(runtimeMs(null)).toBeNull()
  })
})

// ─── optimization result normalization (CP6) ─────────────────────────────────────────────
function optResult(observables: Record<string, unknown>, nQubits = 0): RunResult {
  return {
    n_qubits: nQubits,
    circuit: { n_qubits: nQubits, gates: [] },
    requested_backend: 'native', selected_backend: 'rust.native', executing_backend: 'rust.native',
    requested_representation: 'n/a', selected_representation: 'n/a', actual_representation: 'n/a',
    precision: 'f64', layers: [],
    final_state: { amplitudes: [], probabilities: [], phases: [], truncated: true },
    observables, verification: null, cost_usd: 0, evidence_hash: null, provenance: 'test',
  }
}

const OPT_OBS = {
  selected_algorithm: 'qaoa_gradient',
  objective_value: -2.0,
  optimality_gap: 0.0,
  convergence: 'converged',
  termination_reason: 'gradient_converged',
  trajectory: [
    { iter: 0, objective: -1.0, gradient_norm: 0.9 },
    { iter: 1, objective: -2.0, gradient_norm: 1e-9 },
  ],
  best_params: [0.8, 2.7],
  solution: { assignment: [true, false, true] },
  constraints_satisfied: true,
  constraint_reports: [{ name: 'cardinality', satisfied: true, detail: 'ok' }],
  backend: 'rust.native', runtime_ms: 4,
}

describe('optimizationViewFromResult', () => {
  it('reshapes observables into an OptimizationView (genuine fields only)', () => {
    const v = optimizationViewFromResult(optResult(OPT_OBS))
    expect(v).not.toBeNull()
    expect(v!.selected_algorithm).toBe('qaoa_gradient')
    expect(v!.objective_value).toBe(-2.0)
    expect(v!.optimality_gap).toBe(0.0)
    expect(v!.trajectory).toHaveLength(2)
    expect(v!.trajectory[1].gradient_norm).toBeCloseTo(1e-9)
    expect(v!.best_params).toEqual([0.8, 2.7])
    expect(v!.constraint_reports[0].name).toBe('cardinality')
  })
  it('returns null for a non-optimization observable (e.g. measurement counts)', () => {
    expect(optimizationViewFromResult(optResult({ counts: { '000': 10 } }))).toBeNull()
  })
  it('null result → null', () => {
    expect(optimizationViewFromResult(null)).toBeNull()
  })
})

describe('normalizeRecord', () => {
  function rec(result: RunResult | null): RunRecord {
    return {
      run_id: 'opt-1', kind: 'optimization', status: 'completed', request: {},
      created_ms: 1, updated_ms: 2, started_ms: 1, completed_ms: 2, error: null, result,
    }
  }
  it('attaches result.optimization for an optimization run (non-mutating)', () => {
    const r = rec(optResult(OPT_OBS))
    const n = normalizeRecord(r)
    expect(n!.result!.optimization).toBeTruthy()
    expect(r.result!.optimization).toBeUndefined() // original untouched
    expect(isClassicalOptimization(n!.result)).toBe(true)
  })
  it('leaves a non-optimization record unchanged (same reference)', () => {
    const r = rec(optResult({ counts: {} }))
    expect(normalizeRecord(r)).toBe(r)
  })
  it('null → null', () => {
    expect(normalizeRecord(null)).toBeNull()
  })
})
