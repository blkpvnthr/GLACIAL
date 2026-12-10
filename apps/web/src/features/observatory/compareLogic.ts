/**
 * Pure logic for comparative optimization benchmarking (CP6 §4). Runs the SAME mathematical
 * problem through multiple algorithms and reshapes the genuine ATLAS results into a side-by-side
 * comparison — objective, feasibility, optimality gap (vs an exact reference when available),
 * runtime, iterations, convergence, and reproducibility. It NEVER implies quantum advantage: the
 * "best" is a plain argmin/argmax of the genuine objective in the problem's own sense, and gaps are
 * computed only against a genuine exact reference. All functions are deterministic + unit-tested.
 */
import type { OptimizationRequest, RunRecord } from './api/types'
import { optimizationViewFromResult } from './logic'

export interface BenchmarkOutcome {
  requestedAlgorithm: string          // the algorithm the user asked for ('auto' ⇒ ATLAS selects)
  runId: string | null
  selectedAlgorithm: string | null    // what ATLAS actually ran
  objective: number | null
  optimalityGapReported: number | null // ATLAS's own gap (if it computed one)
  gapVsReference: number | null       // gap vs the exact reference in THIS comparison (if any)
  feasible: boolean | null
  runtimeMs: number | null
  iterations: number
  convergence: string | null
  termination: string | null
  trajectory: { iter: number; objective: number }[]
  seed: number | null
  error: string | null
}

export type ObjectiveSenseV = 'minimize' | 'maximize'

/** The direction of the comparison's objective (for 'better' / 'best'). Defaults to minimize. */
export function senseOfRequest(req: OptimizationRequest): ObjectiveSenseV {
  const obj = req.objective as { sense?: unknown } | undefined
  return obj?.sense === 'maximize' ? 'maximize' : 'minimize'
}

/**
 * Build one request per algorithm from a single base problem. The objective, seed, budgets, and
 * workload are IDENTICAL across all requests — only `permitted_algorithms` differs — so the
 * comparison is meaningful (same mathematical problem). `'auto'` submits with no restriction.
 */
export function benchmarkRequests(base: OptimizationRequest, algorithms: string[]): OptimizationRequest[] {
  return algorithms.map((a) => {
    const req: OptimizationRequest = { ...base }
    if (a && a !== 'auto') req.permitted_algorithms = [a]
    else delete req.permitted_algorithms
    return req
  })
}

/** Extract a genuine outcome from a terminal RunRecord (or an error placeholder). */
export function outcomeFromRecord(requestedAlgorithm: string, record: RunRecord | null, seed: number | null): BenchmarkOutcome {
  const base: BenchmarkOutcome = {
    requestedAlgorithm, runId: record?.run_id ?? null, selectedAlgorithm: null,
    objective: null, optimalityGapReported: null, gapVsReference: null, feasible: null,
    runtimeMs: null, iterations: 0, convergence: null, termination: null, trajectory: [], seed,
    error: null,
  }
  if (!record) return { ...base, error: 'no run record' }
  if (record.status !== 'completed') {
    return { ...base, error: record.error?.message ?? record.status }
  }
  const opt = optimizationViewFromResult(record.result)
  if (!opt) return { ...base, error: 'run is not an optimization result' }
  return {
    ...base,
    selectedAlgorithm: opt.selected_algorithm ?? null,
    objective: opt.objective_value ?? null,
    optimalityGapReported: opt.optimality_gap ?? null,
    feasible: opt.constraints_satisfied ?? null,
    runtimeMs: opt.runtime_ms ?? null,
    iterations: opt.trajectory.length,
    convergence: opt.convergence ?? null,
    termination: opt.termination_reason ?? null,
    trajectory: opt.trajectory.map((p) => ({ iter: p.iter, objective: p.objective })),
  }
}

export interface ComparisonSummary {
  outcomes: BenchmarkOutcome[]
  sense: ObjectiveSenseV
  /** Genuine exact-reference objective, if any outcome was solved by an exact method. */
  reference: number | null
  /** requestedAlgorithm of the best outcome by objective in the problem's sense (null if none). */
  bestAlgorithm: string | null
}

const EXACT_ALGOS = new Set(['exact', 'exact_pareto_enumeration'])

/**
 * Summarize a set of outcomes: pick the genuine exact reference (if an exact method ran and
 * converged optimally), compute each outcome's gap vs that reference, and identify the best
 * objective in the problem's sense. Does NOT assert quantum advantage — it only ranks genuine
 * numbers. Ties and errors are handled conservatively (an errored outcome never wins).
 */
export function summarizeComparison(outcomes: BenchmarkOutcome[], sense: ObjectiveSenseV): ComparisonSummary {
  // Reference = objective of an exact method that genuinely converged to optimal/converged.
  const exact = outcomes.find(
    (o) => o.error == null && o.objective != null
      && (EXACT_ALGOS.has(o.selectedAlgorithm ?? '') || o.convergence === 'optimal'),
  )
  const reference = exact?.objective ?? null

  const withGap = outcomes.map((o) => {
    if (o.error != null || o.objective == null || reference == null) return o
    const denom = Math.max(Math.abs(reference), 1)
    return { ...o, gapVsReference: Math.abs((o.objective - reference) / denom) }
  })

  const valid = withGap.filter((o) => o.error == null && o.objective != null)
  let bestAlgorithm: string | null = null
  if (valid.length > 0) {
    const best = valid.reduce((acc, o) =>
      sense === 'minimize'
        ? (o.objective! < acc.objective! ? o : acc)
        : (o.objective! > acc.objective! ? o : acc),
    )
    bestAlgorithm = best.requestedAlgorithm
  }
  return { outcomes: withGap, sense, reference, bestAlgorithm }
}
