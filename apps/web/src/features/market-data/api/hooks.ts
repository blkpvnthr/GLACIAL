import { useEffect, useRef, useState } from 'react'

export { usePolling } from '../../trading/api/hooks'
export type { AsyncResult } from '../../trading/api/hooks'

/** Debounce a rapidly-changing value (e.g. the search box) — directive §9 debounced search. */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

/** Stable-ref callback so interval/observer closures always call the latest fn. */
export function useLatestRef<T>(value: T) {
  const ref = useRef(value)
  ref.current = value
  return ref
}
