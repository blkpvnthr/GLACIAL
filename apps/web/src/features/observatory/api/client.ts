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
  Capabilities, Envelope, ExperimentRequest, ObservatoryTelemetry, OptimizationRequest,
  OptimizeCapabilities, RunRecord, SavedExperimentSummary, SavedIntegrity,
} from './types'
import { parseExportFilename } from '../savedLogic'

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

/** The (relative) export URL for a saved run. NOTE: the export endpoint is authenticated with a
 *  bearer token, so a plain anchor href cannot download it — use `fetchSavedExport` (below), which
 *  attaches auth and reads the attachment. Exposed for completeness/testing. */
export function exportSavedUrl(runId: string): string {
  return `${API}/saved/${encodeURIComponent(runId)}/export`
}

/**
 * Authenticated fetch of a saved run's JSON export (`GET /saved/{id}/export`). Returns the raw
 * attachment text plus the server-provided filename — the caller turns it into a browser download
 * (keeps DOM out of this module). Replay/export read ONLY from GLACIAL's store; ATLAS is untouched.
 */
export async function fetchSavedExport(
  runId: string, signal?: AbortSignal,
): Promise<{ filename: string; text: string }> {
  const auth = await authHeader()
  let res: Response
  try {
    res = await fetch(exportSavedUrl(runId), { signal, headers: { ...auth } })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new ObservatoryApiError(0, 'no_service', 'The GLACIAL backend is unreachable.')
  }
  if (!res.ok) {
    let body: { detail?: string; code?: string } = {}
    try { body = await res.json() } catch { /* non-JSON */ }
    throw new ObservatoryApiError(res.status, body.code ?? 'error',
      body.detail ?? `Export failed (${res.status})`)
  }
  const text = await res.text()
  const filename = parseExportFilename(res.headers.get('Content-Disposition'), `${runId}.json`)
  return { filename, text }
}

export const observatoryApi = {
  /** Capability discovery (algorithms/backends/representations/hardware/policy). */
  capabilities: (signal?: AbortSignal) =>
    request<Capabilities>('/capabilities', undefined, signal),
  /** Submit a new experiment; returns the initial (non-terminal) RunRecord to poll. */
  submitExperiment: (req: ExperimentRequest, signal?: AbortSignal) =>
    request<RunRecord>('/experiments', { method: 'POST', body: JSON.stringify(req) }, signal),
  /** ATLAS-discovered optimization capabilities (algorithms/kinds/objectives). Never hardcoded. */
  optimizeCapabilities: (signal?: AbortSignal) =>
    request<OptimizeCapabilities>('/optimize/capabilities', undefined, signal),
  /** Submit a mathematical-optimization workload; returns a RunRecord (same lifecycle as experiments). */
  submitOptimization: (req: OptimizationRequest, signal?: AbortSignal) =>
    request<RunRecord>('/optimize', { method: 'POST', body: JSON.stringify(req) }, signal),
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

  // ── durable, owner-scoped saved experiments (GLACIAL persistence; survives ATLAS restart) ──
  /** Persist the CURRENT user's run: the backend FETCHES the RunRecord from ATLAS by run_id
   *  (never trusting a client body) and stores it. Returns the saved summary. */
  saveExperiment: (runId: string, signal?: AbortSignal) =>
    request<SavedExperimentSummary>(
      `/experiments/${encodeURIComponent(runId)}/save`, { method: 'POST' }, signal),
  /** List the OWNER's saved experiments (summaries, newest first); optional `q` substring filter. */
  listSaved: (q?: string, signal?: AbortSignal) =>
    request<SavedExperimentSummary[]>(
      `/saved${q ? `?q=${encodeURIComponent(q)}` : ''}`, undefined, signal),
  /** The owner's full saved RunRecord — the replay source (survives an ATLAS restart). */
  getSaved: (runId: string, signal?: AbortSignal) =>
    request<RunRecord>(`/saved/${encodeURIComponent(runId)}`, undefined, signal),
  /** Integrity check: the stored record is well-formed and still carries its stored evidence_hash. */
  savedIntegrity: (runId: string, signal?: AbortSignal) =>
    request<SavedIntegrity>(`/saved/${encodeURIComponent(runId)}/integrity`, undefined, signal),
  /** Re-submit the STORED request to ATLAS → a NEW run (explicit; separate from replay). */
  rerunSaved: (runId: string, signal?: AbortSignal) =>
    request<RunRecord>(`/saved/${encodeURIComponent(runId)}/rerun`, { method: 'POST' }, signal),
  /** Delete the owner's saved run. */
  deleteSaved: (runId: string, signal?: AbortSignal) =>
    request<{ run_id: string; deleted: boolean }>(
      `/saved/${encodeURIComponent(runId)}`, { method: 'DELETE' }, signal),
}
