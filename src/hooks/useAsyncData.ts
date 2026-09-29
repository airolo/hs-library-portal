import { useCallback, useEffect, useRef, useState } from 'react'

const toMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

interface AsyncResult<T> {
  /** Identifies which request produced this data. */
  token: string
  data: T | null
  error: string | null
}

interface UseAsyncDataResult<T> {
  data: T | null
  loading: boolean
  error: string | null
  reload: () => void
}

/**
 * Loads data with explicit loading and error state.
 *
 * This replaces the hand-rolled mount effects across the pages, which set state
 * with no try/catch (so a network failure rendered "No records found."), had no
 * loading flag, and guarded only against unmount -- meaning a slow earlier
 * request could still overwrite a newer result.
 *
 * `key` is a primitive that changes whenever the fetcher's inputs change. The
 * fetcher itself is held in a ref, so it is always the latest closure without
 * needing to appear in the dependency array.
 *
 * `loading` is derived during render from whether the stored result belongs to
 * the current request, rather than set inside the effect body. Setting it in the
 * effect caused a cascading render on every key change.
 */
export const useAsyncData = <T,>(
  fetcher: () => Promise<T>,
  key: string,
  fallbackErrorMessage = 'Failed to load data.',
): UseAsyncDataResult<T> => {
  const [result, setResult] = useState<AsyncResult<T> | null>(null)
  const [reloadCount, setReloadCount] = useState(0)

  // reloadCount is part of the token so a manual refresh also shows as loading,
  // even though the query key is unchanged.
  const token = `${key}#${reloadCount}`

  const fetcherRef = useRef(fetcher)

  // Declared before the fetch effect on purpose: effects run in declaration
  // order, so the ref always holds the latest closure by the time a new token
  // triggers a fetch.
  useEffect(() => {
    fetcherRef.current = fetcher
  })

  // Monotonic request id: only the most recent request may commit state, which
  // discards both out-of-order responses and updates after unmount.
  const latestRequest = useRef(0)

  useEffect(() => {
    const requestId = latestRequest.current + 1
    latestRequest.current = requestId

    fetcherRef.current().then(
      (data) => {
        if (latestRequest.current !== requestId) return
        setResult({ token, data, error: null })
      },
      (cause: unknown) => {
        if (latestRequest.current !== requestId) return
        setResult({ token, data: null, error: toMessage(cause, fallbackErrorMessage) })
      },
    )
  }, [token, fallbackErrorMessage])

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  const matches = result?.token === token

  return {
    data: matches ? result.data : null,
    loading: !matches,
    error: matches ? result.error : null,
    reload,
  }
}
