// Volume histogram. Each bar is colored by direction (close ≥ open → `--positive`,
// else `--negative`). Rendered as a self-contained chart on its own volume-formatted
// price scale; it can be stacked under a CandleChart in the expanded view.

import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import {
  HistogramSeries,
  type DeepPartial,
  type ChartOptions,
  type HistogramSeriesPartialOptions,
} from 'lightweight-charts'
import type { Bar } from '../../api/types'
import { LwcChart, type LwcChartHandle } from './LwcChart'
import { barToVolumePoint, isEmptyBars, mapVolumeData } from './mapping'
import { readChartTheme } from './theme'
import type { BarChartHandle } from './AreaMiniChart'

export type { BarChartHandle }

export interface VolumeHistogramProps {
  bars: Bar[]
  height?: number
  className?: string
  emptyLabel?: string
}

const VOLUME_SERIES_OPTIONS: HistogramSeriesPartialOptions = {
  priceFormat: { type: 'volume' },
  priceScaleId: 'right',
}

// Give the histogram a little headroom and hide the crosshair price line clutter.
const VOLUME_CHART_OPTIONS: DeepPartial<ChartOptions> = {
  rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0 } },
}

export const VolumeHistogram = forwardRef<BarChartHandle, VolumeHistogramProps>(function VolumeHistogram(
  { bars, height = 120, className, emptyLabel = 'No volume data' },
  ref,
) {
  const lwcRef = useRef<LwcChartHandle<'Histogram'>>(null)
  // Up/down colors resolved from the live theme (fallback tokens in tests/SSR).
  const theme = useMemo(() => readChartTheme(null), [])
  const data = useMemo(() => mapVolumeData(bars, theme.positive, theme.negative), [bars, theme])

  useImperativeHandle(
    ref,
    (): BarChartHandle => ({
      setData: (b) => lwcRef.current?.setData(mapVolumeData(b, theme.positive, theme.negative)),
      update: (bar) => {
        const p = barToVolumePoint(bar, theme.positive, theme.negative)
        if (p) lwcRef.current?.update(p)
      },
      fitContent: () => lwcRef.current?.fitContent(),
    }),
    [theme],
  )

  return (
    <LwcChart<'Histogram'>
      ref={lwcRef}
      seriesType={HistogramSeries}
      seriesOptions={VOLUME_SERIES_OPTIONS}
      chartOptions={VOLUME_CHART_OPTIONS}
      data={data}
      height={height}
      className={className}
      onReady={(_chart, series, resolved) => {
        // Re-map once the real (possibly re-themed) colors are known.
        if (!isEmptyBars(bars)) series.setData(mapVolumeData(bars, resolved.positive, resolved.negative))
      }}
      emptyState={isEmptyBars(bars) ? emptyLabel : undefined}
    />
  )
})
