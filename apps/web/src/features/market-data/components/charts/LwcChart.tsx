// Base, reusable lightweight-charts v5 wrapper. VISUALIZATION ONLY — it renders typed
// series data handed in via props; it never fetches. It imperatively creates exactly one
// chart + one series on mount, themes from the `.cengine` tokens, stays responsive via a
// ResizeObserver, and STRICTLY disposes on unmount (chart.remove() once, observer
// disconnected, refs cleared) — no leaks.
//
// v5 API used (verified against node_modules/lightweight-charts dist typings + context7):
//   createChart(container, options): IChartApi
//   chart.addSeries(SeriesDefinition, options?, paneIndex?): ISeriesApi   // e.g. AreaSeries
//   series.setData(data) / series.update(point)
//   chart.resize(w, h) / chart.remove()

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ReactNode,
} from 'react'
import {
  ColorType,
  createChart,
  type DeepPartial,
  type IChartApi,
  type ISeriesApi,
  type ChartOptions,
  type SeriesDataItemTypeMap,
  type SeriesDefinition,
  type SeriesPartialOptionsMap,
  type SeriesType,
} from 'lightweight-charts'
import { readChartTheme, type ChartTheme } from './theme'

export interface LwcChartHandle<T extends SeriesType = SeriesType> {
  /** Replace the whole dataset (initial load / timeframe change). */
  setData: (data: SeriesDataItemTypeMap[T][]) => void
  /** Append or replace the most recent point (incremental feed update). */
  update: (point: SeriesDataItemTypeMap[T]) => void
  /** Reset the visible range to fit all data. */
  fitContent: () => void
  getChart: () => IChartApi | null
  getSeries: () => ISeriesApi<T> | null
}

export interface LwcChartProps<T extends SeriesType> {
  /** v5 series definition constant: `AreaSeries`, `CandlestickSeries`, `HistogramSeries`. Stable per instance. */
  seriesType: SeriesDefinition<T>
  /** Static series style options (merged once at creation). */
  seriesOptions?: SeriesPartialOptionsMap[T]
  /** Initial / current dataset. A new array reference triggers `setData`; it does NOT recreate the chart. */
  data?: SeriesDataItemTypeMap[T][]
  /** Extra chart options merged over the themed defaults. */
  chartOptions?: DeepPartial<ChartOptions>
  /** Fixed pixel height (width is responsive via ResizeObserver). */
  height?: number
  /** Fit content to the visible range after each `setData` (default true). */
  autoFit?: boolean
  className?: string
  /** Called once after the chart + series are created, for multi-series composition. */
  onReady?: (chart: IChartApi, series: ISeriesApi<T>, theme: ChartTheme) => void
  /** Rendered over the chart when there is no data (empty / stale state). Never fabricate bars. */
  emptyState?: ReactNode
}

function themedChartOptions(theme: ChartTheme, height: number): DeepPartial<ChartOptions> {
  return {
    height,
    layout: {
      background: { type: ColorType.Solid, color: 'transparent' },
      textColor: theme.text,
      fontFamily: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace",
      attributionLogo: false, // we render the required attribution ourselves (TradingViewAttribution)
    },
    grid: {
      vertLines: { color: theme.grid },
      horzLines: { color: theme.grid },
    },
    rightPriceScale: { borderColor: theme.grid },
    timeScale: { borderColor: theme.grid },
    crosshair: { vertLine: { color: theme.accent }, horzLine: { color: theme.accent } },
    autoSize: false, // responsiveness is driven by our ResizeObserver per the M7 spec
  }
}

function LwcChartInner<T extends SeriesType>(
  props: LwcChartProps<T>,
  ref: React.Ref<LwcChartHandle<T>>,
) {
  const { seriesType, seriesOptions, data, chartOptions, height = 160, autoFit = true, className, onReady, emptyState } = props

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<T> | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)

  // Latest-value refs so the mount-only effect never closes over stale props.
  const dataRef = useRef(data)
  dataRef.current = data
  const autoFitRef = useRef(autoFit)
  autoFitRef.current = autoFit

  const hasData = !!data && data.length > 0

  // Create the chart + series exactly once (mount) and tear it down on unmount.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const theme = readChartTheme(container)
    const chart = createChart(container, {
      ...themedChartOptions(theme, height),
      width: container.clientWidth || 300,
      ...chartOptions,
    })
    const series = chart.addSeries(seriesType, seriesOptions) as ISeriesApi<T>
    chartRef.current = chart
    seriesRef.current = series

    if (dataRef.current && dataRef.current.length > 0) {
      series.setData(dataRef.current)
      if (autoFitRef.current) chart.timeScale().fitContent()
    }

    onReady?.(chart, series, theme)

    const observer = new ResizeObserver((entries) => {
      const c = chartRef.current
      if (!c) return
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width)
        if (w > 0) c.resize(w, height)
      }
    })
    observer.observe(container)
    observerRef.current = observer

    return () => {
      // Strict disposal — disconnect the observer FIRST so no resize fires into a removed chart.
      observerRef.current?.disconnect()
      observerRef.current = null
      chartRef.current?.remove()
      chartRef.current = null
      seriesRef.current = null
    }
    // Mount-only: seriesType/options/onReady are treated as stable per instance. Data and
    // height changes are handled by the effects below WITHOUT recreating the chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Data changes → setData on the existing series (no recreate).
  useEffect(() => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) return
    if (data && data.length > 0) {
      series.setData(data)
      if (autoFit) chart.timeScale().fitContent()
    } else {
      series.setData([])
    }
  }, [data, autoFit])

  // Height changes → resize (no recreate).
  useEffect(() => {
    const chart = chartRef.current
    const container = containerRef.current
    if (!chart || !container) return
    chart.resize(container.clientWidth || 300, height)
  }, [height])

  useImperativeHandle(
    ref,
    (): LwcChartHandle<T> => ({
      setData: (d) => {
        seriesRef.current?.setData(d)
        if (autoFitRef.current) chartRef.current?.timeScale().fitContent()
      },
      update: (point) => seriesRef.current?.update(point),
      fitContent: () => chartRef.current?.timeScale().fitContent(),
      getChart: () => chartRef.current,
      getSeries: () => seriesRef.current,
    }),
    [],
  )

  return (
    <div className={className} style={{ position: 'relative', width: '100%', height }}>
      <div ref={containerRef} style={{ width: '100%', height }} data-testid="lwc-container" />
      {!hasData && emptyState != null && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            color: 'var(--text-muted)',
            fontSize: 12,
            pointerEvents: 'none',
          }}
        >
          {emptyState}
        </div>
      )}
    </div>
  )
}

// forwardRef + generics: cast preserves the generic call signature for consumers.
export const LwcChart = forwardRef(LwcChartInner) as <T extends SeriesType>(
  props: LwcChartProps<T> & { ref?: React.Ref<LwcChartHandle<T>> },
) => ReturnType<typeof LwcChartInner>
