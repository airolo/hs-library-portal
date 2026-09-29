export interface DataTableRow {
  /** Stable identity, so React does not remount rows on every sort or filter. */
  key: string
  cells: React.ReactNode[]
}

interface DataTableProps {
  columns: string[]
  rows: DataTableRow[]
  /** Names the table for screen readers. */
  caption?: string
  loading?: boolean
  error?: string | null
  emptyMessage?: string
}

export const DataTable = ({
  columns,
  rows,
  caption,
  loading = false,
  error = null,
  emptyMessage = 'No records found.',
}: DataTableProps) => {
  const showPlaceholder = loading || error !== null || rows.length === 0

  const placeholder = error
    ? error
    : loading
      ? 'Loading...'
      : emptyMessage

  return (
    <div className="table-wrap" aria-busy={loading}>
      <table className="table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {showPlaceholder ? (
            <tr>
              <td colSpan={columns.length} className={error ? 'table-placeholder error-text' : 'table-placeholder'}>
                {error ? <span role="alert">{error}</span> : placeholder}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, cellIndex) => (
                  <td key={columns[cellIndex] ?? cellIndex} data-label={columns[cellIndex] ?? ''}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
