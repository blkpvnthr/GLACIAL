// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { SearchBar } from './SearchBar'
import { useDebouncedValue } from '../api/hooks'

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('SearchBar', () => {
  it('reflects keystrokes immediately (controlled) and clears', () => {
    const onChange = vi.fn()
    const { getByLabelText, rerender } = render(<SearchBar value="" onChange={onChange} />)
    const input = getByLabelText('Search securities catalog') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'AAP' } })
    expect(onChange).toHaveBeenLastCalledWith('AAP')
    // clear button appears only when there is a value and emits ''
    rerender(<SearchBar value="AAP" onChange={onChange} />)
    fireEvent.click(getByLabelText('Clear search'))
    expect(onChange).toHaveBeenLastCalledWith('')
  })

  it('debounces the raw value by 300 ms (page-side useDebouncedValue)', () => {
    vi.useFakeTimers()
    function Harness() {
      const [v, setV] = useState('')
      const debounced = useDebouncedValue(v, 300)
      return (
        <>
          <SearchBar value={v} onChange={setV} />
          <span data-testid="debounced">{debounced}</span>
        </>
      )
    }
    const { getByLabelText, getByTestId } = render(<Harness />)
    const input = getByLabelText('Search securities catalog')
    fireEvent.change(input, { target: { value: 'TSLA' } })
    // raw value is immediate; the debounced value has not caught up yet
    expect((input as HTMLInputElement).value).toBe('TSLA')
    expect(getByTestId('debounced').textContent).toBe('')
    act(() => { vi.advanceTimersByTime(299) })
    expect(getByTestId('debounced').textContent).toBe('')
    act(() => { vi.advanceTimersByTime(1) })
    expect(getByTestId('debounced').textContent).toBe('TSLA')
  })
})
