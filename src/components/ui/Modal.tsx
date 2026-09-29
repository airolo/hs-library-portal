import { useCallback, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import './Modal.css'

interface ModalProps {
  isOpen: boolean
  title: string
  children: React.ReactNode
  onClose: () => void
  footer?: React.ReactNode
  /**
   * When provided the footer renders its own submit button wired to the form
   * inside `children`. This replaces DOM traversal from the footer button into a
   * sibling form via `.closest('.modal-content')`, which silently breaks if the
   * class name ever changes.
   */
  submitLabel?: string
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void
  submitIsLoading?: boolean
  submitIsDisabled?: boolean
  closeIsDisabled?: boolean
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export const Modal = ({
  isOpen,
  title,
  children,
  onClose,
  footer,
  submitLabel,
  onSubmit,
  submitIsLoading = false,
  submitIsDisabled = false,
  closeIsDisabled = false,
}: ModalProps) => {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)
  const titleId = useId()

  const focusableElements = useCallback(
    () =>
      Array.from(
        contentRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [],
      ).filter((element) => element.offsetParent !== null),
    [],
  )

  useEffect(() => {
    if (!isOpen) return

    previouslyFocused.current = document.activeElement as HTMLElement | null

    // Move focus into the dialog so keyboard users are not left on the page behind it.
    const [first] = focusableElements()
    ;(first ?? contentRef.current)?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeIsDisabled) {
        event.stopPropagation()
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const elements = focusableElements()
      if (elements.length === 0) {
        event.preventDefault()
        return
      }

      const first = elements[0]
      const last = elements[elements.length - 1]
      const active = document.activeElement

      if (event.shiftKey && (active === first || active === contentRef.current)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      document.body.style.overflow = previousOverflow
      previouslyFocused.current?.focus?.()
    }
  }, [closeIsDisabled, focusableElements, isOpen, onClose])

  if (!isOpen) return null

  const formId = `${titleId}-form`

  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        // Only a click that both starts and ends on the overlay dismisses, so a
        // text selection dragged out of the dialog does not close it.
        if (event.target === event.currentTarget && !closeIsDisabled) {
          onClose()
        }
      }}
    >
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={contentRef}
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={closeIsDisabled}
            aria-label="Close dialog"
          >
            &times;
          </button>
        </div>

        {/*
          Wrapping children in a form lets the footer submit them, so callers no
          longer have to reach into the DOM to find the form. The <form> is only
          added when the caller supplied onSubmit.
        */}
        {onSubmit ? (
          <form id={formId} onSubmit={onSubmit} className="modal-form">
            <div className="modal-body">{children}</div>
            <div className="modal-footer">
              {footer}
              <button
                type="button"
                className="btn outline"
                onClick={onClose}
                disabled={closeIsDisabled}
              >
                Cancel
              </button>
              <button type="submit" className="btn" disabled={submitIsDisabled || submitIsLoading}>
                {submitIsLoading ? 'Saving...' : submitLabel}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
