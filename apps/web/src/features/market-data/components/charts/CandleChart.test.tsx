// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { cleanup, render } from '@testing-library/react'
import { installResizeObserverMock, MockResizeObserver } from './chartTestKit'
import { CandleChart } from './CandleChart'
import type { BarChartHandle } from './AreaMiniChart'
import type { Bar } from '../../api/types'

const lwc = vi.hoisted(() => {
  const series = { setData: vi.fn(), update: vi.fn(), applyOptions: vi.fn(), priceScale: vi.fn(() => ({ applyOptions: vi.fn() })) }
  const timeScale = { fitContent: vi.fn(), applyOptions: vi.fn() }
  const chart = { addSeries: vi.fn(() => series), remove: vi.fn(), resize: vi.fn(), applyOptions: vi.fn(), timeScale: () => timeScale, panes: () => [{ setHeight: vi.fn() }] }
  return { series, timeScale, chart, createChart: vi.fn(() => chart) }
})
vi.mock('lightweight-charts', () => ({
  createChart: lwc.createChart,
  AreaSeries: { _t: 'Area' },
  CandlestickSeries: { _t: 'Candlestick' },
  HistogramSeries: { _t: 'Histogram' },
  ColorType: { Solid: 'solid', VerticalGradient: 'gradient' },
}))

const bars: Bar[] = [
  { t: '2021-01-01T00:00:00Z', o: 10, h: 12, l: 9, c: 11, v: 100 },
  { t: '2021-01-02T00:00:00Z', o: 11, h: 13, l: 8, c: 9, v: 120 },
]

beforeEach(() => {
  vi.clearAllMocks()
  installResizeObserverMock()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CandleChart', () => {
  it('creates a Candlestick series and setData with mapped OHLC', () => {
    render(<CandleChart bars={bars} />)
    expect(lwc.chart.addSeries.mock.calls[0][0]).toEqual({ _t: 'Candlestick' })
    expect(lwc.series.setData).toHaveBeenCalledWith([
      { time: 1609459200, open: 10, high: 12, low: 9, close: 11 },
      { time: 1609545600, open: 11, high: 13, low: 8, close: 9 },
    ])
  })

  it('applies up/down colors via applyOptions when the chart is ready', () => {
    render(<CandleChart bars={bars} />)
    const applied = lwc.series.applyOptions.mock.calls.map((c) => c[0])
    expect(applied.some((o) => 'upColor' in o && 'downColor' in o)).toBe(true)
  })

  it('ref.update maps a single bar to an incremental candle point', () => {
    const ref = createRef<BarChartHandle>()
    render(<CandleChart ref={ref} bars={bars} />)
    lwc.series.update.mockClear()
    ref.current!.update({ t: '2021-01-03T00:00:00Z', o: 9, h: 10, l: 8, c: 9.5, v: 130 })
    expect(lwc.series.update).toHaveBeenCalledWith({ time: 1609632000, open: 9, high: 10, low: 8, close: 9.5 })
  })

  it('disposes on unmount (remove once + observer disconnect)', () => {
    const { unmount } = render(<CandleChart bars={bars} />)
    const obs = MockResizeObserver.last()!
    unmount()
    expect(lwc.chart.remove).toHaveBeenCalledTimes(1)
    expect(obs.disconnect).toHaveBeenCalledTimes(1)
  })
})
