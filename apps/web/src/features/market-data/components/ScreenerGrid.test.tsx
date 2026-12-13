// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { ScreenerGrid, type GridItem } from './ScreenerGrid'
import type { Bar } from '../api/types'

// Stub SecurityCard so the grid test is isolated from lightweight-charts: the stub records
// whether it was handed bars (our proxy for "a chart instance would mount").
vi.mock('./SecurityCard', () => ({
  SecurityCard: (p: { symbol: string; bars: Bar[] | null; onExpand: (s: string) => void }) => (
    <div data-symbol={p.symbol} data-bars={p.bars ? 'yes' : 'none'}>
      <span>{p.symbol}</span>
      <button aria-label={`Expand ${p.symbol} chart`} onClick={() => p.onExpand(p.symbol)}>expand</button>
    </div>
  ),
}))

// Recording IntersectionObserver mock — tests drive intersection manually.
class MockIO {
  static instances: MockIO[] = []
  cb: IntersectionObserverCallback
  elements = new Set<Element>()
  constructor(cb: IntersectionObserverCallback) { this.cb = cb; MockIO.instances.push(this) }
  observe(el: Element) { this.elements.add(el) }
  unobserve(el: Element) { this.elements.delete(el) }
  disconnect() { this.elements.clear() }
  takeRecords() { return [] }
  trigger() {
    const entries = Array.from(this.elements).map((target) => ({ target, isIntersecting: true } as IntersectionObserverEntry))
    this.cb(entries, this as unknown as IntersectionObserver)
  }
  static triggerAll() { MockIO.instances.forEach((i) => i.trigger()) }
  static reset() { MockIO.instances = [] }
}

const BAR: Bar = { t: '2021-01-01T00:00:00Z', o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }
const ITEMS: GridItem[] = [
  { symbol: 'AAPL', assetClass: 'us_equity' },
  { symbol: 'MSFT', assetClass: 'us_equity' },
]
const barsBySymbol = { AAPL: [BAR], MSFT: [BAR] }

beforeEach(() => {
  MockIO.reset()
  vi.stubGlobal('IntersectionObserver', MockIO as unknown as typeof IntersectionObserver)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('ScreenerGrid', () => {
  it('renders a card per row', () => {
    const { getByText } = render(
      <ScreenerGrid items={ITEMS} chartType="area" barsBySymbol={barsBySymbol} barsLoading={false} sessionOpen onExpand={vi.fn()} />,
    )
    expect(getByText('AAPL')).toBeTruthy()
    expect(getByText('MSFT')).toBeTruthy()
  })

  it('lazy-mounts charts only once cards intersect the viewport', async () => {
    const onVisibleChange = vi.fn()
    const { container } = render(
      <ScreenerGrid items={ITEMS} chartType="area" barsBySymbol={barsBySymbol} barsLoading={false} sessionOpen onExpand={vi.fn()} onVisibleChange={onVisibleChange} />,
    )
    // Before intersection: cards exist but received NO bars (no chart instance).
    expect(container.querySelector('[data-symbol="AAPL"]')?.getAttribute('data-bars')).toBe('none')
    expect(container.querySelector('[data-symbol="MSFT"]')?.getAttribute('data-bars')).toBe('none')

    // Simulate the cards scrolling into view.
    act(() => MockIO.triggerAll())

    await waitFor(() => {
      expect(container.querySelector('[data-symbol="AAPL"]')?.getAttribute('data-bars')).toBe('yes')
    })
    expect(container.querySelector('[data-symbol="MSFT"]')?.getAttribute('data-bars')).toBe('yes')
    // the visible symbols are reported up so the page can batch their bars
    await waitFor(() => expect(onVisibleChange).toHaveBeenCalledWith(['AAPL', 'MSFT']))
  })

  it('renders honest loading, empty, and error states', () => {
    const { rerender, getByText, container, getByRole } = render(
      <ScreenerGrid items={[]} chartType="area" barsBySymbol={{}} barsLoading={false} sessionOpen onExpand={vi.fn()} loading />,
    )
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()

    rerender(<ScreenerGrid items={[]} chartType="area" barsBySymbol={{}} barsLoading={false} sessionOpen onExpand={vi.fn()} emptyMessage="Nothing here" />)
    expect(getByText('Nothing here')).toBeTruthy()

    rerender(<ScreenerGrid items={[]} chartType="area" barsBySymbol={{}} barsLoading={false} sessionOpen onExpand={vi.fn()} error="boom" />)
    expect(getByRole('alert').textContent).toBe('boom')
  })

  it('expands a card without mutating selection', () => {
    const onExpand = vi.fn()
    const { getByLabelText } = render(
      <ScreenerGrid items={ITEMS} chartType="area" barsBySymbol={barsBySymbol} barsLoading={false} sessionOpen onExpand={onExpand} />,
    )
    fireEvent.click(getByLabelText('Expand AAPL chart'))
    expect(onExpand).toHaveBeenCalledWith('AAPL')
  })

  it('drives server-side sort from the sort control', () => {
    const onSortChange = vi.fn()
    const { getByLabelText } = render(
      <ScreenerGrid
        items={ITEMS} chartType="area" barsBySymbol={barsBySymbol} barsLoading={false} sessionOpen onExpand={vi.fn()}
        sort="change_pct" descending sortOptions={[{ value: 'change_pct', label: '% change' }, { value: 'price', label: 'Price' }]}
        onSortChange={onSortChange}
      />,
    )
    fireEvent.change(getByLabelText('Sort by'), { target: { value: 'price' } })
    expect(onSortChange).toHaveBeenCalledWith('price', true)
    fireEvent.click(getByLabelText(/Sort descending/))
    expect(onSortChange).toHaveBeenCalledWith('change_pct', false)
  })
})
