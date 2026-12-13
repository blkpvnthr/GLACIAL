// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { DiscoveryTabs } from './DiscoveryTabs'

afterEach(() => cleanup())

describe('DiscoveryTabs', () => {
  it('renders every category and marks the active one pressed', () => {
    const { getByRole } = render(<DiscoveryTabs value="all" onChange={vi.fn()} />)
    expect(getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    expect(getByRole('button', { name: 'Top gainers' }).getAttribute('aria-pressed')).toBe('false')
    // a representative sample of the required categories exists
    for (const label of ['Top losers', 'Most active', 'Trending', 'High volatility', 'ETFs', 'Leveraged ETFs', 'Inverse ETFs', 'Crypto', 'Selected']) {
      expect(getByRole('button', { name: new RegExp(`^${label}`) })).toBeTruthy()
    }
  })

  it('emits the clicked category (controlled)', () => {
    const onChange = vi.fn()
    const { getByRole } = render(<DiscoveryTabs value="all" onChange={onChange} />)
    fireEvent.click(getByRole('button', { name: 'Most active' }))
    expect(onChange).toHaveBeenCalledWith('most_active')
    fireEvent.click(getByRole('button', { name: /^Selected/ }))
    expect(onChange).toHaveBeenCalledWith('selected')
  })

  it('shows the draft count badge on the Selected chip', () => {
    const { getByRole } = render(<DiscoveryTabs value="selected" onChange={vi.fn()} selectedCount={3} />)
    expect(getByRole('button', { name: /^Selected/ }).textContent).toContain('3')
  })
})
