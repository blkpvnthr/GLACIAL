/**
 * Expanded chart inspection modal (M7.7, directive §6). A focused, full-size view of ONE
 * security: candlestick / area toggle, a volume histogram, 1D..1Y timeframe controls that
 * refetch genuine bars, a crosshair OHLC readout, honest client-side indicators (SMA 20/50
 * overlays + an RSI 14 pane, all computed from the DISPLAYED bars — never a fabricated feed),
 * and an explicit add/remove-to-universe control.
 *
 * Honesty & isolation guarantees:
 *  - Bars come only from `marketDataApi.bars`; loading / empty / error states are explicit and
 *    NEVER filled with invented candles. Provenance (feed / latency) is shown from the envelope.
 *  - The ONLY universe mutation is the explicit add/remove button. Chart zoom, drag and
 *    crosshair movement change nothing in the draft store (directive §4) — the crosshair only
 *    updates a local readout.
 *  - Closing simply unmounts the modal; it touches no screening filter, scroll or selection
 *    (those live in the page / store, which this component never writes).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AreaSeries,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { AssetClass, Bar, BarsEnvelope, ChartType, Feed, Latency, Timeframe } from '../api/types'
import { TIMEFRAMES } from '../api/types'
import { marketDataApi } from '../api/client'
import { useUniverseDraft } from '../store/universeDraft'
import { ProvenanceBadge } from './ProvenanceBadge'
import {
  LwcChart,
  TradingViewAttribution,
  VolumeHistogram,
  mapAreaData,
  mapCandleData,
  isEmptyBars,
  readChartTheme,
} from './charts'
import { computeRSI, computeSMA, findBarAtTime, lastValue, type IndicatorPoint } from './indicators'
import { fmtNum, fmtUsd } from '../../trading/format'

export interface ExpandedChartModalProps {
  symbol: string
  assetClass?: AssetClass
  account?: string
  feed?: string
  onClose: () => void
}

interface IndicatorSpec {
  key: string
  kind: 'sma' | 'rsi'
  label: string
  color: string
  paneIndex: number
  data: IndicatorPoint[]
}

const PRICE_PANE = 0
const RSI_PANE = 1

export function ExpandedChartModal({
  symbol,
  assetClass = 'us_equity',
  account,
  feed,
  onClose,
}: ExpandedChartModalProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('1D')
  const [chartType, setChartType] = useState<ChartType>('candlestick')
  const [bars, setBars] = useState<Bar[]>([])
  const [envelope, setEnvelope] = useState<BarsEnvelope | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hoverTime, setHoverTime] = useState<UTCTimestamp | null>(null)

  // Indicator toggles — off by default so the view opens clean.
  const [showSma20, setShowSma20] = useState(false)
  const [showSma50, setShowSma50] = useState(false)
  const [showRsi, setShowRsi] = useState(false)

  // Universe membership (explicit user control only). Selector returns a boolean so the button
  // re-renders the instant membership flips; `toggle` is the sole mutation path.
  const inUniverse = useUniverseDraft((s) => s.has({ symbol, asset_class: assetClass }))
  const toggleUniverse = useUniverseDraft((s) => s.toggle)

  // ── fetch bars for the active timeframe (abortable; honest states) ──
  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    setHoverTime(null)
    marketDataApi
      .bars([symbol], timeframe, { account, feed }, ctrl.signal)
      .then((env) => {
        setEnvelope(env)
        setBars(env.data?.[symbol]?.bars ?? [])
      })
      .catch((err: unknown) => {
        if ((err as Error)?.name === 'AbortError') return
        setEnvelope(null)
        setBars([])
        setError((err as Error)?.message ?? 'Failed to load bars.')
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
    return () => ctrl.abort()
  }, [symbol, timeframe, account, feed])

  // ── indicator series computed from the displayed bars (honest, client-side) ──
  const theme = useMemo(() => readChartTheme(null), [])
  const sma20 = useMemo(() => (showSma20 ? computeSMA(bars, 20) : []), [showSma20, bars])
  const sma50 = useMemo(() => (showSma50 ? computeSMA(bars, 50) : []), [showSma50, bars])
  const rsi14 = useMemo(() => (showRsi ? computeRSI(bars, 14) : []), [showRsi, bars])

  const indicators = useMemo<IndicatorSpec[]>(() => {
    const specs: IndicatorSpec[] = []
    if (showSma20 && sma20.length) specs.push({ key: 'sma20', kind: 'sma', label: 'SMA 20', color: theme.accent, paneIndex: PRICE_PANE, data: sma20 })
    if (showSma50 && sma50.length) specs.push({ key: 'sma50', kind: 'sma', label: 'SMA 50', color: theme.negative, paneIndex: PRICE_PANE, data: sma50 })
    if (showRsi && rsi14.length) specs.push({ key: 'rsi14', kind: 'rsi', label: 'RSI 14', color: theme.text, paneIndex: RSI_PANE, data: rsi14 })
    return specs
  }, [showSma20, showSma50, showRsi, sma20, sma50, rsi14, theme])

  // ── OHLC readout: hovered bar, else the latest genuine bar ──
  const readoutBar = useMemo(
    () => findBarAtTime(bars, hoverTime) ?? (bars.length ? bars[bars.length - 1] : null),
    [bars, hoverTime],
  )

  const provFeed = (envelope?.feed ?? envelope?.data?.[symbol]?.feed ?? null) as Feed | null
  const provLatency = (envelope?.latency ?? null) as Latency | null

  // ── modal shell: focus trap + Esc + restore focus (stable; mounted once) ──
  const modalRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = (document.activeElement as HTMLElement | null) ?? null
    const node = modalRef.current
    const focusables = (): HTMLElement[] =>
      node
        ? Array.from(
            node.querySelectorAll<HTMLElement>(
              'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => !el.hasAttribute('disabled') && el.tabIndex !== -1)
        : []
    ;(focusables()[0] ?? node)?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab') {
        const f = focusables()
        if (f.length === 0) {
          e.preventDefault()
          return
        }
        const first = f[0]
        const last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [])

  const onBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose()
    },
    [onClose],
  )

  return (
    <div className="md-modal-backdrop" onClick={onBackdropClick} data-testid="md-modal-backdrop">
      <div
        className="md-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${symbol} expanded chart`}
        tabIndex={-1}
        ref={modalRef}
      >
        <div className="md-modal__head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-md)' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>{symbol}</h2>
            <ProvenanceBadge feed={provFeed} latency={provLatency} source={envelope?.discovery_source ?? null} />
          </div>
          <button type="button" className="md-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="md-modal__body">
          {/* Controls row: timeframe, chart type, indicators, universe */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-md)', alignItems: 'center' }}>
            <div className="cengine-seg" role="group" aria-label="Timeframe">
              {TIMEFRAMES.map((tf) => (
                <button key={tf} type="button" aria-pressed={timeframe === tf} onClick={() => setTimeframe(tf)}>
                  {tf}
                </button>
              ))}
            </div>

            <div className="cengine-seg" role="group" aria-label="Chart type">
              <button type="button" aria-pressed={chartType === 'candlestick'} onClick={() => setChartType('candlestick')}>
                Candles
              </button>
              <button type="button" aria-pressed={chartType === 'area'} onClick={() => setChartType('area')}>
                Area
              </button>
            </div>

            <div className="cengine-seg" role="group" aria-label="Indicators">
              <button type="button" aria-pressed={showSma20} onClick={() => setShowSma20((v) => !v)}>
                SMA 20
              </button>
              <button type="button" aria-pressed={showSma50} onClick={() => setShowSma50((v) => !v)}>
                SMA 50
              </button>
              <button type="button" aria-pressed={showRsi} onClick={() => setShowRsi((v) => !v)}>
                RSI 14
              </button>
            </div>

            <button
              type="button"
              className="cengine-btn"
              style={{ marginLeft: 'auto' }}
              aria-pressed={inUniverse}
              onClick={() => toggleUniverse({ symbol, asset_class: assetClass, canonical_id: null })}
            >
              {inUniverse ? '− Remove from universe' : '+ Add to universe'}
            </button>
          </div>

          {/* OHLC readout — hovered bar, else latest */}
          <OhlcReadout bar={readoutBar} hovered={hoverTime != null} indicators={indicators} />

          {/* Price chart (candles or area) + honest indicators */}
          {error ? (
            <div className="md-modal__chart" style={{ display: 'grid', placeItems: 'center', color: 'var(--negative)', fontSize: 13 }}>
              {error}
            </div>
          ) : loading ? (
            <div className="md-modal__chart" style={{ display: 'grid', placeItems: 'center', color: 'var(--text-muted)', fontSize: 13 }} aria-busy="true">
              Loading {symbol} bars…
            </div>
          ) : isEmptyBars(bars) ? (
            <div className="md-modal__chart" style={{ display: 'grid', placeItems: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
              No bars available for {symbol} ({timeframe}).
            </div>
          ) : (
            <>
              <PriceChart bars={bars} chartType={chartType} indicators={indicators} onCrosshair={setHoverTime} />
              <VolumeHistogram bars={bars} className="md-modal__vol" />
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--sp-md)', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Indicators computed from the displayed bars.
            </span>
            <TradingViewAttribution />
          </div>
        </div>
      </div>
    </div>
  )
}

// ── OHLC + indicator readout row ──
function OhlcReadout({
  bar,
  hovered,
  indicators,
}: {
  bar: Bar | null
  hovered: boolean
  indicators: IndicatorSpec[]
}) {
  return (
    <div className="md-modal__ohlc" data-testid="md-ohlc" aria-live="polite">
      <span style={{ color: 'var(--text-muted)' }}>{hovered ? 'Hover' : 'Latest'}</span>
      {bar ? (
        <>
          <span data-testid="ohlc-t">{new Date(bar.t).toLocaleString('en-US', { hour12: false })}</span>
          <span>O {fmtUsd(bar.o)}</span>
          <span>H {fmtUsd(bar.h)}</span>
          <span>L {fmtUsd(bar.l)}</span>
          <span>C {fmtUsd(bar.c)}</span>
          <span>V {fmtNum(bar.v, 0)}</span>
        </>
      ) : (
        <span>—</span>
      )}
      {indicators.map((ind) => {
        const v = lastValue(ind.data)
        if (v == null) return null
        return (
          <span key={ind.key} style={{ color: ind.color }}>
            {ind.label} {ind.kind === 'rsi' ? fmtNum(v, 1) : fmtUsd(v)}
          </span>
        )
      })}
    </div>
  )
}

// ── Price chart built on the shared LwcChart base so we own the chart handle for crosshair
//    subscription + indicator overlays. Switching series type remounts cleanly via `key`. ──
function PriceChart({
  bars,
  chartType,
  indicators,
  onCrosshair,
}: {
  bars: Bar[]
  chartType: ChartType
  indicators: IndicatorSpec[]
  onCrosshair: (time: UTCTimestamp | null) => void
}) {
  const chartRef = useRef<IChartApi | null>(null)
  const overlayRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map())
  const crosshairRef = useRef(onCrosshair)
  crosshairRef.current = onCrosshair
  const theme = useMemo(() => readChartTheme(null), [])

  const candleData = useMemo(() => mapCandleData(bars), [bars])
  const areaData = useMemo(() => mapAreaData(bars), [bars])

  const onReady = useCallback((chart: IChartApi) => {
    chartRef.current = chart
    overlayRef.current = new Map() // fresh chart (mount / remount) → no stale series handles
    chart.subscribeCrosshairMove((param: MouseEventParams) => {
      // Crosshair ONLY drives the local readout — never the universe draft (directive §4).
      crosshairRef.current((param.time as UTCTimestamp | undefined) ?? null)
    })
  }, [])

  // Reconcile indicator series against the live chart (add / update / remove). chartType is a
  // dep so overlays rebuild after a remount; bars/indicators flow in via the `indicators` data.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const map = overlayRef.current
    const wanted = new Set(indicators.map((i) => i.key))

    for (const [key, series] of map) {
      if (!wanted.has(key)) {
        chart.removeSeries(series)
        map.delete(key)
      }
    }
    for (const spec of indicators) {
      let series = map.get(spec.key)
      if (!series) {
        series = chart.addSeries(
          LineSeries,
          {
            color: spec.color,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
            ...(spec.kind === 'rsi' ? { priceScaleId: 'rsi' } : {}),
          },
          spec.paneIndex,
        ) as ISeriesApi<'Line'>
        map.set(spec.key, series)
        if (spec.paneIndex > PRICE_PANE) chart.panes?.()[spec.paneIndex]?.setHeight?.(110)
      }
      series.setData(spec.data)
    }
  }, [indicators, chartType])

  const common = {
    height: 360,
    autoFit: true,
    className: 'md-modal__chart',
    onReady,
  } as const

  return chartType === 'candlestick' ? (
    <LwcChart<'Candlestick'>
      key="candlestick"
      {...common}
      seriesType={CandlestickSeries}
      seriesOptions={{ upColor: theme.positive, downColor: theme.negative, borderVisible: false, wickUpColor: theme.positive, wickDownColor: theme.negative }}
      data={candleData}
    />
  ) : (
    <LwcChart<'Area'>
      key="area"
      {...common}
      seriesType={AreaSeries}
      seriesOptions={{ lineColor: theme.accent, topColor: theme.accent, bottomColor: 'transparent', lineWidth: 2, priceLineVisible: false, lastValueVisible: false }}
      data={areaData}
    />
  )
}
