/**
 * Shared, batched, ref-counted snapshot subscription (M7, directive §7/§9).
 *
 * Instead of each SecurityCard opening its own poll, every visible card registers its symbol
 * with ONE bus that polls `/trading/snapshots` for the whole visible set in batches (≤50/call,
 * matching the backend), de-duplicates in-flight requests, and fans results back out. This
 * bounds subscription count + provider load regardless of catalog size. Never fabricates: on
 * failure the last-good snapshot is kept and the bus `state` goes stale/unavailable honestly.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { marketDataApi } from './client'
import type { DataState } from '../../trading/api/types'
import type { Feed, Snapshot } from './types'

const CHUNK = 50

interface BusValue {
  register: (symbols: string[]) => void
  unregister: (symbols: string[]) => void
  snapshots: Record<string, Snapshot>
  state: DataState
  asOfNs: number | null
  version: number // bump to notify consumers of new data
}

const SnapshotBusContext = createContext<BusValue | null>(null)

export function SnapshotBusProvider(props: {
  account?: string
  feed?: Feed
  intervalMs?: number
  children: ReactNode
}) {
  const { account, feed, intervalMs = 5000, children } = props
  const counts = useRef<Map<string, number>>(new Map())
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot>>({})
  const [state, setState] = useState<DataState>('unavailable')
  const [asOfNs, setAsOfNs] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const inflight = useRef(false)

  const register = useMemo(() => (symbols: string[]) => {
    for (const s of symbols) counts.current.set(s, (counts.current.get(s) ?? 0) + 1)
  }, [])
  const unregister = useMemo(() => (symbols: string[]) => {
    for (const s of symbols) {
      const n = (counts.current.get(s) ?? 0) - 1
      if (n <= 0) counts.current.delete(s)
      else counts.current.set(s, n)
    }
  }, [])

  // reset cached prices when the account/feed changes (no cross-account bleed)
  useEffect(() => {
    setSnapshots({}); setState('unavailable'); setAsOfNs(null)
  }, [account, feed])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    const poll = async () => {
      if (inflight.current) return
      const symbols = Array.from(counts.current.keys())
      if (symbols.length === 0) { setState('unavailable'); return }
      inflight.current = true
      try {
        const chunks: string[][] = []
        for (let i = 0; i < symbols.length; i += CHUNK) chunks.push(symbols.slice(i, i + CHUNK))
        const results = await Promise.all(
          chunks.map((c) => marketDataApi.snapshots(c, { account, feed }, controller.signal)),
        )
        if (cancelled) return
        const merged: Record<string, Snapshot> = {}
        let worst: DataState = 'ok'
        let latest: number | null = null
        for (const env of results) {
          if (env.state === 'unavailable') worst = 'unavailable'
          else if (env.state === 'stale' && worst !== 'unavailable') worst = 'stale'
          if (env.as_of_ns != null) latest = Math.max(latest ?? 0, env.as_of_ns)
          for (const [sym, snap] of Object.entries(env.data ?? {})) merged[sym] = snap
        }
        setSnapshots((prev) => ({ ...prev, ...merged }))
        setState(worst)
        setAsOfNs(latest)
        setVersion((v) => v + 1)
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || cancelled) return
        setState((prev) => (prev === 'ok' ? 'stale' : 'unavailable')) // keep last-good, degrade honestly
      } finally {
        inflight.current = false
      }
    }

    void poll()
    const id = window.setInterval(() => void poll(), intervalMs)
    return () => { cancelled = true; controller.abort(); window.clearInterval(id) }
  }, [account, feed, intervalMs])

  const value = useMemo<BusValue>(
    () => ({ register, unregister, snapshots, state, asOfNs, version }),
    [register, unregister, snapshots, state, asOfNs, version],
  )
  return <SnapshotBusContext.Provider value={value}>{children}</SnapshotBusContext.Provider>
}

/** Subscribe to snapshots for `symbols` while mounted (ref-counted). Returns latest + state. */
export function useSnapshots(symbols: string[]): {
  snapshots: Record<string, Snapshot>
  state: DataState
  asOfNs: number | null
} {
  const bus = useContext(SnapshotBusContext)
  const key = symbols.join(',')
  useEffect(() => {
    if (!bus || symbols.length === 0) return
    bus.register(symbols)
    return () => bus.unregister(symbols)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bus, key])
  if (!bus) return { snapshots: {}, state: 'unavailable', asOfNs: null }
  const subset: Record<string, Snapshot> = {}
  for (const s of symbols) if (bus.snapshots[s]) subset[s] = bus.snapshots[s]
  return { snapshots: subset, state: bus.state, asOfNs: bus.asOfNs }
}

export function useSnapshot(symbol: string): { snapshot: Snapshot | null; state: DataState; asOfNs: number | null } {
  const { snapshots, state, asOfNs } = useSnapshots(symbol ? [symbol] : [])
  return { snapshot: snapshots[symbol] ?? null, state, asOfNs }
}
