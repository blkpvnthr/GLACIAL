// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { installResizeObserverMock, MockResizeObserver } from './chartTestKit'
import { VolumeHistogram } from './VolumeHistogram'
import { DEFAULT_CHART_THEME } from './theme'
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
  { t: '2021-01-01T00:00:00Z', o: 10, h: 12, l: 9, c: 11, v: 100 }, // up
  { t: '2021-01-02T00:00:00Z', o: 11, h: 13, l: 8, c: 9, v: 120 }, // down
]

beforeEach(() => {
  vi.clearAllMocks()
  installResizeObserverMock()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('VolumeHistogram', () => {
  it('creates a Histogram series with volume price format and setData with direction colors', () => {
    render(<VolumeHistogram bars={bars} />)
    expect(lwc.chart.addSeries.mock.calls[0][0]).toEqual({ _t: 'Histogram' })
    expect(lwc.chart.addSeries.mock.calls[0][1]).toMatchObject({ priceFormat: { type: 'volume' } })
    const lastSetData = lwc.series.setData.mock.calls.at(-1)![0]
    expect(lastSetData).toEqual([
      { time: 1609459200, value: 100, color: DEFAULT_CHART_THEME.positive },
      { time: 1609545600, value: 120, color: DEFAULT_CHART_THEME.negative },
    ])
  })

  it('disposes on unmount (remove once + observer disconnect)', () => {
    const { unmount } = render(<VolumeHistogram bars={bars} />)
    const obs = MockResizeObserver.last()!
    unmount()
    expect(lwc.chart.remove).toHaveBeenCalledTimes(1)
    expect(obs.disconnect).toHaveBeenCalledTimes(1)
  })

  it('renders empty state for empty bars (no fabricated volume)', () => {
    const { getByText } = render(<VolumeHistogram bars={[]} emptyLabel="No volume" />)
    expect(getByText('No volume')).toBeTruthy()
    for (const call of lwc.series.setData.mock.calls) expect(call[0]).toEqual([])
  })
})
