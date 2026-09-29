import { Modal } from './Modal'

interface ConfirmDeleteModalProps {
  isOpen: boolean
  title: string
  /** Rendered as: "Are you sure you want to delete <strong>{subject}</strong>?" */
  subject: string
  confirmLabel?: string
  isLoading?: boolean
  /** Optional extra warning, e.g. about cascading deletes. */
  warning?: string
  error?: string | null
  onConfirm: () => void
  onClose: () => void
}

/**
 * Replaces five near-identical confirm-delete modals that were copied across
 * the admin pages.
 */
export const ConfirmDeleteModal = ({
  isOpen,
  title,
  subject,
  confirmLabel = 'Delete',
  isLoading = false,
  warning,
  error,
  onConfirm,
  onClose,
}: ConfirmDeleteModalProps) => (
  <Modal
    isOpen={isOpen}
    title={title}
    onClose={onClose}
    closeIsDisabled={isLoading}
    footer={
      <button
        type="button"
        className="btn danger"
        onClick={onConfirm}
        disabled={isLoading}
      >
        {isLoading ? 'Deleting...' : confirmLabel}
      </button>
    }
  >
    {error ? (
      <p className="error-text" role="alert">
        {error}
      </p>
    ) : null}
    <p>
      Are you sure you want to delete <strong>{subject}</strong>? This cannot be undone.
    </p>
    {warning ? <p className="warning-text">{warning}</p> : null}
  </Modal>
)
