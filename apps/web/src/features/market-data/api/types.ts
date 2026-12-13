// M7 Market-Data + Universe contracts — TS mirror of the opsgateway pydantic models
// (opsgateway/models.py) and the GLACIAL backend contracts (glacial_api/contracts/*).
// The shared Envelope + provenance enums live in features/trading/api/types.ts (one source).

import type { DiscoverySource, Envelope, Feed, Latency } from '../../trading/api/types'

export type { DiscoverySource, Envelope, Feed, Latency }

// ── discovery + screening UI vocab ──
export type Timeframe = '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y'
export const TIMEFRAMES: Timeframe[] = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y']

export type ChartType = 'area' | 'candlestick'

export type DiscoveryCategory =
  | 'all'
  | 'gainers'
  | 'losers'
  | 'most_active'
  | 'trending'       // by relative volume
  | 'high_volatility'
  | 'stocks'
  | 'etfs'
  | 'leveraged_etfs'
  | 'inverse_etfs'
  | 'crypto'
  | 'selected'

export type MoverCategory = 'gainers' | 'losers' | 'most_active'
export type AssetClass = 'us_equity' | 'crypto'

// ── market-data payloads (carried inside Envelope.data) ──
export interface ClockData {
  is_open: boolean
  session: 'pre' | 'regular' | 'post' | 'closed'
  timestamp: string | null
  next_open: string | null
  next_close: string | null
}

export interface Snapshot {
  symbol: string
  price: number | null
  prev_close: number | null
  change: number | null
  change_pct: number | null
  volume: number | null
  day_high: number | null
  day_low: number | null
  bid: number | null
  ask: number | null
  latest_trade_ts: string | null
  feed: Feed | null
  stale: boolean
}
export type SnapshotMap = Record<string, Snapshot>

export interface Bar { t: string; o: number; h: number; l: number; c: number; v: number }
export interface SymbolBars {
  symbol: string
  timeframe: Timeframe
  resolution: string
  adjusted: boolean
  feed: Feed | null
  bars: Bar[]
}
export type BarsMap = Record<string, SymbolBars>

export interface CatalogItem {
  symbol: string
  name: string | null
  exchange: string | null
  asset_class: AssetClass
  tradable: boolean
  fractionable: boolean | null
  classification: string[]  // e.g. ['etf','leveraged'] | ['stock'] | ['crypto']
}
export interface CatalogPage { items: CatalogItem[]; next_cursor: string | null }

export interface Mover {
  symbol: string
  name: string | null
  price: number | null
  change_pct: number | null
  volume: number | null
}
export interface MoversResponse { category: MoverCategory; items: Mover[] }

export interface ScannerItem { symbol: string; rank: number; score: number | null; relative_volume: number | null }
export interface ScannerResponse { items: ScannerItem[]; ranked_at: string | null }

export interface ActiveUniverse { symbols: string[] }

export type MetricAvailability = 'available' | 'unavailable'
export interface ScreenRow {
  symbol: string
  name: string | null
  asset_class: AssetClass
  price: number | null
  change_pct: number | null
  volume: number | null
  relative_volume: number | null
  hist_volatility: number | null
  rsi_14: number | null
  sma_20: number | null
  sma_50: number | null
  sma_200: number | null
  ma_state: string | null
  tradable: boolean
  fractionable: boolean | null
  availability: Record<string, MetricAvailability>
}
export interface ScreenResponse {
  items: ScreenRow[]
  next_cursor: string | null
  computed_windows: Record<string, unknown>
}

export interface ScreenFilters {
  price_min?: number | null
  price_max?: number | null
  change_pct_min?: number | null
  change_pct_max?: number | null
  volume_min?: number | null
  relative_volume_min?: number | null
  hist_volatility_min?: number | null
  hist_volatility_max?: number | null
  rsi_min?: number | null
  rsi_max?: number | null
  ma_relationship?: string | null
  asset_class?: AssetClass | null
  exchange?: string | null
  tradable?: boolean | null
  fractionable?: boolean | null
  classification?: string | null
}

// ── universes + immutable snapshots ──
export interface SymbolRef { symbol: string; asset_class: AssetClass; canonical_id: string | null }

export interface UniverseSummary {
  id: string
  tenant_id: string
  owner_id: string
  name: string
  description: string | null
  current_version: number
  schema_version: number
  symbol_count: number
  created_at: string | null
  updated_at: string | null
}

export interface UniverseSnapshot {
  id: string
  universe_id: string
  version: number
  schema_version: number
  tenant_id: string
  owner_id: string
  created_by: string
  created_at: string | null
  symbols: SymbolRef[]
  asset_class_distribution: Record<string, number>
  content_hash: string
}

export interface UniverseDetail extends UniverseSummary {
  latest_snapshot: UniverseSnapshot | null
}

export interface UniverseListResponse {
  items: UniverseSummary[]
  plan: string
  max_universes: number | null   // null = unlimited
  max_symbols_per_universe: number
}

export interface UniverseCreateRequest { name: string; description?: string | null; symbols: SymbolRef[] }
export interface UniversePatchRequest { name?: string; description?: string | null }
export interface SnapshotCreateRequest { symbols: SymbolRef[] }
export interface DuplicateRequest { name?: string }

// Immutable, versioned Strategy Lab handoff. Reserved slots are intentionally absent in M7.
export interface UniverseHandoffV1 {
  contract_version: '1'
  universe_id: string
  snapshot_version: number
  content_hash: string
  name: string
  symbols: SymbolRef[]
  asset_class_distribution: Record<string, number>
  snapshot_created_at: string | null
  tenant_id: string
  owner_id: string
  data_availability: Record<string, 'available' | 'unavailable' | 'delayed'>
}

// Convenience aliases for envelope-wrapped responses used by hooks.
export type ClockEnvelope = Envelope<ClockData>
export type SnapshotsEnvelope = Envelope<SnapshotMap>
export type BarsEnvelope = Envelope<BarsMap>
export type CatalogEnvelope = Envelope<CatalogPage>
export type MoversEnvelope = Envelope<MoversResponse>
export type ScannerEnvelope = Envelope<ScannerResponse>
export type ActiveUniverseEnvelope = Envelope<ActiveUniverse>
export type ScreenEnvelope = Envelope<ScreenResponse>
