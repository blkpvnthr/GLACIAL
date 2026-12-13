/**
 * Market-data + universe API clients (M7). The browser calls the GLACIAL backend only.
 * Market-data reads are under /trading/*; universe persistence under /universes.
 * Every market response is an Envelope carrying honest provenance; universe responses are
 * owner-scoped + entitlement-limited server-side. Nothing here fabricates data.
 */
import { apiGet, apiSend } from './http'
import type {
  ActiveUniverseEnvelope, BarsEnvelope, CatalogEnvelope, ClockEnvelope,
  DuplicateRequest, MoverCategory, MoversEnvelope, ScannerEnvelope, ScreenEnvelope,
  ScreenFilters, SnapshotsEnvelope, Timeframe, UniverseCreateRequest, UniverseDetail,
  UniverseHandoffV1, UniverseListResponse, UniversePatchRequest, UniverseSnapshot,
  UniverseSummary, SnapshotCreateRequest,
} from './types'
import type { Envelope } from '../../trading/api/types'

const q = (params: Record<string, string | number | boolean | null | undefined>): string => {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const marketDataApi = {
  clock: (account?: string, signal?: AbortSignal) =>
    apiGet<ClockEnvelope>(`/trading/clock${q({ account })}`, signal),
  snapshots: (symbols: string[], opts: { account?: string; feed?: string } = {}, signal?: AbortSignal) =>
    apiGet<SnapshotsEnvelope>(`/trading/snapshots${q({ symbols: symbols.join(','), ...opts })}`, signal),
  bars: (symbols: string[], timeframe: Timeframe, opts: { account?: string; feed?: string } = {}, signal?: AbortSignal) =>
    apiGet<BarsEnvelope>(`/trading/bars${q({ symbols: symbols.join(','), timeframe, ...opts })}`, signal),
  catalog: (opts: { asset_class?: string; exchange?: string; q?: string; cursor?: string; limit?: number; account?: string } = {}, signal?: AbortSignal) =>
    apiGet<CatalogEnvelope>(`/trading/catalog${q(opts)}`, signal),
  movers: (category: MoverCategory, opts: { limit?: number; account?: string } = {}, signal?: AbortSignal) =>
    apiGet<MoversEnvelope>(`/trading/movers${q({ category, ...opts })}`, signal),
  scanner: (opts: { limit?: number; account?: string } = {}, signal?: AbortSignal) =>
    apiGet<ScannerEnvelope>(`/trading/scanner${q(opts)}`, signal),
  activeUniverse: (account: string, signal?: AbortSignal) =>
    apiGet<ActiveUniverseEnvelope>(`/trading/universe/active${q({ account })}`, signal),
  screen: (filters: ScreenFilters, opts: { symbols?: string[]; sort?: string; descending?: boolean; cursor?: string; limit?: number; feed?: string; account?: string } = {}, signal?: AbortSignal) => {
    const { symbols, ...rest } = opts
    const params: Record<string, string | number | boolean | null | undefined> = { ...rest }
    if (symbols?.length) params.symbols = symbols.join(',')
    for (const [k, v] of Object.entries(filters)) if (v !== null && v !== undefined) params[k] = v as never
    return apiGet<ScreenEnvelope>(`/trading/screen${q(params)}`, signal)
  },
  assetSearch: (query: string, signal?: AbortSignal) =>
    apiGet<Envelope<Record<string, unknown>[]>>(`/trading/assets/search${q({ q: query })}`, signal),
}

export const universeApi = {
  list: (signal?: AbortSignal) => apiGet<UniverseListResponse>('/universes', signal),
  get: (id: string, signal?: AbortSignal) => apiGet<UniverseDetail>(`/universes/${id}`, signal),
  create: (req: UniverseCreateRequest) => apiSend<UniverseDetail>('/universes', 'POST', req),
  patch: (id: string, req: UniversePatchRequest) => apiSend<UniverseSummary>(`/universes/${id}`, 'PATCH', req),
  remove: (id: string) => apiSend<void>(`/universes/${id}`, 'DELETE'),
  saveSnapshot: (id: string, req: SnapshotCreateRequest) =>
    apiSend<UniverseSnapshot>(`/universes/${id}/snapshots`, 'POST', req),
  getSnapshot: (id: string, version: number, signal?: AbortSignal) =>
    apiGet<UniverseSnapshot>(`/universes/${id}/snapshots/${version}`, signal),
  duplicate: (id: string, req: DuplicateRequest = {}) =>
    apiSend<UniverseDetail>(`/universes/${id}/duplicate`, 'POST', req),
  handoff: (id: string, version?: number, signal?: AbortSignal) =>
    apiGet<UniverseHandoffV1>(`/universes/${id}/handoff${version != null ? `?version=${version}` : ''}`, signal),
}
