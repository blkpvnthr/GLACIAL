import { describe, expect, it } from 'vitest'
import {
  benchmarkRequests, outcomeFromRecord, senseOfRequest, summarizeComparison,
  type BenchmarkOutcome,
} from './compareLogic'
import type { OptimizationRequest, RunRecord, RunResult } from './api/types'

const baseReq: OptimizationRequest = {
  workload: 'feature_selection',
  objective: { type: 'qubo', linear: [-1, -1, -1], quadratic: [[0, 1, 2]], sense: 'minimize' },
  seed: 7,
  budgets: { external_spend_usd: 0 },
}

function optRecord(algo: string, objective: number, opts: Partial<RunResult['observables']> = {}): RunRecord {
  const observables = {
    selected_algorithm: algo, objective_value: objective, optimality_gap: null,
    convergence: algo === 'exact' ? 'optimal' : 'converged', termination_reason: 'done',
    trajectory: [{ iter: 0, objective }], constraints_satisfied: true, runtime_ms: 3, ...opts,
  }
  return {
    run_id: `run-${algo}`, kind: 'optimization', status: 'completed', request: {},
    created_ms: 1, updated_ms: 2, started_ms: 1, completed_ms: 2, error: null,
    result: {
      n_qubits: 0, circuit: { n_qubits: 0, gates: [] },
      requested_backend: 'native', selected_backend: 'rust.native', executing_backend: 'rust.native',
      requested_representation: 'n/a', selected_representation: 'n/a', actual_representation: 'n/a',
      precision: 'f64', layers: [],
      final_state: { amplitudes: [], probabilities: [], phases: [], truncated: true },
      observables, verification: null, cost_usd: 0, evidence_hash: null, provenance: 'test',
    },
  }
}

describe('senseOfRequest', () => {
  it('reads the qubo sense, defaulting to minimize', () => {
    expect(senseOfRequest(baseReq)).toBe('minimize')
    expect(senseOfRequest({ ...baseReq, objective: { type: 'qubo', sense: 'maximize' } })).toBe('maximize')
    expect(senseOfRequest({ ...baseReq, objective: { type: 'feature_selection' } })).toBe('minimize')
  })
})

describe('benchmarkRequests', () => {
  it('produces identical problems differing only in permitted_algorithms', () => {
    const reqs = benchmarkRequests(baseReq, ['auto', 'exact', 'qaoa'])
    expect(reqs).toHaveLength(3)
    expect(reqs[0].permitted_algorithms).toBeUndefined()       // auto ⇒ unrestricted
    expect(reqs[1].permitted_algorithms).toEqual(['exact'])
    expect(reqs[2].permitted_algorithms).toEqual(['qaoa'])
    // objective + seed are IDENTICAL across all (same problem)
    for (const r of reqs) { expect(r.objective).toEqual(baseReq.objective); expect(r.seed).toBe(7) }
  })
})

describe('outcomeFromRecord', () => {
  it('extracts genuine metrics from a completed optimization record', () => {
    const o = outcomeFromRecord('qaoa', optRecord('qaoa', -2), 7)
    expect(o.selectedAlgorithm).toBe('qaoa')
    expect(o.objective).toBe(-2)
    expect(o.iterations).toBe(1)
    expect(o.feasible).toBe(true)
    expect(o.error).toBeNull()
  })
  it('records an error for a non-completed run (never a fabricated number)', () => {
    const rec = { ...optRecord('qaoa', -2), status: 'failed' as const, error: { code: 'x', message: 'boom' } }
    const o = outcomeFromRecord('qaoa', rec, 7)
    expect(o.error).toBe('boom')
    expect(o.objective).toBeNull()
  })
})

describe('summarizeComparison', () => {
  it('uses the exact method as the reference and computes gaps (minimize)', () => {
    const outcomes: BenchmarkOutcome[] = [
      outcomeFromRecord('exact', optRecord('exact', -2), 7),
      outcomeFromRecord('qaoa', optRecord('qaoa', -1.5), 7),
    ]
    const s = summarizeComparison(outcomes, 'minimize')
    expect(s.reference).toBe(-2)
    expect(s.bestAlgorithm).toBe('exact')            // -2 < -1.5
    const qaoa = s.outcomes.find((o) => o.requestedAlgorithm === 'qaoa')!
    expect(qaoa.gapVsReference).toBeCloseTo(Math.abs((-1.5 - -2) / 2))
  })
  it('respects maximize sense when picking the best', () => {
    const outcomes = [
      outcomeFromRecord('greedy', optRecord('greedy', 5), 7),
      outcomeFromRecord('exact', optRecord('exact', 8), 7),
    ]
    const s = summarizeComparison(outcomes, 'maximize')
    expect(s.bestAlgorithm).toBe('exact')            // 8 > 5
  })
  it('an errored outcome never wins and gets no gap', () => {
    const bad = outcomeFromRecord('qaoa', { ...optRecord('qaoa', -9), status: 'failed' as const, error: { code: 'x', message: 'err' } }, 7)
    const good = outcomeFromRecord('exact', optRecord('exact', -2), 7)
    const s = summarizeComparison([bad, good], 'minimize')
    expect(s.bestAlgorithm).toBe('exact')
    expect(s.outcomes.find((o) => o.requestedAlgorithm === 'qaoa')!.gapVsReference).toBeNull()
  })
})
