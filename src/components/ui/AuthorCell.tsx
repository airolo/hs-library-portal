interface AuthorCellProps {
  author: string
  /** Renders each author on its own line instead of inline. */
  stacked?: boolean
}

/**
 * Renders an author string, splitting multi-author lists on commas when present
 * and falling back to whitespace-separated surnames.
 *
 * This replaced two near-identical implementations that disagreed on the split
 * character and on the truncation threshold.
 */
export const AuthorCell = ({ author, stacked = false }: AuthorCellProps) => {
  const trimmed = author.trim()

  if (!trimmed) {
    return <span>-</span>
  }

  const parts = trimmed.includes(',')
    ? trimmed.split(',').map((part) => part.trim()).filter(Boolean)
    : trimmed.split(/\s+/).filter(Boolean)

  const isLong = parts.length > (stacked ? 2 : 3)

  if (!stacked && !isLong) {
    return <span>{trimmed}</span>
  }

  return (
    <span className="author-cell">
      {parts.map((part, index) => (
        <span key={part} className="author-cell-line">
          {part}
          {stacked || index < parts.length - 1 ? <br /> : null}
        </span>
      ))}
    </span>
  )
}
