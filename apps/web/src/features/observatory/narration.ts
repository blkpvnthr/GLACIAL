/**
 * Deterministic, metadata-driven computational narration (CP7.2 §12). Pure + unit-tested. Given the
 * genuine observed state (mode, status, playback stage, algorithm kind) it returns ONE plain-English
 * sentence describing what is actually happening. It NEVER infers unsupported computational stages,
 * never claims active numerical computation during replay/paced emission, and needs NO language
 * model or external service.
 */
import type { RunStatus } from './api/types'
import type { ObservationModeKey } from './observationLogic'

export interface NarrationContext {
  modeKey: ObservationModeKey
  isQuantum: boolean
  /** Live lifecycle status when actively executing; null for recorded/replay. */
  status: RunStatus | null
  /** Recorded playback cursor (used only to describe the replay stage, never to claim computation). */
  layerIndex: number
  layerCount: number
  /** Optimization: whether the run converged (from the genuine result). */
  converged?: boolean
}

type Stage = 'preparing' | 'initial' | 'evolving' | 'final'

function playbackStage(layerIndex: number, layerCount: number): Stage {
  if (layerCount <= 0) return 'final'
  if (layerIndex <= 0) return 'initial'
  if (layerIndex >= layerCount - 1) return 'final'
  return 'evolving'
}

/** The single narration line for the current genuine observation state. */
export function narrate(ctx: NarrationContext): string {
  switch (ctx.modeKey) {
    case 'UNAVAILABLE':
      return 'No authorized computation is available to observe right now.'
    case 'OFFLINE':
      return 'ATLAS is currently unavailable. The visualization is displaying a previously recorded computation.'
    case 'CLASSICAL_OPTIMIZATION': {
      if (ctx.status && ctx.status !== 'completed' && !['failed', 'cancelled', 'rejected'].includes(ctx.status)) {
        return 'The optimizer is evaluating candidate solutions against the objective.'
      }
      if (ctx.converged) return 'The optimizer has identified a candidate solution. This is a classical workload — no quantum state is involved.'
      return 'This is a classical optimization workload. No quantum state is involved.'
    }
    case 'LIVE_COMPUTATION': {
      const s = ctx.status
      if (s === 'submitted' || s === 'validating' || s === 'queued') {
        return 'ATLAS is preparing the computation.'
      }
      if (s === 'failed' || s === 'cancelled' || s === 'rejected') {
        return `The computation ended early (${s}). No further state will evolve.`
      }
      if (s === 'completed') {
        return 'The computation has completed. You are now observing a replay of its recorded state evolution.'
      }
      // running / verifying
      return 'The circuit is applying operations that change the quantum state’s amplitudes and phases.'
    }
    case 'BACKGROUND_COMPUTATION':
    case 'AUTOMATIC_REPLAY':
    case 'HISTORICAL_REPLAY':
    default: {
      const prefix = ctx.modeKey === 'BACKGROUND_COMPUTATION'
        ? 'This is a background scientific demonstration. '
        : ''
      if (!ctx.isQuantum) return `${prefix}This is a classical optimization workload. No quantum state is involved.`
      switch (playbackStage(ctx.layerIndex, ctx.layerCount)) {
        case 'initial':
          return `${prefix}This replay begins with the initial quantum state that ATLAS prepared.`
        case 'evolving':
          return `${prefix}The circuit is applying operations that change the state’s amplitudes and phases; quantum interference is reshaping the measurement probabilities.`
        case 'final':
          return `${prefix}The computation has completed. You are observing a replay of its recorded state evolution.`
        default:
          return `${prefix}Observing a recorded quantum computation.`
      }
    }
  }
}
