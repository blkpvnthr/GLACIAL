/**
 * Pure, renderer-free logic for the autonomous observation controller (CP7.1) and the computational
 * observation modes (§4, §7). Deterministic + unit-tested. It only CLASSIFIES and RANKS genuine
 * ATLAS run records and derives an honest mode label — it never fabricates a workload or a state.
 */
import type { RunRecord, RunStatus } from './api/types'
import { isTerminal } from './api/types'

/** The ATLAS marker a service-level background-observation run carries (contract with ATLAS CP7.1). */
export const BACKGROUND_ORIGIN = 'background_observation'

/** The seven explicit observation modes (§7). */
export type ObservationModeKey =
  | 'LIVE_COMPUTATION'
  | 'AUTOMATIC_REPLAY'
  | 'BACKGROUND_COMPUTATION'
  | 'HISTORICAL_REPLAY'
  | 'CLASSICAL_OPTIMIZATION'
  | 'OFFLINE'
  | 'UNAVAILABLE'

/** True if a run is a service-scheduled background scientific demonstration (not a user workload). */
export function isBackgroundRun(record: RunRecord | null | undefined): boolean {
  const req = record?.request as Record<string, unknown> | undefined
  return !!req && req.origin === BACKGROUND_ORIGIN
}

/** True for a bundled, verified capture (run_id starts with "fixture-" or is in the provided set). */
export function isFixtureRun(record: RunRecord | null | undefined, fixtureIds?: ReadonlySet<string>): boolean {
  const id = record?.run_id
  if (!id) return false
  return id.startsWith('fixture-') || (!!fixtureIds && fixtureIds.has(id))
}

/**
 * Whether a run carries (or will carry) a genuine QUANTUM state to animate. A completed run is
 * quantum iff it reports qubits; a not-yet-complete experiment is treated as quantum (it will).
 * Optimization runs (kind==='optimization' or n_qubits===0 with an optimization result) are classical.
 */
export function isQuantumRun(record: RunRecord | null | undefined): boolean {
  if (!record) return false
  const res = record.result
  if (res) {
    if (res.optimization && (res.n_qubits ?? 0) === 0) return false
    return (res.n_qubits ?? 0) > 0
  }
  return record.kind !== 'optimization'
}

/** A classical optimization run (no quantum state). */
export function isClassicalRun(record: RunRecord | null | undefined): boolean {
  return !!record && !isQuantumRun(record)
}

/** The algorithm id being observed, for explanation/narration lookup (never fabricated). */
export function observedAlgorithm(record: RunRecord | null | undefined): {
  id: string
  isQuantum: boolean
  description: string | null
} {
  if (!record) return { id: '', isQuantum: false, description: null }
  const req = record.request as Record<string, unknown> | undefined
  const obs = record.result?.observables as Record<string, unknown> | undefined
  const id = (typeof obs?.selected_algorithm === 'string' && obs.selected_algorithm)
    || (typeof req?.algorithm === 'string' && req.algorithm)
    || record.kind
    || ''
  return { id, isQuantum: isQuantumRun(record), description: null }
}

function statusOf(record: RunRecord): RunStatus {
  return record.status
}
function isActive(record: RunRecord): boolean {
  return !isTerminal(statusOf(record))
}
function isCompleted(record: RunRecord): boolean {
  return statusOf(record) === 'completed'
}
function recencyOf(record: RunRecord): number {
  return record.updated_ms ?? record.created_ms ?? 0
}

export interface SelectionContext {
  fixtureIds?: ReadonlySet<string>
  /** Background workloads are only eligible when explicitly enabled (§4 tier 5, §6). */
  backgroundEnabled?: boolean
}

/**
 * Priority score for the observation selection (§4). Higher wins; recency breaks ties. Background
 * runs form their own lower tier (directive ranks recorded verified quantum above background).
 * Returns a negative score for background runs when background is not enabled (⇒ filtered out).
 */
export function candidatePriority(record: RunRecord, ctx: SelectionContext = {}): number {
  const background = isBackgroundRun(record)
  if (background && !ctx.backgroundEnabled) return -1 // ineligible unless explicitly enabled
  const quantum = isQuantumRun(record)
  const fixture = isFixtureRun(record, ctx.fixtureIds)
  if (background) return 60 // tier 5 — explicitly identified background scientific computation
  if (isActive(record)) return quantum ? 100 : 90 // tier 1 / 2 — authorized active workloads
  if (isCompleted(record) && quantum && !fixture) return 80 // tier 3 — recently completed quantum
  if (quantum && fixture) return 70 // tier 4 — previously recorded, verified quantum
  if (isCompleted(record) && !quantum && !fixture) return 50 // completed classical (below quantum)
  return 10 // tier 6 — last available verified / offline fallback
}

/**
 * Select the best observation from candidates by priority (recency breaks ties). Ineligible
 * (negative-priority) candidates are dropped. Returns null when nothing is eligible.
 */
export function selectObservation(candidates: RunRecord[], ctx: SelectionContext = {}): RunRecord | null {
  let best: RunRecord | null = null
  let bestScore = -Infinity
  for (const c of candidates) {
    const score = candidatePriority(c, ctx)
    if (score < 0) continue
    if (score > bestScore || (score === bestScore && best && recencyOf(c) > recencyOf(best))) {
      best = c
      bestScore = score
    }
  }
  return best
}

export interface ModeContext {
  record: RunRecord | null
  atlasAvailable: boolean
  /** The controller is subscribed to an actively-executing run (non-terminal). */
  liveActive: boolean
  /** The user explicitly loaded this from history (manual historical replay). */
  manualHistorical: boolean
  fixtureIds?: ReadonlySet<string>
}

export interface ObservationModeInfo {
  key: ObservationModeKey
  label: string
  /** UI tone hint. */
  tone: 'ok' | 'accent' | 'stale' | 'down'
  detail: string
}

/**
 * Derive the honest observation-mode label (§7). Order of checks matters: unavailability and the
 * offline fallback win first, then the specific workload kind. NEVER labels paced/recorded playback
 * as active numerical computation (only `liveActive` on a non-terminal run yields LIVE_COMPUTATION).
 */
export function observationModeInfo(ctx: ModeContext): ObservationModeInfo {
  const { record } = ctx
  if (!record) {
    return { key: 'UNAVAILABLE', label: 'UNAVAILABLE', tone: 'down',
             detail: 'No authorized computational evidence is available.' }
  }
  if (!ctx.atlasAvailable && !ctx.liveActive) {
    return { key: 'OFFLINE', label: 'OFFLINE', tone: 'stale',
             detail: 'ATLAS is unavailable — showing the last verified recorded computation.' }
  }
  if (isBackgroundRun(record)) {
    return { key: 'BACKGROUND_COMPUTATION', label: 'BACKGROUND COMPUTATION', tone: 'accent',
             detail: 'A service-scheduled scientific demonstration workload (explicitly identified; not a financial workload).' }
  }
  if (ctx.liveActive && isActive(record)) {
    return isClassicalRun(record)
      ? { key: 'CLASSICAL_OPTIMIZATION', label: 'LIVE COMPUTATION · CLASSICAL', tone: 'ok',
          detail: 'Observing an actively executing classical optimization workload.' }
      : { key: 'LIVE_COMPUTATION', label: 'LIVE COMPUTATION', tone: 'ok',
          detail: 'Observing an actively executing quantum computational workload.' }
  }
  if (isClassicalRun(record)) {
    return { key: 'CLASSICAL_OPTIMIZATION', label: 'CLASSICAL OPTIMIZATION', tone: 'accent',
             detail: 'Observing a classical mathematical optimization workload — no quantum state is involved.' }
  }
  if (ctx.manualHistorical) {
    return { key: 'HISTORICAL_REPLAY', label: 'HISTORICAL REPLAY', tone: 'accent',
             detail: 'Viewing a previously persisted computational record (the computation has already completed).' }
  }
  return { key: 'AUTOMATIC_REPLAY', label: 'AUTOMATIC REPLAY', tone: 'accent',
           detail: 'Automatically replaying a recorded computation — the underlying computation has already completed.' }
}
