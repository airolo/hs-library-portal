interface StatCardProps {
  label: string
  value: string | number
  /** True while the real figure has not loaded yet. */
  loading?: boolean
}

/**
 * The value is a <p>, not a heading. It used to render as <h2>, which promoted
 * a statistic above the card title and inverted the document outline.
 */
export const StatCard = ({ label, value, loading = false }: StatCardProps) => (
  <div className="card stat-card">
    <p className="stat-label">{label}</p>
    <p className="stat-value" aria-busy={loading}>
      {loading ? '--' : value}
    </p>
  </div>
)
