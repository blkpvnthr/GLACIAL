/**
 * Live ATLAS run-telemetry socket. Subscribes to the backend WS PROXY
 * (`/api/observatory/runs/{runId}/events`) — the browser never holds the ATLAS URL or token;
 * the backend mints the ticket and relays upstream frames verbatim.
 *
 * Mirrors the trading terminal socket (useTerminal) discipline:
 *   • auto-reconnect that RESUMES from the stored cursor (`after_seq` = last seen seq),
 *   • client-side dedup (ignore any frame with `seq <= lastSeq`) as belt-and-suspenders,
 *   • a bounded event buffer (backpressure + bounded frontend memory),
 *   • heartbeats are consumed only to refresh `lastUpdate` — never shown as run events,
 *   • full teardown + state reset on unmount / runId change (no cross-run bleed).
 *
 * It accumulates ONLY genuine relayed events: lifecycle (status/completed/error) and the
 * optimization trajectory. Per-amplitude state is NOT on the wire — it is REST-fetched once the
 * run is terminal (see the page). The stream never re-runs or mutates computation.
 */
import { useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client'
import { wsUrl } from './client'
import type { AtlasEvent, RunStatus } from './types'
import {
  advanceCursor, appendBounded, isHeartbeat, isLiveResolved, shouldAccept,
  statusFromEvent, trajectoryPointsFromEvent, type TrajectoryPoint,
} from './streamLogic'

export type StreamStatus = 'connecting' | 'open' | 'closed'

export interface ObservatoryStream {
  events: AtlasEvent[]
  lastEvent: AtlasEvent | null
  status: StreamStatus
  lastSeq: number | null
  lifecycle: RunStatus | null
  trajectory: TrajectoryPoint[]
  lastUpdate: number | null
  connected: boolean
}

interface Options {
  runId: string | null
  enabled?: boolean
  maxEvents?: number
}

const RECONNECT_MS = 2000

async function sessionToken(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  } catch {
    return null // no session → the backend's dev-anon path (or 1008) decides
  }
}

export function useObservatoryStream({ runId, enabled = true, maxEvents = 500 }: Options): ObservatoryStream {
  const [events, setEvents] = useState<AtlasEvent[]>([])
  const [lastEvent, setLastEvent] = useState<AtlasEvent | null>(null)
  const [status, setStatus] = useState<StreamStatus>('closed')
  const [lastSeq, setLastSeq] = useState<number | null>(null)
  const [lifecycle, setLifecycle] = useState<RunStatus | null>(null)
  const [trajectory, setTrajectory] = useState<TrajectoryPoint[]>([])
  const [lastUpdate, setLastUpdate] = useState<number | null>(null)

  // Resume/dedup high-water mark (survives reconnects); terminal guard stops useless reconnects.
  const cursorRef = useRef<number | null>(null)
  const terminalRef = useRef(false)
  const wsRef = useRef<WebSocket | null>(null)
  const retryRef = useRef<number | null>(null)
  const closedRef = useRef(false)

  useEffect(() => {
    closedRef.current = false
    terminalRef.current = false
    // Reset all per-run state when the run changes (no cross-run bleed).
    cursorRef.current = null
    setEvents([])
    setLastEvent(null)
    setLastSeq(null)
    setLifecycle(null)
    setTrajectory([])
    setLastUpdate(null)

    if (!runId || !enabled) {
      setStatus('closed')
      return
    }

    const scheduleReconnect = () => {
      if (closedRef.current || terminalRef.current || retryRef.current) return
      retryRef.current = window.setTimeout(() => {
        retryRef.current = null
        void connect() // reconnect WITH the stored cursor → resumes, skipping already-seen seq
      }, RECONNECT_MS)
    }

    const connect = async () => {
      if (closedRef.current || terminalRef.current) return
      setStatus('connecting')
      const params = new URLSearchParams()
      // Only send after_seq once we've seen something → first connect receives the full replay.
      if (cursorRef.current != null) params.set('after_seq', String(cursorRef.current))
      const token = await sessionToken()
      if (closedRef.current || terminalRef.current) return
      if (token) params.set('access_token', token)
      const url = wsUrl(`/observatory/runs/${encodeURIComponent(runId)}/events?${params.toString()}`)

      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch {
        scheduleReconnect()
        return
      }
      wsRef.current = ws
      ws.onopen = () => setStatus('open')
      ws.onmessage = (ev) => {
        let frame: AtlasEvent
        try { frame = JSON.parse(ev.data as string) as AtlasEvent } catch { return }
        if (isHeartbeat(frame)) { setLastUpdate(Date.now()); return } // keepalive, not a run event
        if (!shouldAccept(cursorRef.current, frame.seq)) return        // client-side dedup
        cursorRef.current = advanceCursor(cursorRef.current, frame.seq)
        setLastUpdate(Date.now())
        if (typeof frame.seq === 'number') setLastSeq(frame.seq)
        setLastEvent(frame)
        setEvents((prev) => appendBounded(prev, frame, maxEvents))

        const nextStatus = statusFromEvent(frame)
        if (nextStatus) {
          setLifecycle(nextStatus)
          if (isLiveResolved(nextStatus)) terminalRef.current = true // run done → stop reconnecting
        }
        const pts = trajectoryPointsFromEvent(frame)
        if (pts.length) setTrajectory((prev) => prev.concat(pts))
      }
      ws.onclose = () => {
        setStatus('closed')
        scheduleReconnect() // no-op once terminal/closed
      }
      ws.onerror = () => { try { ws.close() } catch { /* noop */ } }
    }

    void connect()
    return () => {
      closedRef.current = true
      if (retryRef.current) window.clearTimeout(retryRef.current)
      retryRef.current = null
      try { wsRef.current?.close() } catch { /* noop */ }
      wsRef.current = null
    }
  }, [runId, enabled, maxEvents])

  return {
    events, lastEvent, status, lastSeq, lifecycle, trajectory, lastUpdate,
    connected: status === 'open',
  }
}
