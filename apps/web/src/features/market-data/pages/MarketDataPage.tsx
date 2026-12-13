/**
 * Market Data Screening Engine — the headline page (M7.5, directive §5D / §9).
 *
 * Wires the committed foundation into a working screener:
 *   - ONE batched snapshot poll for every visible card + the universe panel (SnapshotBusProvider).
 *   - A toolbar: global timeframe (1D..1Y), area/candle toggle, catalog search, result count.
 *   - Discovery tabs → honest data sources (catalog / movers / scanner / screen / draft).
 *   - Collapsible screening-filter drawer (fundamentals explicitly unavailable).
 *   - A performance-governed card grid with lazy, viewport-bounded chart instances.
 *   - Server-side pagination (envelope `next_cursor`), 300 ms debounced search, server-side sort.
 *   - The collapsible Trading Universe panel + the expanded-chart modal.
 *
 * Non-negotiables honored: nothing fabricates rows / prices / metrics; provenance from each
 * Envelope is passed straight to the cards and never relabeled; selecting or screening NEVER
 * places an order or mutates a live/active universe (selection lives in the draft store and
 * survives every category / timeframe / search / sort / page change).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { marketDataApi } from '../api/client'
import { SnapshotBusProvider } from '../api/snapshotBus'
import { useDebouncedValue, usePolling } from '../api/hooks'
import { useUniverseDraft } from '../store/universeDraft'
import { useTradingUi } from '../../trading/store'
import { DataStateBadge } from '../../trading/components/ui'
import { DiscoveryTabs } from '../components/DiscoveryTabs'
import { SearchBar } from '../components/SearchBar'
import { ScreenerFilters } from '../components/ScreenerFilters'
import { ScreenerGrid, type GridItem, type SortOption } from '../components/ScreenerGrid'
import { TradingUniversePanel } from '../components/TradingUniversePanel'
import { ExpandedChartModal } from '../components/ExpandedChartModal'
import { PanelRight, PanelRightClose } from 'lucide-react'
import type {
  AssetClass, Bar, ChartType, DiscoveryCategory, DiscoverySource,
  Feed, Latency, ScreenFilters, Timeframe,
} from '../api/types'
import { TIMEFRAMES } from '../api/types'
import type { DataState } from '../../trading/api/types'
import '../market-data.css'

const PAGE_SIZE = 48
const BARS_CHUNK = 50
const DEFAULT_ACCOUNT = 'account01'
const DEFAULT_FEED: Feed = 'iex'

type QueryMode = 'catalog' | 'movers' | 'scanner' | 'screen' | 'selected'

interface QueryResult {
  rows: GridItem[]
  nextCursor: string | null
  state: DataState
  detail: string | null
  feed: Feed | null
  latency: Latency | null
  source: DiscoverySource | null
  notes: string[]
}

const EMPTY_RESULT: QueryResult = {
  rows: [], nextCursor: null, state: 'unavailable', detail: null,
  feed: null, latency: null, source: null, notes: [],
}

const SCREEN_SORTS: SortOption[] = [
  { value: 'change_pct', label: '% change' },
  { value: 'price', label: 'Price' },
  { value: 'volume', label: 'Volume' },
  { value: 'relative_volume', label: 'Rel. volume' },
  { value: 'hist_volatility', label: 'Hist. volatility' },
  { value: 'rsi_14', label: 'RSI (14)' },
  { value: 'symbol', label: 'Symbol' },
]

// ── honest helpers (no fabrication; just shape-mapping genuine payloads) ──
function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n))
  return out
}

/** Any metric filter active → route through the computed-metrics /screen endpoint. */
function hasMetricFilter(f: ScreenFilters): boolean {
  const keys: (keyof ScreenFilters)[] = [
    'price_min', 'price_max', 'change_pct_min', 'change_pct_max', 'volume_min',
    'relative_volume_min', 'hist_volatility_min', 'hist_volatility_max',
    'rsi_min', 'rsi_max', 'ma_relationship',
  ]
  return keys.some((k) => f[k] != null && f[k] !== '')
}

function countActiveFilters(f: ScreenFilters): number {
  return Object.values(f).filter((v) => v != null && v !== '').length
}

function modeFor(category: DiscoveryCategory, metricActive: boolean): QueryMode {
  if (category === 'selected') return 'selected'
  if (metricActive) return 'screen'
  if (category === 'gainers' || category === 'losers' || category === 'most_active') return 'movers'
  if (category === 'trending') return 'scanner'
  if (category === 'high_volatility') return 'screen'
  return 'catalog'
}

/** classification tag a catalog sub-category filters on (client-side over genuine CatalogItems). */
function classificationFor(category: DiscoveryCategory): string | null {
  switch (category) {
    case 'stocks': return 'stock'
    case 'etfs': return 'etf'
    case 'leveraged_etfs': return 'leveraged'
    case 'inverse_etfs': return 'inverse'
    default: return null
  }
}

function assetClassForCatalog(category: DiscoveryCategory): AssetClass | undefined {
  if (category === 'crypto') return 'crypto'
  if (category === 'stocks' || category === 'etfs' || category === 'leveraged_etfs' || category === 'inverse_etfs') {
    return 'us_equity'
  }
  return undefined
}

interface QueryParams {
  category: DiscoveryCategory
  search: string
  filters: ScreenFilters
  sort: string
  descending: boolean
  account: string
  feed: Feed
}

function matchesSearch(row: GridItem, search: string): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return row.symbol.toLowerCase().includes(q) || (row.name ?? '').toLowerCase().includes(q)
}

/** Fetch exactly one server page for the active query. Pure: returns normalized rows + provenance. */
async function fetchPageFor(p: QueryParams, cursor: string | undefined, signal: AbortSignal): Promise<QueryResult> {
  const mode = modeFor(p.category, hasMetricFilter(p.filters))

  if (mode === 'movers' && (p.category === 'gainers' || p.category === 'losers' || p.category === 'most_active')) {
    const env = await marketDataApi.movers(p.category, { limit: PAGE_SIZE, account: p.account }, signal)
    const items = (env.data?.items ?? []).map<GridItem>((m) => ({
      symbol: m.symbol, name: m.name, assetClass: 'us_equity',
      price: m.price, changePct: m.change_pct, volume: m.volume,
    }))
    return {
      rows: items.filter((r) => matchesSearch(r, p.search)),
      nextCursor: null, state: env.state, detail: env.detail,
      feed: env.feed ?? null, latency: env.latency ?? null,
      source: env.discovery_source ?? null, notes: env.notes ?? [],
    }
  }

  if (mode === 'scanner') {
    const env = await marketDataApi.scanner({ limit: PAGE_SIZE, account: p.account }, signal)
    const items = (env.data?.items ?? []).map<GridItem>((s) => ({
      symbol: s.symbol, assetClass: 'us_equity',
    }))
    return {
      rows: items.filter((r) => matchesSearch(r, p.search)),
      nextCursor: null, state: env.state, detail: env.detail,
      feed: env.feed ?? null, latency: env.latency ?? null,
      source: env.discovery_source ?? 'cengine_scanner', notes: env.notes ?? [],
    }
  }

  if (mode === 'screen') {
    const sort = p.sort || (p.category === 'high_volatility' ? 'hist_volatility' : undefined)
    const env = await marketDataApi.screen(
      p.filters,
      { sort, descending: p.descending, cursor, limit: PAGE_SIZE, feed: p.feed, account: p.account },
      signal,
    )
    const items = (env.data?.items ?? []).map<GridItem>((r) => ({
      symbol: r.symbol, name: r.name, assetClass: r.asset_class,
      price: r.price, changePct: r.change_pct, volume: r.volume,
      tradable: r.tradable, fractionable: r.fractionable,
    }))
    return {
      rows: items.filter((r) => matchesSearch(r, p.search)),
      nextCursor: env.data?.next_cursor ?? null, state: env.state, detail: env.detail,
      feed: env.feed ?? null, latency: env.latency ?? null,
      source: env.discovery_source ?? null, notes: env.notes ?? [],
    }
  }

  // catalog: all / stocks / etfs / leveraged_etfs / inverse_etfs / crypto
  const env = await marketDataApi.catalog(
    {
      asset_class: assetClassForCatalog(p.category),
      exchange: p.filters.exchange ?? undefined,
      q: p.search || undefined,
      cursor,
      limit: PAGE_SIZE,
      account: p.account,
    },
    signal,
  )
  const tag = classificationFor(p.category)
  const items = (env.data?.items ?? [])
    .filter((c) => (tag ? c.classification?.includes(tag) : true))
    .map<GridItem>((c) => ({
      symbol: c.symbol, name: c.name, assetClass: c.asset_class,
      tradable: c.tradable, fractionable: c.fractionable,
    }))
  return {
    rows: items,
    nextCursor: env.data?.next_cursor ?? null, state: env.state, detail: env.detail,
    feed: env.feed ?? null, latency: env.latency ?? null,
    source: env.discovery_source ?? null, notes: env.notes ?? [],
  }
}

function Screener() {
  const accountRaw = useTradingUi((s) => s.account)
  const account = accountRaw || DEFAULT_ACCOUNT
  const feed = DEFAULT_FEED

  // ── toolbar state ──
  const [timeframe, setTimeframe] = useState<Timeframe>('1D')
  const [chartType, setChartType] = useState<ChartType>('area')
  const [category, setCategory] = useState<DiscoveryCategory>('all')
  const [searchRaw, setSearchRaw] = useState('')
  const search = useDebouncedValue(searchRaw, 300)
  const [filters, setFilters] = useState<ScreenFilters>({})
  const [sort, setSort] = useState('')
  const [descending, setDescending] = useState(true)
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)

  const metricActive = useMemo(() => hasMetricFilter(filters), [filters])
  const mode = modeFor(category, metricActive)
  const filtersKey = useMemo(() => JSON.stringify(filters), [filters])

  // ── draft (selection) — reactive so the "Selected" tab + count stay live ──
  const draftSymbols = useUniverseDraft((s) => s.symbols)
  const selectedCount = Object.keys(draftSymbols).length
  const selectedRows = useMemo<GridItem[]>(
    () => Object.values(draftSymbols).map((s) => ({ symbol: s.symbol, assetClass: s.asset_class })),
    [draftSymbols],
  )

  // ── query result (server pages, accumulated) ──
  const [result, setResult] = useState<QueryResult>(EMPTY_RESULT)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reqGen = useRef(0)

  const params: QueryParams = useMemo(
    () => ({ category, search, filters, sort, descending, account, feed }),
    [category, search, filters, sort, descending, account, feed],
  )
  const paramsRef = useRef(params)
  paramsRef.current = params

  // Page-1 fetch whenever the query identity changes (resets accumulation + pagination).
  useEffect(() => {
    if (category === 'selected') { setResult(EMPTY_RESULT); setLoading(false); setError(null); return }
    const gen = ++reqGen.current
    const ctrl = new AbortController()
    setLoading(true); setError(null)
    fetchPageFor(paramsRef.current, undefined, ctrl.signal)
      .then((r) => { if (gen === reqGen.current) { setResult(r); setLoading(false) } })
      .catch((e: unknown) => {
        if ((e as Error)?.name === 'AbortError' || gen !== reqGen.current) return
        setResult(EMPTY_RESULT); setError((e as Error)?.message ?? 'Failed to load securities.'); setLoading(false)
      })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, search, filtersKey, sort, descending, account])

  const onLoadMore = useCallback(() => {
    const cursor = result.nextCursor
    if (!cursor) return
    const gen = reqGen.current
    const ctrl = new AbortController()
    setLoadingMore(true)
    fetchPageFor(paramsRef.current, cursor, ctrl.signal)
      .then((r) => {
        if (gen !== reqGen.current) return
        setResult((prev) => ({ ...r, rows: [...prev.rows, ...r.rows] }))
        setLoadingMore(false)
      })
      .catch((e: unknown) => {
        if ((e as Error)?.name === 'AbortError' || gen !== reqGen.current) return
        setLoadingMore(false)
      })
  }, [result.nextCursor])

  const displayRows = category === 'selected'
    ? selectedRows.filter((r) => matchesSearch(r, search))
    : result.rows

  // ── bars: ONE batched fetch for the symbols currently on screen; refetch on timeframe change ──
  const [visibleSymbols, setVisibleSymbols] = useState<string[]>([])
  const [barsBySymbol, setBarsBySymbol] = useState<Record<string, Bar[]>>({})
  const [barsLoading, setBarsLoading] = useState(false)
  const barsRef = useRef<Record<string, Bar[]>>({})

  // Drop cached bars whenever the resolution/account/category changes (never show stale candles).
  useEffect(() => { barsRef.current = {}; setBarsBySymbol({}) }, [timeframe, account, category])

  const onVisibleChange = useCallback((symbols: string[]) => {
    setVisibleSymbols((prev) => (prev.join(',') === symbols.join(',') ? prev : symbols))
  }, [])

  const visKey = visibleSymbols.join(',')
  useEffect(() => {
    const want = visibleSymbols.filter((s) => !(s in barsRef.current))
    if (want.length === 0) return
    const ctrl = new AbortController()
    setBarsLoading(true)
    Promise.all(chunk(want, BARS_CHUNK).map((c) => marketDataApi.bars(c, timeframe, { account, feed }, ctrl.signal)))
      .then((envs) => {
        if (ctrl.signal.aborted) return
        const merged = { ...barsRef.current }
        for (const env of envs) {
          for (const [sym, sb] of Object.entries(env.data ?? {})) merged[sym] = sb.bars ?? []
        }
        barsRef.current = merged
        setBarsBySymbol(merged)
      })
      .catch(() => { /* keep last-good bars; cards degrade to skeleton / "No chart data" honestly */ })
      .finally(() => { if (!ctrl.signal.aborted) setBarsLoading(false) })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visKey, timeframe, account, category])

  // ── market clock → session indicator (poll 60 s) ──
  const clock = usePolling((s) => marketDataApi.clock(account, s), [account], 60000)
  const sessionOpen = clock.data?.data?.is_open ?? null

  // ── expanded modal lookup ──
  const expandedAsset: AssetClass = useMemo(() => {
    if (!expanded) return 'us_equity'
    return displayRows.find((r) => r.symbol === expanded)?.assetClass ?? 'us_equity'
  }, [expanded, displayRows])

  const effectiveSort = sort || (category === 'high_volatility' ? 'hist_volatility' : SCREEN_SORTS[0].value)
  const sortOptions = mode === 'screen' ? SCREEN_SORTS : undefined

  const queryState: DataState = category === 'selected' ? 'ok' : (error ? 'unavailable' : result.state)

  return (
    <div className="cengine" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-lg)' }}>
      {/* ── toolbar ── */}
      <div className="md-toolbar">
        <div className="cengine-seg" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((tf) => (
            <button key={tf} type="button" aria-pressed={timeframe === tf} onClick={() => setTimeframe(tf)}>{tf}</button>
          ))}
        </div>
        <div className="cengine-seg" role="group" aria-label="Chart type">
          <button type="button" aria-pressed={chartType === 'area'} onClick={() => setChartType('area')}>Area</button>
          <button type="button" aria-pressed={chartType === 'candlestick'} onClick={() => setChartType('candlestick')}>Candles</button>
        </div>
        <SearchBar value={searchRaw} onChange={setSearchRaw} />
        <span className="md-count" aria-live="polite">
          {displayRows.length} result{displayRows.length === 1 ? '' : 's'}{result.nextCursor ? '+' : ''}
        </span>
        <DataStateBadge state={queryState} detail={result.detail} />
        <button
          type="button"
          className="cengine-btn"
          onClick={() => setRailCollapsed((v) => !v)}
          aria-label={railCollapsed ? 'Show trading universe panel' : 'Hide trading universe panel'}
          aria-pressed={!railCollapsed}
        >
          {railCollapsed ? <PanelRight size={14} /> : <PanelRightClose size={14} />}
        </button>
      </div>

      <DiscoveryTabs value={category} onChange={setCategory} selectedCount={selectedCount} />

      {result.notes.length > 0 && category !== 'selected' && (
        <div className="md-filter-unavail" role="note">{result.notes.join(' · ')}</div>
      )}

      <ScreenerFilters value={filters} onChange={setFilters} activeCount={countActiveFilters(filters)} />

      {/* ── layout: screener + collapsible universe rail ── */}
      <div className={`md-layout${railCollapsed ? ' md-layout--collapsed' : ''}`}>
        <section aria-label="Screening results">
          <ScreenerGrid
            items={displayRows}
            chartType={chartType}
            barsBySymbol={barsBySymbol}
            barsLoading={barsLoading}
            sessionOpen={sessionOpen}
            feed={category === 'selected' ? feed : result.feed}
            latency={category === 'selected' ? null : result.latency}
            discoverySource={category === 'selected' ? 'user_selected' : result.source}
            onExpand={setExpanded}
            onVisibleChange={onVisibleChange}
            sort={effectiveSort}
            descending={descending}
            sortOptions={sortOptions}
            onSortChange={(s, d) => { setSort(s); setDescending(d) }}
            loading={loading}
            error={error}
            emptyMessage={category === 'selected' ? 'No symbols selected — pick securities from the grid.' : 'No securities match.'}
            hasMore={!!result.nextCursor}
            loadingMore={loadingMore}
            onLoadMore={onLoadMore}
          />
        </section>

        <TradingUniversePanel collapsed={railCollapsed} onToggleCollapse={() => setRailCollapsed((v) => !v)} />
      </div>

      {expanded && (
        <ExpandedChartModal
          symbol={expanded}
          assetClass={expandedAsset}
          account={account}
          feed={feed}
          onClose={() => setExpanded(null)}
        />
      )}
    </div>
  )
}

export default function MarketDataPage() {
  const accountRaw = useTradingUi((s) => s.account)
  const account = accountRaw || DEFAULT_ACCOUNT
  // ONE shared, batched snapshot poll for every card + the universe panel (directive §7/§9).
  return (
    <SnapshotBusProvider account={account} feed={DEFAULT_FEED} intervalMs={5000}>
      <Screener />
    </SnapshotBusProvider>
  )
}
