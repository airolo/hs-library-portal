import { useEffect, useState } from 'react'

/**
 * Delays propagating a rapidly changing value. Every keystroke previously fired
 * a fresh query, so a slow response for an earlier term could land after a
 * newer one and render results that did not match what was typed.
 */
export const useDebouncedValue = <T,>(value: T, delayMs = 300) => {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}
