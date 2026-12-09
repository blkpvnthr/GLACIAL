/**
 * The single boundary between the ATLAS Quantum Observatory UI and the authenticated GLACIAL
 * backend (`/api/observatory/*`). It mirrors the trading `client.ts` discipline exactly:
 *
 *   IT NEVER FABRICATES. Every failure throws a typed ObservatoryApiError; computational data
 *   (amplitudes, probabilities, verification, cost) is ONLY ever what ATLAS actually returned.
 *
 * Auth: attaches the user's short-lived Supabase access token when a session exists, plus the
 * authorized `X-Tenant-Id` (shared with the trading surface via its UI store). Computation stays
 * in ATLAS; the browser only consumes the versioned Observatory contract (api/types.ts).
 */
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client'
import { useTradingUi } from '../../trading/store'
import { wsUrl as tradingWsUrl } from '../../trading/api/client'
import type {
  Capabilities, Envelope, ExperimentRequest, ObservatoryTelemetry, RunRecord,
} from './types'

const BASE = (import.meta.env.VITE_GLACIAL_API_BASE ?? '/api') as string
const API = `${BASE.replace(/\/$/, '')}/observatory`

export class ObservatoryApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ObservatoryApiError'
    this.status = status
    this.code = code
  }
}

async function authHeader(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {}
  const tenantId = useTradingUi.getState().tenantId
  if (tenantId) headers['X-Tenant-Id'] = tenantId
  if (!isSupabaseConfigured || !supabase) return headers
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (token) headers['Authorization'] = `Bearer ${token}`
  } catch { /* no session → unauthenticated request */ }
  return headers
}

async function request<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const auth = await authHeader()
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}), ...auth },
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new ObservatoryApiError(0, 'no_service', 'The GLACIAL backend is unreachable.')
  }
  if (response.status === 204) return undefined as T
  if (!response.ok) {
    let body: { detail?: string; code?: string } = {}
    try { body = await response.json() } catch { /* non-JSON */ }
    throw new ObservatoryApiError(
      response.status,
      body.code ?? (response.status === 401 ? 'unauthenticated' : response.status === 403 ? 'forbidden' : 'error'),
      body.detail ?? `Request failed (${response.status})`,
    )
  }
  return (await response.json()) as T
}

/** Observatory WebSocket origin — reuses the trading same-origin ws:// / wss:// derivation. */
export function wsUrl(path: string): string {
  return tradingWsUrl(path)
}

export const observatoryApi = {
  /** Capability discovery (algorithms/backends/representations/hardware/policy). */
  capabilities: (signal?: AbortSignal) =>
    request<Capabilities>('/capabilities', undefined, signal),
  /** Submit a new experiment; returns the initial (non-terminal) RunRecord to poll. */
  submitExperiment: (req: ExperimentRequest, signal?: AbortSignal) =>
    request<RunRecord>('/experiments', { method: 'POST', body: JSON.stringify(req) }, signal),
  /** Fetch a run (including its full RunResult once terminal). */
  getRun: (id: string, signal?: AbortSignal) =>
    request<RunRecord>(`/runs/${encodeURIComponent(id)}`, undefined, signal),
  /** Recent runs (newest first), bounded by `limit`. */
  listRuns: (limit = 20, signal?: AbortSignal) =>
    request<RunRecord[]>(`/runs?limit=${limit}`, undefined, signal),
  /** Request cancellation of an in-flight run. */
  cancelRun: (id: string, signal?: AbortSignal) =>
    request<RunRecord>(`/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }, signal),
  /** Short-lived ticket to authorize the live event WebSocket. */
  wsTicket: (signal?: AbortSignal) =>
    request<{ ticket: string; expires_ms: number }>('/ws-ticket', { method: 'POST' }, signal),
  /** Runtime telemetry (queue/slots/total_runs always; cpu/memory null ⇒ render UNAVAILABLE). */
  telemetry: (signal?: AbortSignal) =>
    request<Envelope<ObservatoryTelemetry>>('/telemetry', undefined, signal),
}
