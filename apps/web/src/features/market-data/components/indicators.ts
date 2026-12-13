// Client-side technical indicators for the expanded chart (M7.7). These are computed
// HONESTLY from the bars currently displayed — they are NOT a separate data feed and never
// fabricate values. Every point is derived from genuine backend OHLC. Each helper reuses the
// chart mapping layer (parse → drop-invalid → sort-ascending → de-dupe) so the indicator
// series align exactly, point-for-point, with the price series drawn from the same bars.

import type { UTCTimestamp } from 'lightweight-charts'
import type { Bar } from '../api/types'
import { mapCandleData, toUtcSeconds } from './charts/mapping'

export interface IndicatorPoint {
  time: UTCTimestamp
  value: number
}

/**
 * Simple Moving Average of close over `period` bars. The value at bar i is the mean of the
 * closes of bars [i-period+1 .. i]; it is therefore undefined (and omitted, never faked) for
 * the first `period-1` bars. Returns strictly-ascending, unique-time points aligned to the
 * normalized candle series.
 */
export function computeSMA(bars: Bar[], period: number): IndicatorPoint[] {
  if (period <= 0) return []
  const candles = mapCandleData(bars)
  if (candles.length < period) return []
  const out: IndicatorPoint[] = []
  let sum = 0
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close
    if (i >= period) sum -= candles[i - period].close
    if (i >= period - 1) out.push({ time: candles[i].time, value: sum / period })
  }
  return out
}

/**
 * Wilder's Relative Strength Index over `period` bars (default 14), computed from close-to-
 * close changes. The first RSI value lands on bar index `period` (the first bar for which a
 * full seed window of changes exists); earlier bars are omitted rather than invented. A zero
 * average loss yields RSI = 100 (no down moves in the window) — not a fabricated value.
 */
export function computeRSI(bars: Bar[], period = 14): IndicatorPoint[] {
  if (period <= 0) return []
  const candles = mapCandleData(bars)
  if (candles.length <= period) return []

  const closes = candles.map((c) => c.close)
  const out: IndicatorPoint[] = []

  // Seed: average gain / loss over the first `period` close-to-close changes.
  let avgGain = 0
  let avgLoss = 0
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1]
    if (delta >= 0) avgGain += delta
    else avgLoss -= delta
  }
  avgGain /= period
  avgLoss /= period
  out.push({ time: candles[period].time, value: rsiFrom(avgGain, avgLoss) })

  // Wilder smoothing for the remaining bars.
  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1]
    const gain = delta >= 0 ? delta : 0
    const loss = delta < 0 ? -delta : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out.push({ time: candles[i].time, value: rsiFrom(avgGain, avgLoss) })
  }
  return out
}

function rsiFrom(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100
  const rs = avgGain / avgLoss
  return 100 - 100 / (1 + rs)
}

/** The genuine bar whose timestamp matches `time` (crosshair hover), or null. No fabrication. */
export function findBarAtTime(bars: Bar[], time: UTCTimestamp | null): Bar | null {
  if (time == null) return null
  for (const bar of bars) {
    if (toUtcSeconds(bar.t) === time) return bar
  }
  return null
}

/** Last defined value of an indicator series (for a compact readout), or null. */
export function lastValue(points: IndicatorPoint[]): number | null {
  return points.length > 0 ? points[points.length - 1].value : null
}
