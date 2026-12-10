/**
 * Pure, renderer-free model + validation for the mathematical-optimization editor (CP6).
 *
 * Users formulate their OWN problem — a QUBO (linear + quadratic), an Ising model (fields +
 * couplings, converted here to the equivalent QUBO ATLAS accepts), a feature-selection objective,
 * a registered synthetic benchmark, or a raw JSON ATLAS Objective (escape hatch for continuous /
 * multi_objective / expert_weight). This module parses the free-text inputs, VALIDATES them before
 * any submission, and constructs the versioned {@link OptimizationRequest} forwarded to ATLAS.
 * It never fabricates a problem: a malformed input is a reported error, never a silent default.
 *
 * All functions are deterministic and side-effect-free (unit-tested in optimizeLogic.test.ts).
 */
import type { ObjectiveSense, OptimizationRequest, OptimizeCapabilities } from './api/types'

/** Objective families the structured editor can build (plus `raw` JSON for everything else). */
export type EditorObjectiveType =
  | 'qubo' | 'ising' | 'feature_selection' | 'registered' | 'raw'

/** The editor's form state (all numeric inputs are free text so partial edits never crash). */
export interface OptimizationForm {
  objectiveType: EditorObjectiveType
  workload: string            // an ATLAS OptimizationKind (snake_case)
  sense: ObjectiveSense
  nVars: number               // declared decision-variable count (QUBO/Ising bound check)
  linearText: string          // QUBO linear coefficients / Ising longitudinal fields h_i
  quadraticText: string       // lines "i j value": QUBO quadratic terms / Ising couplings J_ij
  // feature_selection
  relevanceText: string
  cardinalityText: string
  lambdaRedundancyText: string
  // registered
  registeredHandler: string   // "sphere" | "max_cut_ring"
  registeredParamsText: string // JSON object
  // raw escape hatch
  rawObjectiveText: string    // a full type-tagged ATLAS Objective, as JSON
  // algorithm + execution controls
  algorithm: string           // '' / 'auto' ⇒ ATLAS auto-selects
  backend: string
  seedText: string
  maxIterationsText: string   // reproducibility hint (ATLAS algorithm-dependent)
  convergenceTolText: string  // reproducibility hint
  runtimeMsText: string       // budgets.runtime_ms
  memoryMbText: string        // budgets.memory_bytes (MiB in the UI)
  streamPaced: boolean        // request PACED per-iteration streaming (long-running live view)
}

export function emptyForm(): OptimizationForm {
  return {
    objectiveType: 'qubo',
    workload: 'feature_selection',
    sense: 'minimize',
    nVars: 3,
    linearText: '-1, -1, -1',
    quadraticText: '0 1 2\n1 2 2',
    relevanceText: '0.9, 0.5, 0.2, 0.7',
    cardinalityText: '2',
    lambdaRedundancyText: '0',
    registeredHandler: 'max_cut_ring',
    registeredParamsText: '{ "n": 6 }',
    rawObjectiveText: '{\n  "type": "continuous",\n  "spec": {}\n}',
    algorithm: '',
    backend: '',
    seedText: '7',
    maxIterationsText: '',
    convergenceTolText: '',
    runtimeMsText: '',
    memoryMbText: '',
    streamPaced: false,
  }
}

/** Parse a comma/whitespace-separated list of finite numbers. Returns null on any bad token. */
export function parseNumberList(text: string): number[] | null {
  const toks = text.split(/[\s,]+/).map((t) => t.trim()).filter((t) => t.length > 0)
  if (toks.length === 0) return []
  const out: number[] = []
  for (const t of toks) {
    const v = Number(t)
    if (!Number.isFinite(v)) return null
    out.push(v)
  }
  return out
}

/** A parsed quadratic/coupling triple with its source line (for error messages). */
export interface Triple { i: number; j: number; value: number }

/**
 * Parse newline-separated "i j value" triples. Blank lines are skipped. Returns a typed error
 * message (string) on the first malformed line, else the triples. Indices are NOT range-checked
 * here (the caller validates against `nVars`).
 */
export function parseTriples(text: string): Triple[] | string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
  const out: Triple[] = []
  for (const line of lines) {
    const parts = line.split(/[\s,]+/).filter((p) => p.length > 0)
    if (parts.length !== 3) return `expected "i j value" (3 numbers), got: "${line}"`
    const i = Number(parts[0]); const j = Number(parts[1]); const value = Number(parts[2])
    if (!Number.isInteger(i) || !Number.isInteger(j)) return `indices must be integers: "${line}"`
    if (!Number.isFinite(value)) return `value must be finite: "${line}"`
    out.push({ i, j, value })
  }
  return out
}

/**
 * Convert an Ising model E(s) = Σ h_i s_i + Σ_{i<j} J_ij s_i s_j (s ∈ {−1,+1}) to the equivalent
 * QUBO over x ∈ {0,1} via the standard substitution s_i = 1 − 2x_i (the additive constant is
 * dropped — it does not affect the argmin). This is a genuine, exact algebraic transform, clearly
 * surfaced in the UI as "Ising → QUBO"; ATLAS then applies its own `qubo_to_ising` internally.
 */
export function isingToQubo(
  h: number[], couplings: Triple[],
): { linear: number[]; quadratic: Array<[number, number, number]> } {
  const linear = h.map((hi) => -2 * hi)
  const quadratic: Array<[number, number, number]> = []
  for (const { i, j, value } of couplings) {
    linear[i] = (linear[i] ?? 0) - 2 * value
    linear[j] = (linear[j] ?? 0) - 2 * value
    quadratic.push([Math.min(i, j), Math.max(i, j), 4 * value])
  }
  return { linear, quadratic }
}

export interface BuildResult {
  request: OptimizationRequest | null
  errors: string[]
  /** Human-readable lines describing the submitted formulation (shown in the Observatory). */
  formulation: string[]
}

function validateQuadratic(triples: Triple[], nVars: number, errors: string[], label: string): void {
  for (const { i, j } of triples) {
    if (i < 0 || j < 0 || i >= nVars || j >= nVars) {
      errors.push(`${label} index out of range [0, ${nVars - 1}]: (${i}, ${j})`)
    } else if (i === j) {
      errors.push(`${label} must use distinct indices i ≠ j (put diagonal terms in the linear vector): (${i}, ${j})`)
    }
  }
}

/**
 * Validate the form and build the {@link OptimizationRequest}. On any validation failure the
 * `request` is null and `errors` is non-empty (the UI blocks submission). When `caps` is supplied,
 * a chosen algorithm that ATLAS did not advertise is rejected — we never submit an algorithm the
 * engine does not support (directive: discover capabilities, do not hardcode unsupported ones).
 */
export function buildOptimizationRequest(
  form: OptimizationForm, caps?: OptimizeCapabilities | null,
): BuildResult {
  const errors: string[] = []
  const formulation: string[] = []
  let objective: Record<string, unknown> | null = null

  if (!form.workload.trim()) errors.push('workload is required')

  if (form.objectiveType === 'qubo' || form.objectiveType === 'ising') {
    const n = Math.trunc(form.nVars)
    if (!Number.isFinite(n) || n < 1) errors.push('number of variables must be ≥ 1')
    const linear = parseNumberList(form.linearText)
    if (linear == null) errors.push('linear coefficients: not a valid number list')
    const triples = parseTriples(form.quadraticText)
    if (typeof triples === 'string') errors.push(`quadratic terms: ${triples}`)

    if (linear != null && Array.isArray(triples) && n >= 1) {
      if (linear.length !== n) {
        errors.push(`linear vector length ${linear.length} ≠ number of variables ${n}`)
      }
      validateQuadratic(triples, n, errors, form.objectiveType === 'ising' ? 'coupling' : 'quadratic')
      if (errors.length === 0) {
        if (form.objectiveType === 'ising') {
          const { linear: ql, quadratic: qq } = isingToQubo(linear, triples)
          objective = { type: 'qubo', linear: ql, quadratic: qq, sense: 'minimize' }
          formulation.push(`Ising model on ${n} spins → converted to QUBO (minimize energy)`)
          formulation.push(`fields h = [${linear.join(', ')}]`)
          formulation.push(`couplings J: ${triples.map((t) => `(${t.i},${t.j})=${t.value}`).join('  ') || '(none)'}`)
        } else {
          objective = {
            type: 'qubo', linear,
            quadratic: triples.map((t) => [t.i, t.j, t.value] as [number, number, number]),
            sense: form.sense,
          }
          formulation.push(`QUBO on ${n} binary variables — ${form.sense}`)
          formulation.push(`linear = [${linear.join(', ')}]`)
          formulation.push(`quadratic: ${triples.map((t) => `x${t.i}·x${t.j}·${t.value}`).join('  +  ') || '(none)'}`)
        }
      }
    }
  } else if (form.objectiveType === 'feature_selection') {
    const relevance = parseNumberList(form.relevanceText)
    if (relevance == null || relevance.length === 0) errors.push('relevance: a non-empty number list is required')
    const spec: Record<string, unknown> = { relevance: relevance ?? [] }
    if (form.cardinalityText.trim()) {
      const c = Number(form.cardinalityText)
      if (!Number.isInteger(c) || c < 0) errors.push('cardinality must be a non-negative integer')
      else { spec.cardinality = c; spec.lambda_cardinality = 1 }
    }
    if (form.lambdaRedundancyText.trim()) {
      const lr = Number(form.lambdaRedundancyText)
      if (!Number.isFinite(lr)) errors.push('λ(redundancy) must be a number')
      else spec.lambda_redundancy = lr
    }
    if (errors.length === 0) {
      objective = { type: 'feature_selection', ...spec }
      formulation.push(`Feature selection over ${relevance!.length} features`)
      formulation.push(`relevance = [${relevance!.join(', ')}]`)
      if (spec.cardinality != null) formulation.push(`target cardinality = ${spec.cardinality as number}`)
    }
  } else if (form.objectiveType === 'registered') {
    const handler = form.registeredHandler.trim()
    if (!handler) errors.push('registered handler is required')
    let params: unknown = {}
    if (form.registeredParamsText.trim()) {
      try { params = JSON.parse(form.registeredParamsText) }
      catch { errors.push('registered params: invalid JSON') }
    }
    if (errors.length === 0) {
      objective = { type: 'registered', handler, params }
      formulation.push(`Registered benchmark "${handler}" (known reference optimum)`)
      formulation.push(`params = ${JSON.stringify(params)}`)
    }
  } else if (form.objectiveType === 'raw') {
    let parsed: unknown
    try { parsed = JSON.parse(form.rawObjectiveText) }
    catch { errors.push('raw objective: invalid JSON') }
    if (parsed != null) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) errors.push('raw objective must be a JSON object')
      else if (typeof (parsed as { type?: unknown }).type !== 'string') errors.push('raw objective must have a string "type"')
      else {
        objective = parsed as Record<string, unknown>
        formulation.push(`Raw ATLAS objective "${(parsed as { type: string }).type}" (advanced)`)
      }
    }
  }

  // Algorithm selection — must be one ATLAS advertised (when discovery is available).
  const algo = form.algorithm.trim()
  const permitted: string[] = []
  if (algo && algo !== 'auto') {
    if (caps && Array.isArray(caps.algorithms) && !caps.algorithms.includes(algo)) {
      errors.push(`algorithm "${algo}" is not advertised by ATLAS (available: ${caps.algorithms.join(', ')})`)
    } else {
      permitted.push(algo)
    }
  }

  // Seed / budgets / reproducibility hints.
  let seed: number | undefined
  if (form.seedText.trim()) {
    const s = Number(form.seedText)
    if (!Number.isInteger(s) || s < 0) errors.push('seed must be a non-negative integer')
    else seed = s
  }
  const budgets: { runtime_ms?: number; memory_bytes?: number; external_spend_usd: 0 } = { external_spend_usd: 0 }
  if (form.runtimeMsText.trim()) {
    const r = Number(form.runtimeMsText)
    if (!Number.isFinite(r) || r < 0) errors.push('runtime budget (ms) must be ≥ 0')
    else budgets.runtime_ms = Math.trunc(r)
  }
  if (form.memoryMbText.trim()) {
    const m = Number(form.memoryMbText)
    if (!Number.isFinite(m) || m < 0) errors.push('memory budget (MiB) must be ≥ 0')
    else budgets.memory_bytes = Math.trunc(m) * 1024 * 1024
  }
  const reproducibility: Record<string, unknown> = {}
  if (form.maxIterationsText.trim()) {
    const it = Number(form.maxIterationsText)
    if (!Number.isInteger(it) || it <= 0) errors.push('max iterations must be a positive integer')
    else reproducibility.max_iterations = it
  }
  if (form.convergenceTolText.trim()) {
    const tol = Number(form.convergenceTolText)
    if (!Number.isFinite(tol) || tol < 0) errors.push('convergence tolerance must be ≥ 0')
    else reproducibility.convergence_tol = tol
  }

  if (errors.length > 0 || objective == null) {
    return { request: null, errors, formulation }
  }

  const request: OptimizationRequest = {
    workload: form.workload.trim(),
    objective,
    budgets,
  }
  if (permitted.length) request.permitted_algorithms = permitted
  if (seed != null) request.seed = seed
  if (Object.keys(reproducibility).length) request.reproducibility = reproducibility
  // Paced streaming (opt-in): ATLAS emits the genuine trajectory point-by-point over wall-clock
  // time so the live view is observable/pausable. ATLAS clamps the pacing; spend stays $0.
  if (form.streamPaced) request.partition_metadata = { observatory_stream: { pacing_ms: 120 } }

  // Formulation footer: solver + controls.
  formulation.push(`algorithm: ${algo && algo !== 'auto' ? algo : 'auto (ATLAS selects)'}${form.backend ? ` · backend ${form.backend}` : ''}`)
  if (seed != null) formulation.push(`seed: ${seed} (deterministic)`)
  if (budgets.runtime_ms) formulation.push(`runtime budget: ${budgets.runtime_ms} ms`)
  if (budgets.memory_bytes) formulation.push(`memory budget: ${(budgets.memory_bytes / 1024 / 1024).toFixed(0)} MiB`)
  if (form.streamPaced) formulation.push('streaming: paced per-iteration (genuine values; emission paced for live view)')
  formulation.push('external spend: $0.00 (zero-cost, enforced server-side)')

  return { request, errors: [], formulation }
}

/** Algorithm options for the selector, from discovered capabilities (always offers `auto` first). */
export function algorithmOptions(caps?: OptimizeCapabilities | null): string[] {
  const discovered = caps?.algorithms ?? []
  // `qaoa_gradient` is a genuine opt-in ATLAS path not listed in the top-level capabilities array
  // (it is a QAOA variational variant); offer it explicitly so users can select the gradient path.
  const extra = discovered.includes('qaoa') && !discovered.includes('qaoa_gradient') ? ['qaoa_gradient'] : []
  return ['auto', ...discovered, ...extra]
}
