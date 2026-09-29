import { useCallback, useEffect, useRef, useState } from 'react'

const TOAST_DURATION_MS = 4000

/**
 * Extracted from AddResourcesPage and ResearchManagementPage, where the same
 * showToast/clearToastTimer pair was duplicated verbatim.
 */
export const useToast = (durationMs = TOAST_DURATION_MS) => {
  const [message, setMessage] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)

  const clearToast = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const showToast = useCallback(
    (text: string) => {
      clearToast()
      setMessage(text)
      timerRef.current = window.setTimeout(() => {
        setMessage(null)
        timerRef.current = null
      }, durationMs)
    },
    [clearToast, durationMs],
  )

  // Without this the timer is never cleared if the component unmounts mid-toast.
  useEffect(() => clearToast, [clearToast])

  return { toastMessage: message, showToast, clearToast }
}
