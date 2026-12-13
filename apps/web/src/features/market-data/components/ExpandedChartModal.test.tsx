// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { installResizeObserverMock } from './charts/chartTestKit'
import { ExpandedChartModal } from './ExpandedChartModal'
import { useUniverseDraft } from '../store/universeDraft'
import type { Bar, BarsEnvelope } from '../api/types'

// ── lightweight-charts mock (captures the crosshair handler so tests can fire it) ──
const lwc = vi.hoisted(() => {
  const handlers: Array<(p: { time?: number }) => void> = []
  const series = { setData: vi.fn(), update: vi.fn(), applyOptions: vi.fn(), priceScale: vi.fn(() => ({ applyOptions: vi.fn() })) }
  const timeScale = { fitContent: vi.fn(), applyOptions: vi.fn() }
  const chart = {
    addSeries: vi.fn(() => series),
    removeSeries: vi.fn(),
    remove: vi.fn(),
    resize: vi.fn(),
    applyOptions: vi.fn(),
    timeScale: () => timeScale,
    panes: () => [{ setHeight: vi.fn() }, { setHeight: vi.fn() }],
    subscribeCrosshairMove: vi.fn((h: (p: { time?: number }) => void) => handlers.push(h)),
    unsubscribeCrosshairMove: vi.fn(),
  }
  return { series, timeScale, chart, handlers, createChart: vi.fn(() => chart) }
})
vi.mock('lightweight-charts', () => ({
  createChart: lwc.createChart,
  AreaSeries: { _t: 'Area' },
  CandlestickSeries: { _t: 'Candlestick' },
  HistogramSeries: { _t: 'Histogram' },
  LineSeries: { _t: 'Line' },
  ColorType: { Solid: 'solid', VerticalGradient: 'gradient' },
}))

// ── api client mock (never a real network call / never fabricates bars) ──
vi.mock('../api/client', () => ({ marketDataApi: { bars: vi.fn() } }))
import { marketDataApi } from '../api/client'
const barsMock = marketDataApi.bars as unknown as ReturnType<typeof vi.fn>

// ── fixtures ──
const SEC = (iso: string) => Math.floor(Date.parse(iso) / 1000)
const BARS: Bar[] = [
  { t: '2021-01-01T00:00:00Z', o: 10, h: 12, l: 9, c: 11, v: 100 },
  { t: '2021-01-02T00:00:00Z', o: 11, h: 13, l: 8, c: 9, v: 120 },
]
const LONG: Bar[] = Array.from({ length: 60 }, (_, i) => {
  const c = 10 + i * 0.5
  return { t: new Date(Date.parse('2021-01-01T00:00:00Z') + i * 86400000).toISOString(), o: c - 0.2, h: c + 0.5, l: c - 0.5, c, v: 100 + i }
})

const env = (bars: Bar[]): BarsEnvelope => ({
  account: 'acct',
  state: 'ok',
  as_of_ns: null,
  source: 'test',
  detail: null,
  feed: 'iex',
  latency: 'historical',
  discovery_source: null,
  data: { AAPL: { symbol: 'AAPL', timeframe: '1D', resolution: '1Day', adjusted: true, feed: 'iex', bars } },
})

const resetDraft = () => useUniverseDraft.setState({ symbols: {}, universeId: null, name: 'Untitled universe', dirty: false })
const has = () => useUniverseDraft.getState().has({ symbol: 'AAPL', asset_class: 'us_equity' })

beforeEach(() => {
  vi.clearAllMocks()
  lwc.handlers.length = 0
  installResizeObserverMock()
  resetDraft()
  barsMock.mockResolvedValue(env(BARS))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function renderLoaded(props: Partial<React.ComponentProps<typeof ExpandedChartModal>> = {}) {
  const onClose = vi.fn()
  const utils = render(<ExpandedChartModal symbol="AAPL" account="acct" feed="iex" onClose={onClose} {...props} />)
  await waitFor(() => expect(utils.queryByText(/Loading/)).toBeNull())
  return { ...utils, onClose }
}

describe('ExpandedChartModal', () => {
  it('fetches bars for the initial timeframe (1D) and renders the chart', async () => {
    const { getByRole } = await renderLoaded()
    expect(barsMock).toHaveBeenCalledWith(['AAPL'], '1D', { account: 'acct', feed: 'iex' }, expect.anything())
    expect(lwc.createChart).toHaveBeenCalled()
    expect(getByRole('dialog')).toBeTruthy()
  })

  it('refetches bars when the timeframe changes', async () => {
    const { getByRole } = await renderLoaded()
    barsMock.mockClear()
    fireEvent.click(getByRole('button', { name: '1M' }))
    await waitFor(() => expect(barsMock).toHaveBeenCalled())
    expect(barsMock.mock.calls.some((c) => c[1] === '1M')).toBe(true)
  })

  it('toggles candle ↔ area, creating the matching series type', async () => {
    const { getByRole } = await renderLoaded()
    // starts as candlestick
    await waitFor(() => expect(lwc.chart.addSeries.mock.calls.some((c) => c[0]?._t === 'Candlestick')).toBe(true))
    fireEvent.click(getByRole('button', { name: 'Area' }))
    await waitFor(() => expect(lwc.chart.addSeries.mock.calls.some((c) => c[0]?._t === 'Area')).toBe(true))
  })

  it('SMA 20 toggle adds a client-side line overlay and a labeled readout', async () => {
    barsMock.mockResolvedValue(env(LONG))
    const { getByRole, getByTestId } = await renderLoaded()
    lwc.chart.addSeries.mockClear()
    fireEvent.click(getByRole('button', { name: 'SMA 20' }))
    await waitFor(() => expect(lwc.chart.addSeries.mock.calls.some((c) => c[0]?._t === 'Line')).toBe(true))
    expect(getByTestId('md-ohlc').textContent).toContain('SMA 20')
  })

  it('add/remove is the only universe mutation — crosshair interaction never changes membership', async () => {
    const { getByRole } = await renderLoaded()

    // Chart interaction (crosshair) before any explicit action: membership unchanged.
    expect(has()).toBe(false)
    act(() => lwc.handlers.forEach((h) => h({ time: SEC('2021-01-01T00:00:00Z') })))
    expect(has()).toBe(false)

    // Explicit add → now a member.
    fireEvent.click(getByRole('button', { name: /Add to universe/ }))
    expect(has()).toBe(true)

    // Crosshair again: still a member, not toggled off by interaction.
    act(() => lwc.handlers.forEach((h) => h({ time: SEC('2021-01-02T00:00:00Z') })))
    expect(has()).toBe(true)

    // Explicit remove → gone.
    fireEvent.click(getByRole('button', { name: /Remove from universe/ }))
    expect(has()).toBe(false)
  })

  it('crosshair move updates the OHLC readout to the hovered bar (local only)', async () => {
    const { getByTestId } = await renderLoaded()
    // default = latest bar
    expect(getByTestId('md-ohlc').textContent).toContain('Latest')
    act(() => lwc.handlers.forEach((h) => h({ time: SEC('2021-01-01T00:00:00Z') })))
    const txt = getByTestId('md-ohlc').textContent ?? ''
    expect(txt).toContain('Hover')
    expect(txt).toContain('O $10.00') // hovered bar[0].o
  })

  it('closes on Escape', async () => {
    const { onClose } = await renderLoaded()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on backdrop click but not on clicks inside the dialog', async () => {
    const { getByTestId, getByRole, onClose } = await renderLoaded()
    fireEvent.click(getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(getByTestId('md-modal-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows an honest empty state (no fabricated bars) when the feed returns none', async () => {
    barsMock.mockResolvedValue(env([]))
    const { findByText } = render(<ExpandedChartModal symbol="AAPL" onClose={vi.fn()} />)
    expect(await findByText(/No bars available/)).toBeTruthy()
  })

  it('shows an honest error state when the fetch fails', async () => {
    barsMock.mockRejectedValue(new Error('backend unreachable'))
    const { findByText } = render(<ExpandedChartModal symbol="AAPL" onClose={vi.fn()} />)
    expect(await findByText(/backend unreachable/)).toBeTruthy()
  })
})
