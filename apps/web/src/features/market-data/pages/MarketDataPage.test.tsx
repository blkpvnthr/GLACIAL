// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import MarketDataPage from './MarketDataPage'
import { installResizeObserverMock } from '../components/charts/chartTestKit'
import { useUniverseDraft } from '../store/universeDraft'
import { useTradingUi } from '../../trading/store'
import type { BarsEnvelope, CatalogEnvelope, ClockEnvelope, MoversEnvelope, SymbolRef } from '../api/types'

// ── react-router (TradingUniversePanel uses useNavigate) ──
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))

// ── lightweight-charts (ExpandedChartModal + SecurityCard charts) ──
vi.mock('lightweight-charts', () => {
  const series = { setData: vi.fn(), update: vi.fn(), applyOptions: vi.fn(), priceScale: vi.fn(() => ({ applyOptions: vi.fn() })) }
  const chart = {
    addSeries: vi.fn(() => series), removeSeries: vi.fn(), remove: vi.fn(), resize: vi.fn(), applyOptions: vi.fn(),
    timeScale: () => ({ fitContent: vi.fn(), applyOptions: vi.fn() }),
    panes: () => [{ setHeight: vi.fn() }, { setHeight: vi.fn() }],
    subscribeCrosshairMove: vi.fn(), unsubscribeCrosshairMove: vi.fn(),
  }
  return {
    createChart: vi.fn(() => chart),
    AreaSeries: { _t: 'Area' }, CandlestickSeries: { _t: 'Candlestick' },
    HistogramSeries: { _t: 'Histogram' }, LineSeries: { _t: 'Line' },
    ColorType: { Solid: 'solid', VerticalGradient: 'gradient' },
  }
})

// ── snapshot bus (passthrough provider; stub hooks so cards/panel never poll) ──
vi.mock('../api/snapshotBus', () => ({
  SnapshotBusProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useSnapshot: () => ({ snapshot: null, state: 'ok', asOfNs: null }),
  useSnapshots: () => ({ snapshots: {}, state: 'ok', asOfNs: null }),
}))

// ── lightweight SecurityCard stub (keeps charts out of the page smoke test) ──
vi.mock('../components/SecurityCard', () => ({
  SecurityCard: (p: { symbol: string; onExpand: (s: string) => void }) => (
    <div data-symbol={p.symbol}>
      <span>{p.symbol}</span>
      <button aria-label={`Expand ${p.symbol} chart`} onClick={() => p.onExpand(p.symbol)}>expand</button>
    </div>
  ),
}))

// ── api client ──
vi.mock('../api/client', () => ({
  marketDataApi: {
    catalog: vi.fn(), movers: vi.fn(), scanner: vi.fn(), screen: vi.fn(),
    bars: vi.fn(), clock: vi.fn(),
  },
  universeApi: { list: vi.fn() },
}))
import { marketDataApi, universeApi } from '../api/client'

const mdApi = marketDataApi as unknown as Record<string, ReturnType<typeof vi.fn>>
const uApi = universeApi as unknown as Record<string, ReturnType<typeof vi.fn>>

const catalogEnv = (symbols: string[]): CatalogEnvelope => ({
  account: 'account01', state: 'ok', as_of_ns: null, source: 'test', detail: null,
  feed: 'iex', latency: 'historical', discovery_source: null, notes: null,
  data: { items: symbols.map((s) => ({ symbol: s, name: `${s} Inc`, exchange: 'NASDAQ', asset_class: 'us_equity', tradable: true, fractionable: true, classification: ['stock'] })), next_cursor: null },
})
const moversEnv: MoversEnvelope = {
  account: 'account01', state: 'ok', as_of_ns: null, source: 'test', detail: null,
  feed: 'sip', latency: 'realtime', discovery_source: 'market_wide', notes: null,
  data: { category: 'gainers', items: [{ symbol: 'NVDA', name: 'Nvidia', price: 900, change_pct: 5, volume: 1000 }] },
}
const clockEnv: ClockEnvelope = {
  account: 'account01', state: 'ok', as_of_ns: null, source: 'test', detail: null,
  data: { is_open: true, session: 'regular', timestamp: null, next_open: null, next_close: null },
}
const barsEnv: BarsEnvelope = {
  account: 'account01', state: 'ok', as_of_ns: null, source: 'test', detail: null,
  feed: 'iex', latency: 'historical', discovery_source: null,
  data: { AAPL: { symbol: 'AAPL', timeframe: '1D', resolution: '1Day', adjusted: true, feed: 'iex', bars: [] } },
}

const AAPL: SymbolRef = { symbol: 'AAPL', asset_class: 'us_equity', canonical_id: null }

beforeEach(() => {
  vi.clearAllMocks()
  installResizeObserverMock()
  useUniverseDraft.setState({ symbols: {}, universeId: null, name: 'Untitled universe', dirty: false })
  useTradingUi.setState({ account: 'account01', tenantId: 't', sidebarCollapsed: false })
  mdApi.catalog.mockResolvedValue(catalogEnv(['AAPL', 'MSFT']))
  mdApi.movers.mockResolvedValue(moversEnv)
  mdApi.scanner.mockResolvedValue({ ...moversEnv, discovery_source: 'cengine_scanner', data: { items: [], ranked_at: null } })
  mdApi.screen.mockResolvedValue({ ...catalogEnv([]), data: { items: [], next_cursor: null, computed_windows: {} } })
  mdApi.bars.mockResolvedValue(barsEnv)
  mdApi.clock.mockResolvedValue(clockEnv)
  uApi.list.mockResolvedValue({ items: [], plan: 'free', max_universes: 1, max_symbols_per_universe: 30 })
})
afterEach(() => cleanup())

describe('MarketDataPage', () => {
  it('loads the catalog by default and renders cards', async () => {
    const { findByText } = render(<MarketDataPage />)
    await findByText('AAPL')
    expect(mdApi.catalog).toHaveBeenCalled()
  })

  it('switching discovery category routes to the right endpoint', async () => {
    const { findByText, getByRole } = render(<MarketDataPage />)
    await findByText('AAPL')
    fireEvent.click(getByRole('button', { name: 'Top gainers' }))
    await waitFor(() => expect(mdApi.movers).toHaveBeenCalledWith('gainers', expect.anything(), expect.anything()))
    fireEvent.click(getByRole('button', { name: 'Trending' }))
    await waitFor(() => expect(mdApi.scanner).toHaveBeenCalled())
  })

  it('routes through /screen once a metric filter is active', async () => {
    const { findByText, getByRole, getByLabelText } = render(<MarketDataPage />)
    await findByText('AAPL')
    fireEvent.click(getByRole('button', { name: /Filters/ }))
    fireEvent.change(getByLabelText('RSI min'), { target: { value: '30' } })
    await waitFor(() => expect(mdApi.screen).toHaveBeenCalled())
  })

  it('selection survives a category switch (never reset by screening ops)', async () => {
    useUniverseDraft.setState({ symbols: { 'us_equity:AAPL': AAPL }, universeId: null, name: 'Untitled universe', dirty: false })
    const { findByText, getByRole } = render(<MarketDataPage />)
    await findByText('AAPL')
    expect(useUniverseDraft.getState().has({ symbol: 'AAPL', asset_class: 'us_equity' })).toBe(true)
    fireEvent.click(getByRole('button', { name: 'Most active' }))
    await waitFor(() => expect(mdApi.movers).toHaveBeenCalled())
    // still selected after switching categories
    expect(useUniverseDraft.getState().has({ symbol: 'AAPL', asset_class: 'us_equity' })).toBe(true)
  })

  it('expanding a card opens the chart modal (never an order)', async () => {
    const { findByText, getAllByLabelText, getByRole } = render(<MarketDataPage />)
    await findByText('AAPL')
    fireEvent.click(getAllByLabelText('Expand AAPL chart')[0])
    await waitFor(() => expect(getByRole('dialog')).toBeTruthy())
    expect(getByRole('dialog').getAttribute('aria-label')).toContain('AAPL')
  })
})
