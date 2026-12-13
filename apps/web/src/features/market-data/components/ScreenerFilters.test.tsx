// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { ScreenerFilters } from './ScreenerFilters'

afterEach(() => cleanup())

describe('ScreenerFilters', () => {
  it('is collapsed by default and expands on toggle', () => {
    const { getByRole, queryByLabelText } = render(<ScreenerFilters value={{}} onChange={vi.fn()} />)
    expect(queryByLabelText('Price min')).toBeNull()
    fireEvent.click(getByRole('button', { name: /Filters/ }))
    expect(queryByLabelText('Price min')).toBeTruthy()
  })

  it('emits a fresh ScreenFilters when a numeric field changes', () => {
    const onChange = vi.fn()
    const { getByRole, getByLabelText } = render(<ScreenerFilters value={{}} onChange={onChange} />)
    fireEvent.click(getByRole('button', { name: /Filters/ }))
    fireEvent.change(getByLabelText('RSI min'), { target: { value: '30' } })
    expect(onChange).toHaveBeenLastCalledWith({ rsi_min: 30 })
    fireEvent.change(getByLabelText('Price min'), { target: { value: '5' } })
    expect(onChange).toHaveBeenLastCalledWith({ price_min: 5 })
  })

  it('parses tri-state and select controls honestly', () => {
    const onChange = vi.fn()
    const { getByRole, getByLabelText } = render(<ScreenerFilters value={{}} onChange={onChange} />)
    fireEvent.click(getByRole('button', { name: /Filters/ }))
    fireEvent.change(getByLabelText('Tradable'), { target: { value: 'true' } })
    expect(onChange).toHaveBeenLastCalledWith({ tradable: true })
    fireEvent.change(getByLabelText('Asset class'), { target: { value: 'crypto' } })
    expect(onChange).toHaveBeenLastCalledWith({ asset_class: 'crypto' })
  })

  it('shows market cap + sector as explicitly unavailable — never as inputs', () => {
    const { getByRole, getByTestId, queryByLabelText } = render(<ScreenerFilters value={{}} onChange={vi.fn()} />)
    fireEvent.click(getByRole('button', { name: /Filters/ }))
    expect(getByTestId('md-filter-unavail').textContent).toContain('unavailable — no fundamentals source')
    // no fabricated fundamental inputs exist
    expect(queryByLabelText('Market cap')).toBeNull()
    expect(queryByLabelText('Sector')).toBeNull()
  })

  it('surfaces an active-filter count and a clear control', () => {
    const onChange = vi.fn()
    const { getByRole } = render(<ScreenerFilters value={{ rsi_min: 30, price_max: 100 }} onChange={onChange} activeCount={2} />)
    fireEvent.click(getByRole('button', { name: /Clear all filters/ }))
    expect(onChange).toHaveBeenLastCalledWith({})
  })
})
