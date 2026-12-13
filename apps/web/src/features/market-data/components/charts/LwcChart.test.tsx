// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { cleanup, render } from '@testing-library/react'
import { installResizeObserverMock, MockResizeObserver } from './chartTestKit'
import { LwcChart, type LwcChartHandle } from './LwcChart'

// Hoisted lightweight-charts mock: one chart + one series singleton so we can assert
// the wrapper's lifecycle contract without a real canvas.
const lwc = vi.hoisted(() => {
  const series = {
    setData: vi.fn(),
    update: vi.fn(),
    applyOptions: vi.fn(),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
  }
  const timeScale = { fitContent: vi.fn(), applyOptions: vi.fn() }
  const chart = {
    addSeries: vi.fn(() => series),
    remove: vi.fn(),
    resize: vi.fn(),
    applyOptions: vi.fn(),
    timeScale: () => timeScale,
    panes: () => [{ setHeight: vi.fn() }],
  }
  const createChart = vi.fn(() => chart)
  return { series, timeScale, chart, createChart }
})

vi.mock('lightweight-charts', () => ({
  createChart: lwc.createChart,
  AreaSeries: { _t: 'Area' },
  CandlestickSeries: { _t: 'Candlestick' },
  HistogramSeries: { _t: 'Histogram' },
  ColorType: { Solid: 'solid', VerticalGradient: 'gradient' },
}))

const AREA = { _t: 'Area' } as never
const DATA_A = [{ time: 1, value: 10 } as never]
const DATA_B = [{ time: 2, value: 20 } as never]

beforeEach(() => {
  vi.clearAllMocks()
  installResizeObserverMock()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('LwcChart lifecycle contract', () => {
  it('creates exactly one chart + one series on mount and observes the container', () => {
    render(<LwcChart seriesType={AREA} data={DATA_A} />)
    expect(lwc.createChart).toHaveBeenCalledTimes(1)
    expect(lwc.chart.addSeries).toHaveBeenCalledTimes(1)
    // series definition is forwarded as the first addSeries arg
    expect(lwc.chart.addSeries.mock.calls[0][0]).toEqual({ _t: 'Area' })
    expect(MockResizeObserver.instances).toHaveLength(1)
    expect(MockResizeObserver.last()!.observe).toHaveBeenCalledTimes(1)
  })

  it('calls setData with the provided data on mount', () => {
    render(<LwcChart seriesType={AREA} data={DATA_A} />)
    expect(lwc.series.setData).toHaveBeenCalledWith(DATA_A)
  })

  it('on unmount removes the chart exactly once and disconnects the observer (no leak)', () => {
    const { unmount } = render(<LwcChart seriesType={AREA} data={DATA_A} />)
    const observer = MockResizeObserver.last()!
    unmount()
    expect(lwc.chart.remove).toHaveBeenCalledTimes(1)
    expect(observer.disconnect).toHaveBeenCalledTimes(1)
  })

  it('data prop change calls setData again WITHOUT recreating the chart', () => {
    const { rerender } = render(<LwcChart seriesType={AREA} data={DATA_A} />)
    expect(lwc.createChart).toHaveBeenCalledTimes(1)
    lwc.series.setData.mockClear()
    rerender(<LwcChart seriesType={AREA} data={DATA_B} />)
    expect(lwc.createChart).toHaveBeenCalledTimes(1) // not recreated
    expect(lwc.chart.addSeries).toHaveBeenCalledTimes(1) // not re-added
    expect(lwc.series.setData).toHaveBeenCalledWith(DATA_B)
  })

  it('imperative ref exposes setData / update / fitContent / getChart / getSeries', () => {
    const ref = createRef<LwcChartHandle<never>>()
    render(<LwcChart<never> ref={ref} seriesType={AREA} />)
    ref.current!.update(DATA_A[0])
    expect(lwc.series.update).toHaveBeenCalledWith(DATA_A[0])
    ref.current!.setData(DATA_B)
    expect(lwc.series.setData).toHaveBeenCalledWith(DATA_B)
    ref.current!.fitContent()
    expect(lwc.timeScale.fitContent).toHaveBeenCalled()
    expect(ref.current!.getChart()).toBe(lwc.chart)
    expect(ref.current!.getSeries()).toBe(lwc.series)
  })

  it('resize fired by the observer calls chart.resize (responsive width)', () => {
    render(<LwcChart seriesType={AREA} data={DATA_A} height={160} />)
    lwc.chart.resize.mockClear()
    MockResizeObserver.last()!.fire(640)
    expect(lwc.chart.resize).toHaveBeenCalledWith(640, 160)
  })

  it('renders an empty state and never calls setData with fabricated bars when there is no data', () => {
    const { getByText } = render(<LwcChart seriesType={AREA} emptyState="No data" />)
    expect(getByText('No data')).toBeTruthy()
    expect(lwc.createChart).toHaveBeenCalledTimes(1)
    // setData is only ever invoked with an empty array (a clear), never fabricated points.
    for (const call of lwc.series.setData.mock.calls) {
      expect(call[0]).toEqual([])
    }
  })
})
