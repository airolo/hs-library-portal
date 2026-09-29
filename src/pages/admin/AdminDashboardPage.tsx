import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { StatCard } from '../../components/ui/StatCard'
import { useAsyncData } from '../../hooks/useAsyncData'
import {
  announcementService,
  feedbackService,
  profileService,
  requestService,
} from '../../services/libraryService'
import { formatDateTime, toLocalDateString } from '../../utils/format'
import type { Announcement, FeedbackReport, Profile, ResourceRequest } from '../../types/domain'
import {
  getFeedbackCategoryLabel,
  getRequestStatusLabel,
} from '../../utils/labels'

type RequestWithProfile = ResourceRequest & {
  profiles: { full_name: string; program: string | null } | null
}

type FeedbackWithProfile = FeedbackReport & {
  profiles: { full_name: string; program: string | null } | null
}

type ActivityItem = {
  id: string
  created_at: string
  title: string
  subtitle: string
}

interface DashboardData {
  students: Profile[]
  requests: RequestWithProfile[]
  feedback: FeedbackWithProfile[]
  announcements: Announcement[]
  warnings: string[]
}

export const AdminDashboardPage = () => {
  const { data, loading, error, reload } = useAsyncData<DashboardData>(
    async () => {
      // allSettled so one failing panel does not blank the other three. A single
      // rejection previously discarded every result and showed four zeroed cards.
      const [studentResult, requestResult, feedbackResult, announcementResult] =
        await Promise.allSettled([
          profileService.listRegisteredStudents(),
          requestService.listAll(),
          feedbackService.listAll(),
          announcementService.list(),
        ])

      const warnings: string[] = []
      const unwrap = <T,>(result: PromiseSettledResult<T>, label: string, fallback: T): T => {
        if (result.status === 'fulfilled') return result.value
        warnings.push(`${label} could not be loaded.`)
        return fallback
      }

      return {
        students: unwrap(studentResult, 'Registered students', []),
        requests: unwrap(requestResult, 'Suggestions', []),
        feedback: unwrap(feedbackResult, 'Feedback reports', []),
        announcements: unwrap(announcementResult, 'Announcements', []),
        warnings,
      }
    },
    'admin-dashboard',
    'The admin dashboard could not be loaded.',
  )

  const analytics = useMemo(() => {
    // Read inside the memo: `data?.x ?? []` in the dependency list would build a
    // new array on every render and defeat the memo.
    const students = data?.students ?? []
    const requests = data?.requests ?? []
    const feedback = data?.feedback ?? []
    const announcements = data?.announcements ?? []

    // Local calendar date, not UTC. `toISOString()` returned the UTC date, so for
    // a UTC+8 deployment every "today" counter read zero from midnight to 08:00.
    const now = new Date()
    const today = toLocalDateString(now)
    const sevenDaysAgo = new Date(now)
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
    const sevenDaysAgoIso = sevenDaysAgo.toISOString()

    const pendingRequests = requests.filter((item) => item.status === 'pending')
    const actionableFeedback = feedback.filter((item) => ['new', 'in_review'].includes(item.status))
    const recentAnnouncements = announcements.filter((item) => item.created_at >= sevenDaysAgoIso)

    const isToday = (value: string) => {
      const parsed = new Date(value)
      return !Number.isNaN(parsed.getTime()) && toLocalDateString(parsed) === today
    }

    const activity: ActivityItem[] = [
      ...requests.map((item) => ({
        id: `request-${item.id}`,
        created_at: item.created_at,
        title: `Suggestion: ${item.title}`,
        subtitle: `${item.profiles?.full_name || 'Student'} - ${getRequestStatusLabel(item.status)}`,
      })),
      ...feedback.map((item) => ({
        id: `feedback-${item.id}`,
        created_at: item.created_at,
        title: `Feedback: ${getFeedbackCategoryLabel(item.category)}`,
        subtitle: `${item.profiles?.full_name || 'Student'}`,
      })),
      ...students.map((item) => ({
        id: `student-${item.id}`,
        created_at: item.created_at,
        title: `New account: ${item.full_name}`,
        subtitle: `${item.program || 'Unspecified program'}${item.role === 'admin' ? ' (admin)' : ''}`,
      })),
      // Announcements were counted but never appeared in the activity feed.
      ...announcements.map((item) => ({
        id: `announcement-${item.id}`,
        created_at: item.created_at,
        title: `Announcement: ${item.title}`,
        subtitle: 'Published to all students',
      })),
    ]
      .sort((first, second) => new Date(second.created_at).getTime() - new Date(first.created_at).getTime())
      .slice(0, 8)

    return {
      registeredStudents: students.length,
      pendingRequests: pendingRequests.length,
      actionableFeedback: actionableFeedback.length,
      recentAnnouncements: recentAnnouncements.length,
      pendingToday: pendingRequests.filter((item) => isToday(item.created_at)).length,
      newFeedbackToday: feedback.filter((item) => isToday(item.created_at)).length,
      newRegistrationsToday: students.filter((item) => isToday(item.created_at)).length,
      latestActivity: activity,
    }
  }, [data])

  return (
    <div className="page-grid">
      <header>
        <h2>Admin Dashboard</h2>
        <p>Track daily operations for student accounts, requests, feedback, and announcements.</p>
      </header>

      {error ? (
        <div className="error-message" role="alert">
          <p>{error}</p>
          <button type="button" className="btn outline" onClick={reload}>
            Try again
          </button>
        </div>
      ) : null}

      {data?.warnings.length ? (
        <div className="warning-text" role="status">
          {data.warnings.join(' ')}
        </div>
      ) : null}

      <section className="stats-grid">
        <StatCard label="Registered Students" value={analytics.registeredStudents} loading={loading} />
        <StatCard label="Pending Requests" value={analytics.pendingRequests} loading={loading} />
        <StatCard
          label="Feedback Needing Action"
          value={analytics.actionableFeedback}
          loading={loading}
        />
        <StatCard
          label="Announcements (Last 7 Days)"
          value={analytics.recentAnnouncements}
          loading={loading}
        />
      </section>

      {analytics.pendingToday + analytics.newFeedbackToday + analytics.newRegistrationsToday > 0 ? (
        <p className="empty-state">
          Today so far: {analytics.pendingToday} pending request(s),{' '}
          {analytics.newFeedbackToday} feedback report(s),{' '}
          {analytics.newRegistrationsToday} new account(s).
        </p>
      ) : null}

      <Card title="Quick Actions">
        <div className="quick-links">
          <Link to="/admin/attendance">Registered Students</Link>
          <Link to="/admin/resources">Add Books/Journals</Link>
          <Link to="/admin/research">Thesis Management</Link>
          <Link to="/admin/requests">Suggestions Management</Link>
          <Link to="/admin/announcements">Announcements Management</Link>
          <Link to="/admin/feedback">Feedback Management</Link>
        </div>
      </Card>

      <Card title="Latest Activity">
        {loading ? (
          <p className="empty-state" aria-busy="true">
            Loading activity...
          </p>
        ) : analytics.latestActivity.length > 0 ? (
          <ul className="list latest-activity-list" aria-live="polite">
            {analytics.latestActivity.map((item) => (
              <li key={item.id}>
                <strong>{item.title}</strong>
                <p>{item.subtitle}</p>
                <small>{formatDateTime(item.created_at)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p>No recent activity yet.</p>
        )}
      </Card>
    </div>
  )
}
