// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StrategyLabLandingPage from './StrategyLabLandingPage'
import { universeApi } from '../../market-data/api/client'
import { TradingApiError } from '../../trading/api/client'
import type { UniverseHandoffV1 } from '../../market-data/api/types'

// Mock only the universe client — the component fetches the immutable snapshot through it.
vi.mock('../../market-data/api/client', () => ({
  universeApi: { handoff: vi.fn() },
}))

const handoffMock = vi.mocked(universeApi.handoff)

const SAMPLE: UniverseHandoffV1 = {
  contract_version: '1',
  universe_id: 'u-123',
  snapshot_version: 4,
  content_hash: 'abcdef0123456789abcdef',
  name: 'Momentum Leaders',
  symbols: [
    { symbol: 'AAPL', asset_class: 'us_equity', canonical_id: 'c-aapl' },
    { symbol: 'BTC/USD', asset_class: 'crypto', canonical_id: 'c-btc' },
  ],
  asset_class_distribution: { us_equity: 1, crypto: 1 },
  snapshot_created_at: '2026-12-13T10:00:00Z',
  tenant_id: 't-1',
  owner_id: 'o-1',
  data_availability: { price: 'available', market_cap: 'unavailable', sector: 'unavailable' },
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StrategyLabLandingPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  handoffMock.mockReset()
})
afterEach(cleanup)

describe('StrategyLabLandingPage', () => {
  it('renders name, version, symbols, distribution, and availability for a handoff', async () => {
    handoffMock.mockResolvedValue(SAMPLE)
    renderAt('/strategy-lab?universe=u-123&version=4')

    // Fetched the requested immutable snapshot by id + version.
    expect(handoffMock).toHaveBeenCalledWith('u-123', 4, expect.anything())

    // Name + version.
    expect(await screen.findByText('Momentum Leaders')).toBeTruthy()
    expect(screen.getAllByText(/snapshot v4|v4/).length).toBeGreaterThan(0)

    // Symbols table.
    expect(screen.getByText('AAPL')).toBeTruthy()
    expect(screen.getByText('BTC/USD')).toBeTruthy()

    // Short content hash shown (not the full string verbatim as the sole label).
    expect(screen.getByText(/abcdef012345/)).toBeTruthy()

    // Asset-class distribution.
    expect(screen.getByText('us_equity: 1')).toBeTruthy()
    expect(screen.getByText('crypto: 1')).toBeTruthy()

    // Data availability rendered honestly, including unavailable fundamentals.
    expect(screen.getByText('market_cap')).toBeTruthy()
    expect(screen.getAllByText('unavailable').length).toBeGreaterThanOrEqual(2)

    // Read-only / no-orders assurance.
    expect(screen.getByText(/never places an order/i)).toBeTruthy()
  })

  it('shows the empty invitation (link to Market Data) when no universe param is present', () => {
    renderAt('/strategy-lab')
    expect(handoffMock).not.toHaveBeenCalled()
    expect(screen.getByText(/Open a universe from Market Data/i)).toBeTruthy()
    const link = screen.getByRole('link', { name: /Market Data/i }) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/market-data')
  })

  it('shows an honest error when the snapshot fetch fails', async () => {
    handoffMock.mockRejectedValue(new TradingApiError(404, 'not_found', 'Universe not found'))
    renderAt('/strategy-lab?universe=missing')

    expect(await screen.findByText(/Couldn't load that universe/i)).toBeTruthy()
    expect(screen.getByText('Universe not found')).toBeTruthy()
    // Never fabricates a snapshot on failure.
    expect(screen.queryByText('Momentum Leaders')).toBeNull()
  })

  it('lists the downstream steps as a non-interactive, explicitly-unavailable roadmap', async () => {
    handoffMock.mockResolvedValue(SAMPLE)
    renderAt('/strategy-lab?universe=u-123&version=4')

    await screen.findByText('Momentum Leaders')

    const roadmap = screen.getByLabelText('Downstream workflow steps')
    const scoped = within(roadmap)

    // Every declared downstream step is present.
    for (const step of [
      'Strategy selection', 'Risk configuration', 'Historical backtesting',
      'ATLAS optimization', 'STRIX verification', 'Paper-trading promotion',
      'Authorized live execution',
    ]) {
      expect(scoped.getByText(step)).toBeTruthy()
    }

    // Each is explicitly labeled unavailable — not fabricated.
    expect(scoped.getAllByText(/Available in a later milestone/i).length).toBe(7)

    // Non-interactive: the roadmap contains no buttons or links to act on.
    expect(scoped.queryAllByRole('button').length).toBe(0)
    expect(scoped.queryAllByRole('link').length).toBe(0)
  })
})
