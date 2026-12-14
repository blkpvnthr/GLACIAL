import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_ORIGIN, candidatePriority, isBackgroundRun, isClassicalRun, isFixtureRun,
  isQuantumRun, observationModeInfo, selectObservation,
} from './observationLogic'
import type { RunRecord, RunStatus } from './api/types'

function run(o: Partial<RunRecord> & { status?: RunStatus } = {}): RunRecord {
  return {
    run_id: o.run_id ?? 'run-x', kind: o.kind ?? 'experiment', status: o.status ?? 'completed',
    request: o.request ?? { algorithm: 'ghz', qubits: 3 },
    created_ms: o.created_ms ?? 1, updated_ms: o.updated_ms ?? 2, started_ms: 1, completed_ms: 2,
    error: null,
    result: o.result === undefined
      ? ({ n_qubits: 3, circuit: { n_qubits: 3, gates: [] }, requested_backend: 'native',
           selected_backend: 'rust.statevector', executing_backend: 'rust.statevector',
           requested_representation: 'x', selected_representation: 'x', actual_representation: 'x',
           precision: 'f64', layers: [], final_state: { amplitudes: [], probabilities: [], phases: [], truncated: false },
           observables: {}, verification: null, cost_usd: 0, evidence_hash: null, provenance: 'p' } as RunRecord['result'])
      : o.result,
  }
}
function optRun(o: Partial<RunRecord> = {}): RunRecord {
  const r = run({ kind: 'optimization', ...o })
  r.result = { ...r.result!, n_qubits: 0, optimization: { trajectory: [] } } as RunRecord['result']
  return r
}

describe('run classification', () => {
  it('isBackgroundRun keys off request.origin', () => {
    expect(isBackgroundRun(run({ request: { origin: BACKGROUND_ORIGIN, algorithm: 'qft' } }))).toBe(true)
    expect(isBackgroundRun(run())).toBe(false)
    expect(isBackgroundRun(null)).toBe(false)
  })
  it('isFixtureRun recognizes fixture- ids and an explicit set', () => {
    expect(isFixtureRun(run({ run_id: 'fixture-phase-plus-i-1q' }))).toBe(true)
    expect(isFixtureRun(run({ run_id: 'run-123' }), new Set(['run-123']))).toBe(true)
    expect(isFixtureRun(run({ run_id: 'run-123' }))).toBe(false)
  })
  it('isQuantumRun / isClassicalRun from result shape', () => {
    expect(isQuantumRun(run())).toBe(true)
    expect(isClassicalRun(optRun())).toBe(true)
    expect(isQuantumRun(optRun())).toBe(false)
    // no result yet: experiment is quantum, optimization is classical
    expect(isQuantumRun(run({ result: null }))).toBe(true)
    expect(isQuantumRun(run({ kind: 'optimization', result: null }))).toBe(false)
  })
})

describe('candidatePriority + selectObservation (§4 priority)', () => {
  const activeQ = run({ run_id: 'aq', status: 'running', result: null })
  const activeC = optRun({ run_id: 'ac', status: 'running', result: null })
  const doneQ = run({ run_id: 'dq', status: 'completed' })
  const fixtureQ = run({ run_id: 'fixture-ghz' })
  const bg = run({ run_id: 'bg', request: { origin: BACKGROUND_ORIGIN, algorithm: 'qft' } })

  it('ranks active quantum above active classical above completed quantum above fixture', () => {
    expect(candidatePriority(activeQ)).toBeGreaterThan(candidatePriority(activeC))
    expect(candidatePriority(activeC)).toBeGreaterThan(candidatePriority(doneQ))
    expect(candidatePriority(doneQ)).toBeGreaterThan(candidatePriority(fixtureQ))
  })
  it('background is ineligible unless explicitly enabled, then ranks below fixtures (tier 5)', () => {
    expect(candidatePriority(bg)).toBeLessThan(0) // disabled → filtered
    const score = candidatePriority(bg, { backgroundEnabled: true })
    expect(score).toBeGreaterThan(0)
    expect(score).toBeLessThan(candidatePriority(fixtureQ)) // directive: recorded verified quantum > background
  })
  it('selectObservation picks the highest priority; recency breaks ties', () => {
    expect(selectObservation([fixtureQ, doneQ, activeQ])!.run_id).toBe('aq')
    const f1 = run({ run_id: 'fixture-a', updated_ms: 10 })
    const f2 = run({ run_id: 'fixture-b', updated_ms: 20 })
    expect(selectObservation([f1, f2])!.run_id).toBe('fixture-b')
    expect(selectObservation([])).toBeNull()
    expect(selectObservation([bg])).toBeNull() // background disabled → nothing eligible
  })
})

describe('observationModeInfo (§7 honest labels)', () => {
  const fixtureIds = new Set<string>()
  it('UNAVAILABLE when no record', () => {
    expect(observationModeInfo({ record: null, atlasAvailable: true, liveActive: false, manualHistorical: false }).key).toBe('UNAVAILABLE')
  })
  it('OFFLINE when ATLAS down and not live', () => {
    expect(observationModeInfo({ record: run(), atlasAvailable: false, liveActive: false, manualHistorical: false }).key).toBe('OFFLINE')
  })
  it('BACKGROUND for a background run', () => {
    const r = run({ request: { origin: BACKGROUND_ORIGIN, algorithm: 'qft' } })
    expect(observationModeInfo({ record: r, atlasAvailable: true, liveActive: false, manualHistorical: false, fixtureIds }).key).toBe('BACKGROUND_COMPUTATION')
  })
  it('LIVE_COMPUTATION only for a non-terminal subscribed quantum run (never for replay)', () => {
    const r = run({ status: 'running', result: null })
    expect(observationModeInfo({ record: r, atlasAvailable: true, liveActive: true, manualHistorical: false }).key).toBe('LIVE_COMPUTATION')
    // terminal run, even with liveActive flag, is a replay — not active computation
    expect(observationModeInfo({ record: run(), atlasAvailable: true, liveActive: true, manualHistorical: false }).key).toBe('AUTOMATIC_REPLAY')
  })
  it('CLASSICAL_OPTIMIZATION for a classical run', () => {
    expect(observationModeInfo({ record: optRun(), atlasAvailable: true, liveActive: false, manualHistorical: false }).key).toBe('CLASSICAL_OPTIMIZATION')
  })
  it('HISTORICAL_REPLAY when manually loaded from history; AUTOMATIC_REPLAY otherwise', () => {
    expect(observationModeInfo({ record: run(), atlasAvailable: true, liveActive: false, manualHistorical: true }).key).toBe('HISTORICAL_REPLAY')
    expect(observationModeInfo({ record: run(), atlasAvailable: true, liveActive: false, manualHistorical: false }).key).toBe('AUTOMATIC_REPLAY')
  })
})
