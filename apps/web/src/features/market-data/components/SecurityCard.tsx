/**
 * A single security chart card (directive §2/§4). Shows ticker, name, latest price, $/% change,
 * an interactive mini chart, volume, market-session + freshness, a selection checkbox, and a
 * provenance badge. Clicking the card (or the checkbox) toggles the symbol in the draft
 * universe; the expand control opens the full chart and NEVER toggles membership.
 *
 * Live price comes from the shared snapshot bus; static props are the screen/discovery row's
 * last-known values (fallback). Nothing is fabricated — missing values render an em dash.
 */
import { memo, useCallback } from 'react'
import { AreaMiniChart, CandleChart } from './charts'
import { ProvenanceBadge } from './ProvenanceBadge'
import { useSnapshot } from '../api/snapshotBus'
import { draftKey, useUniverseDraft } from '../store/universeDraft'
import { DEFAULT_CHART_THEME } from './charts'
import { fmtPct, fmtUsd, signClass, signLabel } from '../../trading/format'
import type { AssetClass, Bar, ChartType, DiscoverySource, Feed, Latency } from '../api/types'
import { Maximize2 } from 'lucide-react'

export interface SecurityCardProps {
  symbol: string
  name?: string | null
  assetClass: AssetClass
  price?: number | null
  changePct?: number | null
  volume?: number | null
  tradable?: boolean
  fractionable?: boolean | null
  feed?: Feed | null
  latency?: Latency | null
  discoverySource?: DiscoverySource | null
  bars?: Bar[] | null
  barsLoading?: boolean
  chartType: ChartType
  sessionOpen?: boolean | null
  onExpand: (symbol: string) => void
}

function fmtCompact(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '—'
  const abs = Math.abs(v)
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return `${v}`
}

function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden fill="none">
      <path d="M2.5 6.2 L5 8.5 L9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const SecurityCard = memo(function SecurityCard(props: SecurityCardProps) {
  const {
    symbol, name, assetClass, price, changePct, volume, tradable = true,
    feed, latency, discoverySource, bars, barsLoading, chartType, sessionOpen, onExpand,
  } = props

  // Live price overlay (shared bus); fall back to the row's static values.
  const { snapshot, state } = useSnapshot(symbol)
  const livePrice = snapshot?.price ?? price ?? null
  const liveChangePct = snapshot?.change_pct ?? changePct ?? null
  const liveVolume = snapshot?.volume ?? volume ?? null
  const stale = snapshot?.stale || state === 'stale' || state === 'unavailable'

  const selected = useUniverseDraft((s) => draftKey({ symbol, asset_class: assetClass }) in s.symbols)
  const toggle = useUniverseDraft((s) => s.toggle)

  const onToggle = useCallback(() => {
    toggle({ symbol, asset_class: assetClass, canonical_id: null })
  }, [toggle, symbol, assetClass])

  const changeColor = signClass(liveChangePct)
  const chartColor = changeColor === 'neg' ? DEFAULT_CHART_THEME.negative
    : changeColor === 'pos' ? DEFAULT_CHART_THEME.positive : DEFAULT_CHART_THEME.accent

  return (
    <article
      className={`md-card${selected ? ' md-card--selected' : ''}${stale ? ' md-card--stale' : ''}`}
      onClick={onToggle}
      data-symbol={symbol}
      aria-label={`${symbol} card`}
    >
      <div className="md-card__head">
        <div className="md-card__id">
          <div className="md-card__ticker">
            {symbol}
            {!tradable && <span className="md-prov md-prov--iex" style={{ marginLeft: 6 }} title="Not tradable">NT</span>}
          </div>
          {name && <div className="md-card__name" title={name}>{name}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            className="md-prov"
            title={sessionOpen == null ? 'Session unknown' : sessionOpen ? 'Market open' : 'Market closed'}
            style={{ border: 'none', padding: 0 }}
          >
            <span className="cengine-dot" style={{ background: sessionOpen ? 'var(--positive)' : 'var(--text-muted)' }} aria-hidden />
          </span>
          <button
            type="button"
            className={`md-check${selected ? ' md-check--on' : ''}`}
            aria-pressed={selected}
            aria-label={selected ? `Remove ${symbol} from universe` : `Add ${symbol} to universe`}
            onClick={(e) => { e.stopPropagation(); onToggle() }}
          >
            {selected && <CheckGlyph />}
          </button>
        </div>
      </div>

      <div className="md-card__price-row">
        <span className="md-card__price">{fmtUsd(livePrice)}</span>
        <span className={`md-card__chg ${changeColor}`} aria-label={signLabel(liveChangePct)}>{fmtPct(liveChangePct)}</span>
      </div>

      <div className="md-chart">
        {barsLoading ? (
          <div className="md-skel" style={{ height: '100%' }} aria-hidden />
        ) : bars && bars.length > 0 ? (
          chartType === 'candlestick'
            ? <CandleChart bars={bars} height={58} autoFit />
            : <AreaMiniChart bars={bars} color={chartColor} height={58} />
        ) : (
          <div className="md-chart md-chart--empty">No chart data</div>
        )}
      </div>

      <div className="md-card__foot">
        <span className="md-vol" title="Trading volume">Vol {fmtCompact(liveVolume)}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ProvenanceBadge feed={feed} latency={latency} source={discoverySource} />
          <button
            type="button"
            className="md-x"
            aria-label={`Expand ${symbol} chart`}
            onClick={(e) => { e.stopPropagation(); onExpand(symbol) }}
          >
            <Maximize2 size={14} />
          </button>
        </div>
      </div>
    </article>
  )
})
