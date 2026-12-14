/**
 * Live ATLAS run-telemetry stream. Subscribes to the backend SSE endpoint
 * (`GET /api/observatory/runs/{runId}/events/sse`) — the browser never holds the ATLAS URL or
 * token; the backend mints the ticket, opens the upstream ATLAS socket, and relays frames.
 *
 * SSE (not a raw WebSocket) is the transport so live telemetry works on hosts without long-lived
 * server sockets (e.g. Vercel Functions). The channel is server→client only, which SSE models
 * exactly. Discipline is unchanged from the previous socket:
 *   • auto-reconnect that RESUMES from the stored cursor (`after_seq` = last seen seq),
 *   • client-side dedup (ignore any frame with `seq <= lastSeq`) as belt-and-suspenders,
 *   • a bounded event buffer (backpressure + bounded frontend memory),
 *   • heartbeats are consumed only to refresh `lastUpdate` — never shown as run events,
 *   • full teardown + state reset on unmount / runId change (no cross-run bleed).
 *
 * Auth travels as the `Authorization: Bearer` header (fetch-streams can set headers — unlike the
 * old WS, the token never rides in the URL). It accumulates ONLY genuine relayed events;
 * per-amplitude state is REST-fetched once the run is terminal (see the page).
 */
import { useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client'
import type { AtlasEvent, RunStatus } from './types'
import { parseSseStream } from './sseParse'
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
// Same-origin API base (vite/nginx/Vercel route /api to the GLACIAL backend). Mirrors client.ts.
const BASE = (import.meta.env.VITE_GLACIAL_API_BASE ?? '/api') as string

async function sessionToken(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  } catch {
    return null // no session → the backend's dev-anon path (or 401) decides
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
  const abortRef = useRef<AbortController | null>(null)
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

    // Apply one relayed frame to view state (identical classification to the old socket).
    const handleFrame = (frame: AtlasEvent) => {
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

    const connect = async () => {
      if (closedRef.current || terminalRef.current) return
      setStatus('connecting')
      const params = new URLSearchParams()
      // Only send after_seq once we've seen something → first connect receives the full replay.
      if (cursorRef.current != null) params.set('after_seq', String(cursorRef.current))
      const token = await sessionToken()
      if (closedRef.current || terminalRef.current) return

      const controller = new AbortController()
      abortRef.current = controller
      const headers: Record<string, string> = { Accept: 'text/event-stream' }
      if (token) headers['Authorization'] = `Bearer ${token}`
      const qs = params.toString()
      const url = `${BASE.replace(/\/$/, '')}/observatory/runs/${encodeURIComponent(runId)}/events/sse${qs ? `?${qs}` : ''}`

      let response: Response
      try {
        response = await fetch(url, { headers, signal: controller.signal })
      } catch {
        if (!closedRef.current) { setStatus('closed'); scheduleReconnect() }
        return
      }
      if (!response.ok || !response.body) {
        setStatus('closed')
        scheduleReconnect()
        return
      }
      setStatus('open')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const { events: parsed, rest } = parseSseStream(buffer)
          buffer = rest
          for (const ev of parsed) {
            let frame: AtlasEvent
            try { frame = JSON.parse(ev.data) as AtlasEvent } catch { continue }
            handleFrame(frame)
          }
        }
      } catch {
        /* aborted (teardown) or network drop → fall through to close/reconnect */
      }
      setStatus('closed')
      scheduleReconnect() // no-op once terminal/closed
    }

    void connect()
    return () => {
      closedRef.current = true
      if (retryRef.current) window.clearTimeout(retryRef.current)
      retryRef.current = null
      try { abortRef.current?.abort() } catch { /* noop */ }
      abortRef.current = null
    }
  }, [runId, enabled, maxEvents])

  return {
    events, lastEvent, status, lastSeq, lifecycle, trajectory, lastUpdate,
    connected: status === 'open',
  }
}
