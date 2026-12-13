// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { cleanup, render } from '@testing-library/react'
import { installResizeObserverMock, MockResizeObserver } from './chartTestKit'
import { AreaMiniChart, type BarChartHandle } from './AreaMiniChart'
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
  { t: '2021-01-02T00:00:00Z', o: 11, h: 13, l: 10, c: 12, v: 120 },
]

beforeEach(() => {
  vi.clearAllMocks()
  installResizeObserverMock()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AreaMiniChart', () => {
  it('creates an Area series and setData with mapped {time,value} points', () => {
    render(<AreaMiniChart bars={bars} />)
    expect(lwc.chart.addSeries.mock.calls[0][0]).toEqual({ _t: 'Area' })
    expect(lwc.series.setData).toHaveBeenCalledWith([
      { time: 1609459200, value: 11 },
      { time: 1609545600, value: 12 },
    ])
  })

  it('disposes (remove once + observer disconnect) on unmount', () => {
    const { unmount } = render(<AreaMiniChart bars={bars} />)
    const obs = MockResizeObserver.last()!
    unmount()
    expect(lwc.chart.remove).toHaveBeenCalledTimes(1)
    expect(obs.disconnect).toHaveBeenCalledTimes(1)
  })

  it('ref.update maps a single bar to an incremental area point (update, not setData)', () => {
    const ref = createRef<BarChartHandle>()
    render(<AreaMiniChart ref={ref} bars={bars} />)
    lwc.series.update.mockClear()
    ref.current!.update({ t: '2021-01-03T00:00:00Z', o: 12, h: 14, l: 11, c: 13, v: 130 })
    expect(lwc.series.update).toHaveBeenCalledWith({ time: 1609632000, value: 13 })
  })

  it('renders empty state and creates no chart data for empty bars', () => {
    const { getByText } = render(<AreaMiniChart bars={[]} emptyLabel="No data" />)
    expect(getByText('No data')).toBeTruthy()
    for (const call of lwc.series.setData.mock.calls) expect(call[0]).toEqual([])
  })
})
