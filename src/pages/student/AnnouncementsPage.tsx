import { Card } from '../../components/ui/Card'
import { useAsyncData } from '../../hooks/useAsyncData'
import { announcementService } from '../../services/libraryService'
import { formatDate } from '../../utils/format'

export const AnnouncementsPage = () => {
  // Previously a failed request was unhandled, so the page confidently rendered
  // "No announcements available yet." instead of surfacing the error.
  const { data, loading, error, reload } = useAsyncData(
    () => announcementService.list(),
    'all',
    'Announcements could not be loaded.',
  )

  const announcements = data ?? []

  return (
    <div className="page-grid">
      <header>
        <h2>Announcements and Events</h2>
        <p>Stay informed about library advisories, activities, and schedules.</p>
      </header>

      <Card title="All Announcements and Events">
        {error ? (
          <div className="error-message" role="alert">
            <p>{error}</p>
            <button type="button" className="btn outline" onClick={reload}>
              Try again
            </button>
          </div>
        ) : loading ? (
          <p className="empty-state" aria-busy="true">
            Loading announcements...
          </p>
        ) : announcements.length > 0 ? (
          <ul className="list announcements-list">
            {announcements.map((item) => (
              <li key={item.id} className="announcement-item">
                <div className="announcement-meta">{formatDate(item.event_date || item.created_at)}</div>
                <strong className="announcement-title">{item.title}</strong>
                <p className="announcement-content">{item.content}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="announcements-empty-state">No announcements available yet.</p>
        )}
      </Card>
    </div>
  )
}
