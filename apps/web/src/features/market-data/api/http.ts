/**
 * Low-level HTTP for the market-data feature. Reuses the trading client's auth discipline
 * (Supabase bearer + X-Tenant-Id, via `authHeader`) and origin (`API_BASE`) so there is ONE
 * boundary and ONE token path — the browser never sees broker/service credentials, and a
 * failure throws a typed error rather than fabricating data.
 *
 * `path` is relative to the GLACIAL API base, e.g. '/trading/clock' or '/universes'.
 */
import { API_BASE, authHeader, TradingApiError } from '../../trading/api/client'

async function go<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const auth = await authHeader()
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}), ...auth },
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new TradingApiError(0, 'no_service', 'The GLACIAL backend is unreachable.')
  }
  if (res.status === 204) return undefined as T
  if (!res.ok) {
    let body: { detail?: string; code?: string } = {}
    try { body = await res.json() } catch { /* non-JSON */ }
    throw new TradingApiError(
      res.status,
      body.code ?? (res.status === 401 ? 'unauthenticated' : res.status === 403 ? 'forbidden' : 'error'),
      body.detail ?? `Request failed (${res.status})`,
    )
  }
  return (await res.json()) as T
}

export const apiGet = <T>(path: string, signal?: AbortSignal) => go<T>(path, undefined, signal)
export const apiSend = <T>(path: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown) =>
  go<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })

export { TradingApiError }
