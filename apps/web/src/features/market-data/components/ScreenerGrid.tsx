/**
 * The screening card grid (M7.5, directive §5D / §9 performance governance).
 *
 * Renders ONLY the current server page's rows as `SecurityCard`s and governs chart resources:
 *   - Lazy chart init: a single `IntersectionObserver` tracks which cards are actually in (or
 *     near) the viewport. A chart canvas is instantiated ONLY for visible cards — offscreen
 *     cards render a skeleton and never mount a `lightweight-charts` instance. This bounds the
 *     number of live chart instances regardless of how large a page is.
 *   - Viewport-aware fetch: the set of visible symbols is reported up via `onVisibleChange` so
 *     the page batches ONE bars request for exactly the symbols on screen.
 *   - Sort control drives SERVER-side sort (the page re-queries); the grid never sorts locally.
 *   - Honest loading / empty / error states; never fabricates a row.
 *
 * When `IntersectionObserver` is unavailable (e.g. a non-mocked jsdom unit test) the grid
 * degrades to treating every card as visible so nothing silently disappears.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { SecurityCard } from './SecurityCard'
import type { AssetClass, Bar, ChartType, DiscoverySource, Feed, Latency } from '../api/types'

/** The display-normalized shape the page maps every data source into. */
export interface GridItem {
  symbol: string
  name?: string | null
  assetClass: AssetClass
  price?: number | null
  changePct?: number | null
  volume?: number | null
  tradable?: boolean
  fractionable?: boolean | null
}

export interface SortOption { value: string; label: string }

export interface ScreenerGridProps {
  items: GridItem[]
  chartType: ChartType
  /** symbol → genuine bars for the active timeframe (page-provided; visible symbols only). */
  barsBySymbol: Record<string, Bar[] | undefined>
  /** a bars batch is in flight for the current timeframe. */
  barsLoading: boolean
  sessionOpen: boolean | null
  /** envelope provenance for the whole page/category — passed straight through, never relabeled. */
  feed?: Feed | null
  latency?: Latency | null
  discoverySource?: DiscoverySource | null
  onExpand: (symbol: string) => void
  /** report the symbols currently in view so the page can batch-fetch their bars. */
  onVisibleChange?: (symbols: string[]) => void
  // sort (server-side)
  sort?: string
  descending?: boolean
  sortOptions?: SortOption[]
  onSortChange?: (sort: string, descending: boolean) => void
  // whole-grid async states
  loading?: boolean
  error?: string | null
  emptyMessage?: string
  // "load more" (server cursor pagination)
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
}

const OBSERVER_MARGIN = '240px' // warm cards slightly before they enter the viewport

export function ScreenerGrid(props: ScreenerGridProps) {
  const {
    items, chartType, barsBySymbol, barsLoading, sessionOpen,
    feed, latency, discoverySource, onExpand, onVisibleChange,
    sort, descending = true, sortOptions, onSortChange,
    loading = false, error = null, emptyMessage = 'No securities match.',
    hasMore = false, loadingMore = false, onLoadMore,
  } = props

  const hasObserver = typeof IntersectionObserver !== 'undefined'
  const [visible, setVisible] = useState<Set<string>>(new Set())
  const observerRef = useRef<IntersectionObserver | null>(null)
  const nodeToSymbol = useRef<Map<Element, string>>(new Map())
  const elBySymbol = useRef<Map<string, Element>>(new Map())

  // Create ONE observer for the grid's lifetime; intersecting cards become "live" (chart-eligible).
  useEffect(() => {
    if (!hasObserver) return
    const obs = new IntersectionObserver(
      (entries) => {
        let changed = false
        setVisible((prev) => {
          const next = new Set(prev)
          for (const e of entries) {
            const sym = nodeToSymbol.current.get(e.target)
            if (!sym) continue
            if (e.isIntersecting && !next.has(sym)) { next.add(sym); changed = true }
          }
          return changed ? next : prev
        })
      },
      { root: null, rootMargin: OBSERVER_MARGIN, threshold: 0 },
    )
    observerRef.current = obs
    // observe any already-registered elements (e.g. after a remount)
    for (const el of elBySymbol.current.values()) obs.observe(el)
    return () => { obs.disconnect(); observerRef.current = null }
  }, [hasObserver])

  // Per-card ref callback: register element ↔ symbol and (un)observe it.
  const cardRef = useCallback((symbol: string) => (el: HTMLDivElement | null) => {
    const prev = elBySymbol.current.get(symbol)
    if (prev && prev !== el) {
      observerRef.current?.unobserve(prev)
      nodeToSymbol.current.delete(prev)
      elBySymbol.current.delete(symbol)
    }
    if (el) {
      elBySymbol.current.set(symbol, el)
      nodeToSymbol.current.set(el, symbol)
      observerRef.current?.observe(el)
    }
  }, [])

  // A card is chart-eligible when visible — or always, if there is no observer to tell us.
  const isLive = useCallback((symbol: string) => !hasObserver || visible.has(symbol), [hasObserver, visible])

  // Report visible symbols (that are still part of the current page) upward for batched bars.
  const itemKey = useMemo(() => items.map((i) => i.symbol).join(','), [items])
  const visibleKey = useMemo(() => {
    const present = new Set(items.map((i) => i.symbol))
    return items.filter((i) => isLive(i.symbol) && present.has(i.symbol)).map((i) => i.symbol).join(',')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, visible, hasObserver])
  const onVisibleRef = useRef(onVisibleChange)
  onVisibleRef.current = onVisibleChange
  useEffect(() => {
    onVisibleRef.current?.(visibleKey === '' ? [] : visibleKey.split(','))
  }, [visibleKey, itemKey])

  if (error) {
    return <div className="md-chart--empty" role="alert" style={{ padding: 32, height: 'auto' }}>{error}</div>
  }

  if (loading && items.length === 0) {
    return (
      <div className="md-grid" aria-busy="true" aria-label="Loading securities">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="md-card">
            <div className="md-skel" style={{ height: 16, width: '55%' }} />
            <div className="md-skel" style={{ height: 22, width: '40%' }} />
            <div className="md-skel" style={{ height: 'var(--md-chart-h)' }} />
          </div>
        ))}
      </div>
    )
  }

  if (items.length === 0) {
    return <div className="md-chart--empty" style={{ padding: 32, height: 'auto' }}>{emptyMessage}</div>
  }

  return (
    <div>
      {sortOptions && sortOptions.length > 0 && onSortChange && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 'var(--sp-md)', justifyContent: 'flex-end' }}>
          <label className="md-count" htmlFor="md-sort">Sort</label>
          <select
            id="md-sort"
            className="cengine-select"
            style={{ width: 'auto' }}
            value={sort ?? ''}
            onChange={(e) => onSortChange(e.target.value, descending)}
            aria-label="Sort by"
          >
            {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <button
            type="button"
            className="cengine-btn"
            onClick={() => onSortChange(sort ?? sortOptions[0].value, !descending)}
            aria-label={descending ? 'Sort descending (click for ascending)' : 'Sort ascending (click for descending)'}
            aria-pressed={descending}
          >
            {descending ? <ArrowDown size={13} /> : <ArrowUp size={13} />}
          </button>
        </div>
      )}

      <div className="md-grid">
        {items.map((it) => {
          const live = isLive(it.symbol)
          return (
            <div key={`${it.assetClass}:${it.symbol}`} ref={cardRef(it.symbol)}>
              <SecurityCard
                symbol={it.symbol}
                name={it.name}
                assetClass={it.assetClass}
                price={it.price}
                changePct={it.changePct}
                volume={it.volume}
                tradable={it.tradable}
                fractionable={it.fractionable}
                feed={feed}
                latency={latency}
                discoverySource={discoverySource}
                // Offscreen cards get no bars and a skeleton — they never instantiate a canvas.
                bars={live ? (barsBySymbol[it.symbol] ?? null) : null}
                barsLoading={live ? barsLoading : true}
                chartType={chartType}
                sessionOpen={sessionOpen}
                onExpand={onExpand}
              />
            </div>
          )
        })}
      </div>

      {hasMore && onLoadMore && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--sp-lg)' }}>
          <button type="button" className="cengine-btn" onClick={onLoadMore} disabled={loadingMore} aria-label="Load more results">
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  )
}
