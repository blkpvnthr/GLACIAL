// Pure data-mapping helpers: GLACIAL backend `Bar`/`SymbolBars` → lightweight-charts v5
// series data. No React, no DOM — unit-testable in isolation. These NEVER fabricate bars;
// they only transform, validate, sort, and de-duplicate genuine backend data.

import type {
  AreaData,
  CandlestickData,
  HistogramData,
  UTCTimestamp,
} from 'lightweight-charts'
import type { Bar } from '../../api/types'

/**
 * Convert a backend bar timestamp (ISO-8601 string) to a lightweight-charts
 * `UTCTimestamp` (SECONDS since epoch, never milliseconds). A single uniform time
 * format (UTCTimestamp) is used for every series so intraday and daily data mix
 * cleanly and ordering stays monotonic.
 *
 * @returns seconds-resolution UTC timestamp, or `null` when the input is unparseable.
 */
export function toUtcSeconds(t: string): UTCTimestamp | null {
  const ms = Date.parse(t)
  if (Number.isNaN(ms)) return null
  return Math.floor(ms / 1000) as UTCTimestamp
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

/**
 * Normalize a list of bars: parse timestamps, drop invalid rows, sort strictly
 * ascending by time, and collapse duplicate timestamps (last write wins). The
 * lightweight-charts contract requires strictly-ascending, unique time points.
 */
function normalize<D extends { time: UTCTimestamp }>(
  bars: Bar[],
  build: (bar: Bar, time: UTCTimestamp) => D | null,
): D[] {
  const byTime = new Map<number, D>()
  for (const bar of bars) {
    const time = toUtcSeconds(bar.t)
    if (time === null) continue
    const item = build(bar, time)
    if (item === null) continue
    byTime.set(time, item) // de-dupe: later bar for the same second replaces earlier
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time)
}

/** Map bars to area-series points (`{ time, value }`), using close as the value. */
export function mapAreaData(bars: Bar[]): AreaData<UTCTimestamp>[] {
  return normalize<AreaData<UTCTimestamp>>(bars, (bar, time) =>
    isFiniteNumber(bar.c) ? { time, value: bar.c } : null,
  )
}

/** Map bars to candlestick points (`{ time, open, high, low, close }`). */
export function mapCandleData(bars: Bar[]): CandlestickData<UTCTimestamp>[] {
  return normalize<CandlestickData<UTCTimestamp>>(bars, (bar, time) =>
    isFiniteNumber(bar.o) && isFiniteNumber(bar.h) && isFiniteNumber(bar.l) && isFiniteNumber(bar.c)
      ? { time, open: bar.o, high: bar.h, low: bar.l, close: bar.c }
      : null,
  )
}

/**
 * Map bars to volume histogram points (`{ time, value, color }`), coloring each
 * bar by direction (close ≥ open → up color, else down color).
 */
export function mapVolumeData(
  bars: Bar[],
  upColor: string,
  downColor: string,
): HistogramData<UTCTimestamp>[] {
  return normalize<HistogramData<UTCTimestamp>>(bars, (bar, time) =>
    isFiniteNumber(bar.v)
      ? { time, value: bar.v, color: bar.c >= bar.o ? upColor : downColor }
      : null,
  )
}

/** A single incremental area point from one freshly-arrived bar (feed update). */
export function barToAreaPoint(bar: Bar): AreaData<UTCTimestamp> | null {
  const time = toUtcSeconds(bar.t)
  if (time === null || !isFiniteNumber(bar.c)) return null
  return { time, value: bar.c }
}

/** A single incremental candlestick point from one freshly-arrived bar. */
export function barToCandlePoint(bar: Bar): CandlestickData<UTCTimestamp> | null {
  const time = toUtcSeconds(bar.t)
  if (time === null) return null
  if (!isFiniteNumber(bar.o) || !isFiniteNumber(bar.h) || !isFiniteNumber(bar.l) || !isFiniteNumber(bar.c))
    return null
  return { time, open: bar.o, high: bar.h, low: bar.l, close: bar.c }
}

/** A single incremental volume point from one freshly-arrived bar. */
export function barToVolumePoint(
  bar: Bar,
  upColor: string,
  downColor: string,
): HistogramData<UTCTimestamp> | null {
  const time = toUtcSeconds(bar.t)
  if (time === null || !isFiniteNumber(bar.v)) return null
  return { time, value: bar.v, color: bar.c >= bar.o ? upColor : downColor }
}

/** True when there are no usable bars to render (drives the empty-state UI). */
export function isEmptyBars(bars: Bar[] | null | undefined): boolean {
  return !bars || bars.length === 0
}
