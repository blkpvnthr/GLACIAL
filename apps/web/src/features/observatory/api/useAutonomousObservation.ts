/**
 * Autonomous observation controller (CP7.1 §4). Drives the always-on, continuously-animated default
 * experience WITHOUT any user interaction and WITHOUT ever submitting a workload (read-only — so
 * multiple browser sessions never duplicate computation).
 *
 * It discovers recent ATLAS runs, selects the most eligible by the §4 priority, and either
 * subscribes to an actively-executing run (LIVE) or auto-replays recorded/background/fixture runs,
 * looping genuine recorded computations and rotating between them. It recovers from telemetry
 * interruptions (ATLAS unreachable → OFFLINE on the last verified record) and keeps retrying.
 *
 * Genuine evidence only: it animates records ATLAS actually produced (live runs, completed runs,
 * bundled verified captures). It never fabricates a state to keep the picture moving.
 */
import { useEffect, useRef, useState } from 'react'
import { observatoryApi } from './client'
import { isTerminal, type RunRecord } from './types'
import { useObservatory } from '../store'
import { SAMPLE_RUNS } from '../fixtures'
import {
  candidatePriority, isFixtureRun, observationModeInfo, selectObservation,
  type ObservationModeInfo,
} from '../observationLogic'
import { useObservatoryStream } from './useObservatoryStream'

const POLL_MS = 5000       // refresh the run list
const DWELL_TICKS = 3      // ~15s per recorded item before rotating to the next

const FIXTURE_RECORDS: RunRecord[] = SAMPLE_RUNS.map((s) => s.record)
const FIXTURE_IDS: ReadonlySet<string> = new Set(FIXTURE_RECORDS.map((r) => r.run_id))

export interface AutonomousObservation {
  modeInfo: ObservationModeInfo
  atlasAvailable: boolean
  liveRunId: string | null
}

export function useAutonomousObservation(enabled: boolean, backgroundEnabled = false): AutonomousObservation {
  const setRecord = useObservatory((s) => s.setRecord)
  const setLoop = useObservatory((s) => s.setLoop)
  const setMode = useObservatory((s) => s.setMode)
  const record = useObservatory((s) => s.record)

  const [atlasAvailable, setAtlasAvailable] = useState(true)
  const [liveRunId, setLiveRunId] = useState<string | null>(null)

  // Live subscription for an actively-executing run (unconditional hook; null runId = idle).
  const stream = useObservatoryStream({ runId: liveRunId, enabled: enabled && !!liveRunId })

  const tickRef = useRef(0)
  const rotationIdxRef = useRef(0)
  const shownRef = useRef<Set<string>>(new Set())
  const firstTickRef = useRef(true)
  const finalizingRef = useRef(false)
  const liveRunIdRef = useRef<string | null>(null)
  liveRunIdRef.current = liveRunId
  // Live mirror of `enabled` so an in-flight async tick can bail the instant the user goes manual
  // (prevents a late tick from overwriting a just-loaded manual record).
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  // Load a full recorded record into the viewer in looping auto-play (the continuous animation).
  async function showRecorded(rec: RunRecord): Promise<void> {
    if (!enabledRef.current) return // user went manual — do not clobber their loaded record
    setLoop(true)
    setMode('recorded_playback')
    // Fixtures already carry their full result; a live-run summary may not → fetch the full record.
    let full = rec
    if (!isFixtureRun(rec, FIXTURE_IDS) && (rec.result == null || (rec.result.layers?.length ?? 0) === 0)) {
      try { full = await observatoryApi.getRun(rec.run_id) } catch { full = rec }
    }
    setRecord(full)
  }

  // The rotation playlist: eligible terminal runs ordered by §4 priority (so animated quantum runs
  // lead), recency breaking ties, then the bundled verified fixtures (always-available animation).
  function rotation(recent: RunRecord[]): RunRecord[] {
    const ctx = { fixtureIds: FIXTURE_IDS, backgroundEnabled }
    const eligible = recent
      .filter((r) => isTerminal(r.status) && candidatePriority(r, ctx) > 0)
      .sort((a, b) =>
        (candidatePriority(b, ctx) - candidatePriority(a, ctx))
        || ((b.updated_ms ?? 0) - (a.updated_ms ?? 0)))
      .slice(0, 6) // keep the rotation lively (top-priority few) rather than every historical run
    return [...eligible, ...FIXTURE_RECORDS]
  }

  useEffect(() => {
    if (!enabled) return
    let cancelled = false

    const tick = async () => {
      if (cancelled) return
      let recent: RunRecord[] = []
      try {
        const r = await observatoryApi.listRuns(25)
        recent = Array.isArray(r) ? r : []
        if (!cancelled) setAtlasAvailable(true)
      } catch {
        if (!cancelled) setAtlasAvailable(false)
        // Keep showing the current record (OFFLINE); if nothing is loaded, fall back to a fixture.
        if (!useObservatory.getState().record && FIXTURE_RECORDS.length) await showRecorded(FIXTURE_RECORDS[0])
        return
      }
      if (cancelled) return

      // Highest-priority ACTIVE run → observe it live (do not submit anything ourselves).
      const active = selectObservation(
        recent.filter((r) => !isTerminal(r.status)),
        { fixtureIds: FIXTURE_IDS, backgroundEnabled },
      )
      if (active) {
        if (liveRunIdRef.current !== active.run_id) {
          finalizingRef.current = false
          setLiveRunId(active.run_id)
          setLoop(false)
          setMode('live_execution')
        }
        return // stay live; completion is handled by the stream effect below
      }

      // No active run: rotate through recorded computations (loop each for a dwell, then advance).
      if (liveRunIdRef.current) setLiveRunId(null)
      // On the FIRST poll, treat the existing backlog as already-seen so we don't flip through
      // dozens of historical runs — only runs that appear AFTER we start are surfaced as "new".
      if (firstTickRef.current) {
        firstTickRef.current = false
        recent.forEach((r) => { if (isTerminal(r.status)) shownRef.current.add(r.run_id) })
      }
      const list = rotation(recent)
      if (list.length === 0) return
      // Surface a genuinely-new completed real run immediately the first time we see it.
      const fresh = list.find((r) => !isFixtureRun(r, FIXTURE_IDS) && !shownRef.current.has(r.run_id))
      const cur = useObservatory.getState().record
      const advance = tickRef.current % DWELL_TICKS === 0
      tickRef.current += 1
      if (fresh) {
        shownRef.current.add(fresh.run_id)
        rotationIdxRef.current = 0
        await showRecorded(fresh)
      } else if (!cur || advance) {
        rotationIdxRef.current = (rotationIdxRef.current + 1) % list.length
        await showRecorded(list[rotationIdxRef.current])
      }
    }

    // Show a verified fixture IMMEDIATELY so the Observatory animates on open (before the first
    // poll resolves); the tick then refines the selection from live/recent runs.
    if (!useObservatory.getState().record && FIXTURE_RECORDS.length) void showRecorded(FIXTURE_RECORDS[0])
    void tick()
    const id = window.setInterval(tick, POLL_MS)
    return () => { cancelled = true; window.clearInterval(id) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, backgroundEnabled])

  // When the observed LIVE run terminates, fetch its full record and transition to auto-replay.
  useEffect(() => {
    if (!enabled || !liveRunId) return
    if (!isTerminal(stream.lifecycle ?? ('' as never))) return
    if (finalizingRef.current) return
    finalizingRef.current = true
    void (async () => {
      try {
        const full = await observatoryApi.getRun(liveRunId)
        shownRef.current.add(full.run_id)
        setLiveRunId(null)
        await showRecorded(full)
      } catch {
        setLiveRunId(null)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, liveRunId, stream.lifecycle])

  const liveActive = !!liveRunId && !isTerminal(stream.lifecycle ?? ('submitted' as never))
  const modeInfo = observationModeInfo({
    record, atlasAvailable, liveActive, manualHistorical: false, fixtureIds: FIXTURE_IDS,
  })

  return { modeInfo, atlasAvailable, liveRunId }
}
