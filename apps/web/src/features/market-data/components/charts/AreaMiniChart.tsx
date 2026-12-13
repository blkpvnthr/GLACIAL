// Compact area chart (sparkline-like) for the SecurityCard. Minimal chrome: no axes,
// no grid, no interaction. Consumes genuine `Bar[]`; renders an empty state (never a
// fabricated line) when there is no data.

import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import { AreaSeries, type DeepPartial, type ChartOptions, type AreaSeriesPartialOptions } from 'lightweight-charts'
import type { Bar } from '../../api/types'
import { LwcChart, type LwcChartHandle } from './LwcChart'
import { barToAreaPoint, isEmptyBars, mapAreaData } from './mapping'
import { DEFAULT_CHART_THEME, withAlpha } from './theme'

export interface BarChartHandle {
  /** Replace all bars (initial load / timeframe change). */
  setData: (bars: Bar[]) => void
  /** Append / replace the most recent bar (incremental feed update). */
  update: (bar: Bar) => void
  fitContent: () => void
}

export interface AreaMiniChartProps {
  bars: Bar[]
  /** Line color — defaults to the `--accent` token. Cards may pass positive/negative. */
  color?: string
  height?: number
  className?: string
  emptyLabel?: string
}

const MINI_CHART_OPTIONS: DeepPartial<ChartOptions> = {
  rightPriceScale: { visible: false },
  leftPriceScale: { visible: false },
  timeScale: { visible: false },
  grid: { vertLines: { visible: false }, horzLines: { visible: false } },
  crosshair: { horzLine: { visible: false }, vertLine: { visible: false } },
  handleScroll: false,
  handleScale: false,
}

export const AreaMiniChart = forwardRef<BarChartHandle, AreaMiniChartProps>(function AreaMiniChart(
  { bars, color = DEFAULT_CHART_THEME.accent, height = 48, className, emptyLabel = 'No data' },
  ref,
) {
  const lwcRef = useRef<LwcChartHandle<'Area'>>(null)
  const data = useMemo(() => mapAreaData(bars), [bars])

  const seriesOptions = useMemo<AreaSeriesPartialOptions>(
    () => ({
      lineColor: color,
      topColor: withAlpha(color, 0.28),
      bottomColor: withAlpha(color, 0.02),
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    }),
    [color],
  )

  useImperativeHandle(
    ref,
    (): BarChartHandle => ({
      setData: (b) => lwcRef.current?.setData(mapAreaData(b)),
      update: (bar) => {
        const p = barToAreaPoint(bar)
        if (p) lwcRef.current?.update(p)
      },
      fitContent: () => lwcRef.current?.fitContent(),
    }),
    [],
  )

  return (
    <LwcChart<'Area'>
      ref={lwcRef}
      seriesType={AreaSeries}
      seriesOptions={seriesOptions}
      chartOptions={MINI_CHART_OPTIONS}
      data={data}
      height={height}
      className={className}
      emptyState={isEmptyBars(bars) ? emptyLabel : undefined}
    />
  )
})
