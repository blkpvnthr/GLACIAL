// Candlestick chart for the expanded security view. Up candles use `--positive`, down
// candles `--negative` (resolved from the live `.cengine` tokens at creation time).

import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import { CandlestickSeries, type CandlestickSeriesPartialOptions } from 'lightweight-charts'
import type { Bar } from '../../api/types'
import { LwcChart, type LwcChartHandle } from './LwcChart'
import { barToCandlePoint, isEmptyBars, mapCandleData } from './mapping'
import { readChartTheme, type ChartTheme } from './theme'
import type { BarChartHandle } from './AreaMiniChart'

export type { BarChartHandle }

export interface CandleChartProps {
  bars: Bar[]
  height?: number
  className?: string
  emptyLabel?: string
  /** Fit content after each setData (default true). */
  autoFit?: boolean
}

function candleOptions(theme: ChartTheme): CandlestickSeriesPartialOptions {
  return {
    upColor: theme.positive,
    downColor: theme.negative,
    borderVisible: false,
    wickUpColor: theme.positive,
    wickDownColor: theme.negative,
  }
}

export const CandleChart = forwardRef<BarChartHandle, CandleChartProps>(function CandleChart(
  { bars, height = 320, className, emptyLabel = 'No data available', autoFit = true },
  ref,
) {
  const lwcRef = useRef<LwcChartHandle<'Candlestick'>>(null)
  const data = useMemo(() => mapCandleData(bars), [bars])

  useImperativeHandle(
    ref,
    (): BarChartHandle => ({
      setData: (b) => lwcRef.current?.setData(mapCandleData(b)),
      update: (bar) => {
        const p = barToCandlePoint(bar)
        if (p) lwcRef.current?.update(p)
      },
      fitContent: () => lwcRef.current?.fitContent(),
    }),
    [],
  )

  return (
    <LwcChart<'Candlestick'>
      ref={lwcRef}
      seriesType={CandlestickSeries}
      seriesOptions={candleOptions(readChartTheme(null))}
      data={data}
      height={height}
      autoFit={autoFit}
      className={className}
      onReady={(_chart, series, theme) => series.applyOptions(candleOptions(theme))}
      emptyState={isEmptyBars(bars) ? emptyLabel : undefined}
    />
  )
})
