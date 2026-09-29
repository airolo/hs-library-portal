type ActionIcon = 'edit' | 'delete' | 'approve' | 'reject'

type ActionIconButtonProps = {
  icon: ActionIcon
  /**
   * Accessible name. Because these buttons repeat down a table, callers should
   * include the record identity, e.g. `Edit ${item.title}`, otherwise a screen
   * reader announces a column of identical "Edit, Edit, Edit".
   */
  label: string
  onClick: () => void
  variant?: 'primary' | 'outline' | 'danger'
  disabled?: boolean
}

/**
 * Keyed by ActionIcon so an unhandled icon is a compile error rather than
 * silently rendering the catch-all cross. 'reject' previously had no branch and
 * fell through to the delete glyph.
 */
const ICON_PATHS: Record<ActionIcon, string[]> = {
  edit: [
    'M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25z',
    'M14.06 4.94l3.75 3.75 1.65-1.65a1 1 0 0 0 0-1.42l-2.33-2.33a1 1 0 0 0-1.42 0l-1.65 1.65z',
  ],
  delete: ['M6 7h12l-1 14H7L6 7z', 'M9 4h6l1 2H8l1-2z'],
  approve: [
    'M20.29 5.71a1 1 0 0 0-1.42 0L9 15.59l-3.88-3.88a1 1 0 1 0-1.41 1.41l4.59 4.59a1 1 0 0 0 1.41 0l10.58-10.58a1 1 0 0 0 0-1.42z',
  ],
  reject: ['M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'],
}

export const ActionIconButton = ({
  icon,
  label,
  onClick,
  variant = 'primary',
  disabled = false,
}: ActionIconButtonProps) => (
  <button
    type="button"
    className={`icon-btn ${variant}`}
    onClick={onClick}
    title={label}
    aria-label={label}
    disabled={disabled}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICON_PATHS[icon].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  </button>
)
