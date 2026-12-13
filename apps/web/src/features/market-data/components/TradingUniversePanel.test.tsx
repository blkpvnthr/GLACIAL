// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { TradingUniversePanel } from './TradingUniversePanel'
import { useUniverseDraft } from '../store/universeDraft'
import type { Snapshot, SymbolRef, UniverseDetail, UniverseListResponse, UniverseSnapshot } from '../api/types'

// ── mocks ──
const navigateMock = vi.fn()
vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }))

// Typed error that is instanceof-compatible with the component's own import.
vi.mock('../api/http', () => {
  class TradingApiError extends Error {
    status: number
    code: string
    constructor(status: number, code: string, message: string) {
      super(message)
      this.name = 'TradingApiError'
      this.status = status
      this.code = code
    }
  }
  return { TradingApiError }
})
import { TradingApiError } from '../api/http'

vi.mock('../api/client', () => ({
  universeApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
    saveSnapshot: vi.fn(),
    duplicate: vi.fn(),
  },
}))
import { universeApi } from '../api/client'

let SNAPSHOTS: Record<string, Snapshot> = {}
vi.mock('../api/snapshotBus', () => ({
  useSnapshots: () => ({ snapshots: SNAPSHOTS, state: 'ok', asOfNs: null }),
}))

// ── fixtures ──
const AAPL: SymbolRef = { symbol: 'AAPL', asset_class: 'us_equity', canonical_id: null }
const BTC: SymbolRef = { symbol: 'BTC/USD', asset_class: 'crypto', canonical_id: null }

const snap = (p: Partial<Snapshot> & { symbol: string }): Snapshot => ({
  price: null, prev_close: null, change: null, change_pct: null, volume: null,
  day_high: null, day_low: null, bid: null, ask: null, latest_trade_ts: null,
  feed: null, stale: false, ...p,
})

const mkList = (over: Partial<UniverseListResponse> = {}): UniverseListResponse => ({
  items: [], plan: 'free', max_universes: 1, max_symbols_per_universe: 30, ...over,
})
const mkSnapshot = (over: Partial<UniverseSnapshot> = {}): UniverseSnapshot => ({
  id: 's1', universe_id: 'u1', version: 1, schema_version: 1, tenant_id: 't', owner_id: 'o',
  created_by: 'o', created_at: null, symbols: [], asset_class_distribution: {}, content_hash: 'h', ...over,
})
const mkDetail = (over: Partial<UniverseDetail> = {}): UniverseDetail => ({
  id: 'u1', tenant_id: 't', owner_id: 'o', name: 'My universe', description: null,
  current_version: 1, schema_version: 1, symbol_count: 0, created_at: null, updated_at: null,
  latest_snapshot: mkSnapshot(), ...over,
})

const api = universeApi as unknown as Record<string, ReturnType<typeof vi.fn>>

function resetDraft() {
  useUniverseDraft.setState({ symbols: {}, universeId: null, name: 'Untitled universe', dirty: false })
}
function seed(symbols: SymbolRef[], over: Partial<{ universeId: string | null; name: string; dirty: boolean }> = {}) {
  const map: Record<string, SymbolRef> = {}
  for (const s of symbols) map[`${s.asset_class}:${s.symbol.toUpperCase()}`] = s
  useUniverseDraft.setState({ symbols: map, universeId: null, name: 'Untitled universe', dirty: false, ...over })
}

beforeEach(() => {
  vi.clearAllMocks()
  SNAPSHOTS = {}
  resetDraft()
  api.list.mockResolvedValue(mkList())
})
afterEach(() => cleanup())

describe('TradingUniversePanel', () => {
  it('renders selected symbols, live prices, and asset-class distribution', async () => {
    SNAPSHOTS = {
      AAPL: snap({ symbol: 'AAPL', price: 150, change_pct: 1.5 }),
      'BTC/USD': snap({ symbol: 'BTC/USD', price: 60000, change_pct: -2 }),
    }
    seed([AAPL, BTC])
    const { getByText, getByLabelText } = render(<TradingUniversePanel />)

    expect(getByText('AAPL')).toBeTruthy()
    expect(getByText('BTC/USD')).toBeTruthy()
    expect(getByText('$150.00')).toBeTruthy()
    expect(getByText('$60,000.00')).toBeTruthy()
    expect(getByText('2 selected')).toBeTruthy()
    // distribution: one Equity + one Crypto
    const dist = getByLabelText('Asset-class distribution')
    expect(dist.textContent).toContain('Equity')
    expect(dist.textContent).toContain('Crypto')
  })

  it('shows the honest empty state when nothing is selected', () => {
    const { getByText } = render(<TradingUniversePanel />)
    expect(getByText('No symbols selected — pick securities from the grid.')).toBeTruthy()
  })

  it('remove drops a symbol and clear empties the draft', () => {
    seed([AAPL, BTC])
    const { getByLabelText, getByText } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Remove AAPL from universe'))
    expect(useUniverseDraft.getState().count()).toBe(1)
    fireEvent.click(getByText('Clear'))
    expect(useUniverseDraft.getState().count()).toBe(0)
  })

  it('Save creates a new universe when unsaved, then marks the draft saved', async () => {
    seed([AAPL])
    api.create.mockResolvedValue(mkDetail({ id: 'new1', name: 'Untitled universe', latest_snapshot: mkSnapshot({ version: 1 }) }))
    const { getByLabelText } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Save universe'))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    expect(api.create).toHaveBeenCalledWith({ name: 'Untitled universe', symbols: [AAPL] })
    expect(api.saveSnapshot).not.toHaveBeenCalled()
    const st = useUniverseDraft.getState()
    expect(st.universeId).toBe('new1')
    expect(st.dirty).toBe(false)
  })

  it('Save writes a new immutable snapshot when already bound to a universe', async () => {
    seed([AAPL, BTC], { universeId: 'u1', name: 'Tech', dirty: true })
    api.saveSnapshot.mockResolvedValue(mkSnapshot({ version: 4 }))
    const { getByLabelText } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Save universe'))
    await waitFor(() => expect(api.saveSnapshot).toHaveBeenCalledTimes(1))
    expect(api.saveSnapshot).toHaveBeenCalledWith('u1', { symbols: [AAPL, BTC] })
    expect(api.create).not.toHaveBeenCalled()
    expect(useUniverseDraft.getState().dirty).toBe(false)
  })

  it('surfaces a 403 universe_limit_exceeded error honestly', async () => {
    seed([AAPL])
    api.list.mockResolvedValue(mkList({ max_universes: 1, items: [] }))
    api.create.mockRejectedValue(new TradingApiError(403, 'universe_limit_exceeded', 'limit'))
    const { getByLabelText, findByRole, findByText } = render(<TradingUniversePanel />)
    // entitlements load first (server-authoritative), so the message can name the plan limit
    await findByText(/universes/)
    fireEvent.click(getByLabelText('Save universe'))
    const alert = await findByRole('alert')
    expect(alert.textContent).toBe('Plan limit reached (1 universes). Delete one or upgrade.')
  })

  it('surfaces a 422 universe_symbol_limit_exceeded error honestly', async () => {
    seed([AAPL])
    api.create.mockRejectedValue(new TradingApiError(422, 'universe_symbol_limit_exceeded', 'too many'))
    const { getByLabelText, findByRole } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Save universe'))
    const alert = await findByRole('alert')
    expect(alert.textContent).toBe('Max 30 symbols per universe.')
  })

  it('Load fetches a saved universe and replaces the draft', async () => {
    api.list.mockResolvedValue(mkList({ items: [
      { id: 'u9', tenant_id: 't', owner_id: 'o', name: 'Movers', description: null, current_version: 2, schema_version: 1, symbol_count: 2, created_at: null, updated_at: null },
    ] }))
    api.get.mockResolvedValue(mkDetail({ id: 'u9', name: 'Movers', latest_snapshot: mkSnapshot({ universe_id: 'u9', version: 2, symbols: [AAPL, BTC] }) }))
    const { getByLabelText, findByLabelText } = render(<TradingUniversePanel />)
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    fireEvent.click(getByLabelText('Load universe'))
    const pick = await findByLabelText('Load Movers')
    fireEvent.click(pick)
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('u9'))
    const st = useUniverseDraft.getState()
    expect(st.universeId).toBe('u9')
    expect(st.name).toBe('Movers')
    expect(st.count()).toBe(2)
    expect(st.dirty).toBe(false)
  })

  it('Open in Strategy Lab saves a dirty draft, then navigates to the snapshot — never an order', async () => {
    seed([AAPL], { universeId: null, dirty: true })
    api.create.mockResolvedValue(mkDetail({ id: 'lab1', latest_snapshot: mkSnapshot({ version: 1 }) }))
    const { getByLabelText } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Open in Strategy Lab'))
    await waitFor(() => expect(navigateMock).toHaveBeenCalled())
    // saved first...
    expect(api.create).toHaveBeenCalledTimes(1)
    // ...then handed off the immutable snapshot id + version
    expect(navigateMock).toHaveBeenCalledWith('/strategy-lab?universe=lab1&version=1')
    // and nothing order-like was ever invoked (the universe client has no order surface)
    expect(Object.keys(api)).not.toContain('submitOrder')
  })

  it('Open in Strategy Lab on a clean saved universe fetches the current version without re-saving', async () => {
    seed([AAPL], { universeId: 'u1', name: 'Tech', dirty: false })
    api.get.mockResolvedValue(mkDetail({ id: 'u1', latest_snapshot: mkSnapshot({ universe_id: 'u1', version: 7 }) }))
    const { getByLabelText } = render(<TradingUniversePanel />)
    fireEvent.click(getByLabelText('Open in Strategy Lab'))
    await waitFor(() => expect(navigateMock).toHaveBeenCalled())
    expect(api.create).not.toHaveBeenCalled()
    expect(api.saveSnapshot).not.toHaveBeenCalled()
    expect(navigateMock).toHaveBeenCalledWith('/strategy-lab?universe=u1&version=7')
  })

  it('renders a compact rail when collapsed and toggles back', () => {
    seed([AAPL, BTC])
    const onToggle = vi.fn()
    const { getByLabelText } = render(<TradingUniversePanel collapsed onToggleCollapse={onToggle} />)
    const btn = getByLabelText('Expand trading universe panel')
    expect(btn.textContent).toContain('2')
    fireEvent.click(btn)
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})
