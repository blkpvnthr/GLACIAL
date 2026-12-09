import { describe, it, expect } from 'vitest'
import {
  shouldAccept, advanceCursor, appendBounded, isHeartbeat, statusFromEvent,
  trajectoryPointFromEvent, isLiveResolved, modeAfterLifecycle,
} from './streamLogic'
import type { AtlasEvent } from './types'

function evt(partial: Partial<AtlasEvent>): AtlasEvent {
  return { seq: 1, run_id: 'r1', ts_ms: 0, schema: 'atlas.v1', kind: 'status', payload: {}, ...partial }
}

describe('shouldAccept (seq dedup)', () => {
  it('accepts everything before any seq is seen', () => {
    expect(shouldAccept(null, 0)).toBe(true)
    expect(shouldAccept(null, 7)).toBe(true)
  })
  it('rejects a seq <= the high-water mark (duplicate / buffer replay)', () => {
    expect(shouldAccept(5, 5)).toBe(false)
    expect(shouldAccept(5, 4)).toBe(false)
    expect(shouldAccept(5, 6)).toBe(true)
  })
  it('accepts a frame with no numeric seq (never silently dropped)', () => {
    expect(shouldAccept(5, undefined)).toBe(true)
    expect(shouldAccept(5, NaN)).toBe(true)
    expect(shouldAccept(5, 'x' as unknown)).toBe(true)
  })
})

describe('advanceCursor', () => {
  it('takes the max of the current cursor and the event seq', () => {
    expect(advanceCursor(null, 3)).toBe(3)
    expect(advanceCursor(3, 7)).toBe(7)
    expect(advanceCursor(7, 3)).toBe(7) // out-of-order never regresses the resume cursor
  })
  it('leaves the cursor unchanged for a non-numeric seq', () => {
    expect(advanceCursor(4, undefined)).toBe(4)
    expect(advanceCursor(null, NaN)).toBeNull()
  })
})

describe('appendBounded (backpressure)', () => {
  it('keeps at most max entries, dropping the oldest', () => {
    let buf: number[] = []
    for (let i = 1; i <= 5; i++) buf = appendBounded(buf, i, 3)
    expect(buf).toEqual([3, 4, 5])
  })
  it('max<=0 yields an empty buffer', () => {
    expect(appendBounded([1, 2], 3, 0)).toEqual([])
  })
})

describe('isHeartbeat', () => {
  it('detects the keepalive frame only', () => {
    expect(isHeartbeat({ kind: 'heartbeat' })).toBe(true)
    expect(isHeartbeat({ kind: 'status' })).toBe(false)
    expect(isHeartbeat(null)).toBe(false)
  })
})

describe('statusFromEvent (lifecycle extraction)', () => {
  it('maps completed/error kinds to terminal statuses', () => {
    expect(statusFromEvent(evt({ kind: 'completed' }))).toBe('completed')
    expect(statusFromEvent(evt({ kind: 'error' }))).toBe('failed')
  })
  it('reads a validated status from a status-event payload', () => {
    expect(statusFromEvent(evt({ kind: 'status', payload: { status: 'running' } }))).toBe('running')
    expect(statusFromEvent(evt({ kind: 'status', payload: { status: 'cancelled' } }))).toBe('cancelled')
  })
  it('ignores an unknown status string and non-lifecycle kinds', () => {
    expect(statusFromEvent(evt({ kind: 'status', payload: { status: 'bogus' } }))).toBeNull()
    expect(statusFromEvent(evt({ kind: 'layer', payload: {} }))).toBeNull()
    expect(statusFromEvent(evt({ kind: 'trajectory', payload: {} }))).toBeNull()
  })
})

describe('trajectoryPointFromEvent (trajectory accumulation)', () => {
  it('extracts numeric iter/objective from a trajectory event', () => {
    expect(trajectoryPointFromEvent(evt({ kind: 'trajectory', payload: { iter: 3, objective: -1.25 } })))
      .toEqual({ iter: 3, objective: -1.25 })
  })
  it('returns null for non-trajectory kinds or missing/non-numeric fields', () => {
    expect(trajectoryPointFromEvent(evt({ kind: 'status', payload: { iter: 1, objective: 2 } }))).toBeNull()
    expect(trajectoryPointFromEvent(evt({ kind: 'trajectory', payload: { iter: 1 } }))).toBeNull()
    expect(trajectoryPointFromEvent(evt({ kind: 'trajectory', payload: { iter: 'x', objective: 2 } }))).toBeNull()
  })
})

describe('isLiveResolved + modeAfterLifecycle (mode transition from status)', () => {
  it('a non-terminal lifecycle is not resolved and stays in live_execution', () => {
    expect(isLiveResolved('running')).toBe(false)
    expect(isLiveResolved(null)).toBe(false)
    expect(modeAfterLifecycle('live_execution', 'running')).toBe('live_execution')
    expect(modeAfterLifecycle('live_execution', null)).toBe('live_execution')
  })
  it('a terminal lifecycle resolves and transitions live_execution → recorded_playback', () => {
    expect(isLiveResolved('completed')).toBe(true)
    expect(isLiveResolved('failed')).toBe(true)
    expect(modeAfterLifecycle('live_execution', 'completed')).toBe('recorded_playback')
    expect(modeAfterLifecycle('live_execution', 'failed')).toBe('recorded_playback')
  })
  it('never overrides a non-live mode (recorded/historical are explicit)', () => {
    expect(modeAfterLifecycle('historical_replay', 'completed')).toBe('historical_replay')
    expect(modeAfterLifecycle('recorded_playback', 'running')).toBe('recorded_playback')
  })
})
