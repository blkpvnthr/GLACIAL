/**
 * Pure, renderer-free helpers for the Observatory live-telemetry stream (unit-tested in
 * streamLogic.test.ts). They reshape genuine relayed ATLAS events into the hook's view state —
 * sequence dedup, resume-cursor advance, trajectory accumulation, and the live→recorded mode
 * transition. NONE of them fabricate computational data: a heartbeat is never a run event, and a
 * frame with no numeric `seq` or no numeric trajectory fields is simply not accumulated.
 */
import type { AtlasEvent, ObservatoryMode, RunStatus } from './types'
import { isTerminal } from './types'

/** All lifecycle statuses ATLAS may report in a `status` event payload. */
const RUN_STATUSES: readonly RunStatus[] = [
  'submitted', 'validating', 'queued', 'running', 'verifying',
  'completed', 'failed', 'cancelled', 'rejected',
]

/**
 * Whether a freshly-arrived event should be ACCEPTED (not a duplicate). An event is a duplicate
 * when its `seq` is `<= lastSeq` (already seen — e.g. ATLAS buffer-replay on a resume reconnect).
 * A frame with no numeric `seq` is always accepted (we never silently drop an unclassifiable
 * frame); the caller forwards it but does not advance the cursor.
 */
export function shouldAccept(lastSeq: number | null, seq: unknown): boolean {
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return true
  if (lastSeq == null) return true
  return seq > lastSeq
}

/**
 * Advance the resume cursor / dedup high-water mark. Returns the larger of the current cursor and
 * the event's `seq`; a non-numeric `seq` leaves the cursor unchanged.
 */
export function advanceCursor(lastSeq: number | null, seq: unknown): number | null {
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return lastSeq
  if (lastSeq == null) return seq
  return Math.max(lastSeq, seq)
}

/** Append `item` to a bounded ring buffer keeping at most `max` entries (oldest dropped). */
export function appendBounded<T>(buffer: readonly T[], item: T, max: number): T[] {
  if (max <= 0) return []
  const base = buffer.length >= max ? buffer.slice(buffer.length - max + 1) : buffer
  return [...base, item]
}

/** True for the keepalive frame (clearly labelled, NOT computational data). */
export function isHeartbeat(frame: { kind?: unknown } | null | undefined): boolean {
  return !!frame && frame.kind === 'heartbeat'
}

/**
 * Derive the run lifecycle status an event implies, or null when it carries none.
 * `completed` kind → 'completed'; `error` kind → 'failed'; `status` kind → its payload.status
 * (validated against the known lifecycle statuses). Other kinds (layer/trajectory/…) → null.
 */
export function statusFromEvent(evt: Pick<AtlasEvent, 'kind' | 'payload'>): RunStatus | null {
  if (evt.kind === 'completed') return 'completed'
  if (evt.kind === 'error') return 'failed'
  if (evt.kind === 'status') {
    const s = (evt.payload as { status?: unknown } | undefined)?.status
    if (typeof s === 'string' && (RUN_STATUSES as readonly string[]).includes(s)) {
      return s as RunStatus
    }
  }
  return null
}

export interface TrajectoryPoint { iter: number; objective: number; gradient_norm?: number | null }

/** Coerce one trajectory record (`{iter, objective, gradient_norm?}`) or null if non-numeric. */
function coerceTrajectoryPoint(p: unknown): TrajectoryPoint | null {
  const r = p as { iter?: unknown; objective?: unknown; gradient_norm?: unknown } | undefined
  const iter = r?.iter
  const objective = r?.objective
  if (typeof iter !== 'number' || !Number.isFinite(iter)) return null
  if (typeof objective !== 'number' || !Number.isFinite(objective)) return null
  const g = r?.gradient_norm
  const gradient_norm = typeof g === 'number' && Number.isFinite(g) ? g : null
  return { iter, objective, gradient_norm }
}

/**
 * Extract an optimization trajectory point from a `trajectory` event, or null when the payload
 * lacks numeric `iter`/`objective`. Never invents a curve — only genuine relayed points. Kept for
 * back-compat; prefer {@link trajectoryPointsFromEvent}, which also handles a `points[]` batch.
 */
export function trajectoryPointFromEvent(
  evt: Pick<AtlasEvent, 'kind' | 'payload'>,
): TrajectoryPoint | null {
  if (evt.kind !== 'trajectory') return null
  return coerceTrajectoryPoint(evt.payload)
}

/**
 * Extract ALL trajectory points from a `trajectory` event. ATLAS's `/optimize` emits a single
 * `trajectory` event whose `payload.points` is the full (bounded) trajectory array; a future
 * per-iteration path may instead emit one event with top-level `{iter, objective}`. This handles
 * BOTH: a `points[]` batch is expanded; otherwise the top-level payload is coerced to one point.
 * Non-numeric records are dropped (never fabricated), so `[]` means "no genuine points here".
 */
export function trajectoryPointsFromEvent(
  evt: Pick<AtlasEvent, 'kind' | 'payload'>,
): TrajectoryPoint[] {
  if (evt.kind !== 'trajectory') return []
  const payload = evt.payload as { points?: unknown } | undefined
  if (Array.isArray(payload?.points)) {
    return payload.points
      .map(coerceTrajectoryPoint)
      .filter((p): p is TrajectoryPoint => p != null)
  }
  const single = coerceTrajectoryPoint(evt.payload)
  return single ? [single] : []
}

/** True once a live run's lifecycle has reached a terminal status (completed/failed/…). */
export function isLiveResolved(lifecycle: RunStatus | null): boolean {
  return lifecycle != null && isTerminal(lifecycle)
}

/**
 * The Observatory mode after the live stream settles. While a run is non-terminal it stays in
 * `live_execution`; once terminal the viewer transitions to `recorded_playback` (the completed
 * run's captured per-layer snapshots play back client-side). Loading a run from history is a
 * separate, explicit `historical_replay` entry point (not derived here).
 */
export function modeAfterLifecycle(
  current: ObservatoryMode,
  lifecycle: RunStatus | null,
): ObservatoryMode {
  if (current !== 'live_execution') return current
  return isLiveResolved(lifecycle) ? 'recorded_playback' : 'live_execution'
}
