// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { TradingViewAttribution } from './TradingViewAttribution'

afterEach(cleanup)

describe('TradingViewAttribution', () => {
  it('renders a visible, clickable link to TradingView (license requirement)', () => {
    const { getByRole } = render(<TradingViewAttribution />)
    const link = getByRole('link') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('https://www.tradingview.com/')
    expect(link.textContent).toMatch(/TradingView/i)
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('supports a custom label while still attributing TradingView', () => {
    const { getByRole } = render(<TradingViewAttribution label="Powered by TradingView" />)
    expect(getByRole('link').textContent).toBe('Powered by TradingView')
  })
})
