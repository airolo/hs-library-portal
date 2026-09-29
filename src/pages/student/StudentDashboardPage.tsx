import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { StatCard } from '../../components/ui/StatCard'
import { useAuth } from '../../hooks/useAuth'
import { useAsyncData } from '../../hooks/useAsyncData'
import {
  announcementService,
  feedbackService,
  requestService,
} from '../../services/libraryService'
import type { Announcement, FeedbackReport, ResourceRequest } from '../../types/domain'
import { formatDateTime } from '../../utils/format'
import {
  getFeedbackCategoryLabel,
  getFeedbackStatusBadgeClass,
  getFeedbackStatusLabel,
  getRequestStatusBadgeClass,
  getRequestStatusLabel,
} from '../../utils/labels'
import './ActivitySummary.css'

const SEVEN_DAYS_IN_MS = 7 * 24 * 60 * 60 * 1000

const truncateText = (value: string, maxLength = 140) =>
  value.length <= maxLength ? value : `${value.slice(0, maxLength)}...`

const readDismissed = (storageKey: string) => {
  try {
    const saved = window.localStorage.getItem(storageKey)
    const parsed = saved ? (JSON.parse(saved) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

interface DashboardData {
  announcements: Announcement[]
  requestCount: number
  feedbackCount: number
  requestNotifications: ResourceRequest[]
  feedbackNotifications: FeedbackReport[]
  /** Non-fatal failures, so one bad panel does not blank the whole dashboard. */
  warnings: string[]
}

export const StudentDashboardPage = () => {
  const { user } = useAuth()
  const userId = user?.id ?? 'anonymous'

  // Dismissals are stored per account. A single shared key meant that on a
  // shared or kiosk browser one student's dismissal silently suppressed another
  // student's notifications, because the stored ids are Supabase UUIDs.
  const requestDismissKey = `dismissedRequestNotificationIds:${userId}`
  const feedbackDismissKey = `dismissedFeedbackNotificationIds:${userId}`

  const [dismissedRequestIds, setDismissedRequestIds] = useState<string[]>(() =>
    readDismissed(requestDismissKey),
  )
  const [dismissedFeedbackIds, setDismissedFeedbackIds] = useState<string[]>(() =>
    readDismissed(feedbackDismissKey),
  )

  const { data, loading, error, reload } = useAsyncData<DashboardData>(
    async () => {
      // allSettled instead of all: previously a single rejected request
      // discarded every result, leaving every panel silently empty.
      const [announcementResult, requestCountResult, feedbackCountResult, requestsResult, feedbackResult] =
        await Promise.allSettled([
          announcementService.listRecent(10),
          requestService.countForCurrentUser(),
          feedbackService.countForCurrentUser(),
          requestService.listForCurrentUser(),
          feedbackService.listForCurrentUser(),
        ])

      const warnings: string[] = []
      const unwrap = <T,>(result: PromiseSettledResult<T>, label: string, fallback: T): T => {
        if (result.status === 'fulfilled') return result.value
        warnings.push(`${label} could not be loaded.`)
        return fallback
      }

      const cutoff = Date.now() - SEVEN_DAYS_IN_MS
      const announcements = unwrap(announcementResult, 'Announcements', []).filter(
        (item) => {
          const created = new Date(item.created_at).getTime()
          return !Number.isNaN(created) && cutoff <= created
        },
      )

      const requests = unwrap(requestsResult, 'Suggestions', [])
      const feedback = unwrap(feedbackResult, 'Feedback reports', [])

      return {
        announcements,
        requestCount: unwrap(requestCountResult, 'Suggestion count', 0),
        feedbackCount: unwrap(feedbackCountResult, 'Feedback count', 0),
        requestNotifications: requests
          .filter((item) => item.status === 'approved' || item.status === 'rejected')
          .slice(0, 5),
        feedbackNotifications: feedback
          .filter((item) => Boolean(item.admin_response?.trim()))
          .slice(0, 5),
        warnings,
      }
    },
    `student-dashboard|${userId}`,
    'Your dashboard could not be loaded.',
  )

  useEffect(() => {
    window.localStorage.setItem(requestDismissKey, JSON.stringify(dismissedRequestIds))
  }, [dismissedRequestIds, requestDismissKey])

  useEffect(() => {
    window.localStorage.setItem(feedbackDismissKey, JSON.stringify(dismissedFeedbackIds))
  }, [dismissedFeedbackIds, feedbackDismissKey])

  const dismissRequest = useCallback((id: string) => {
    setDismissedRequestIds((current) => (current.includes(id) ? current : [...current, id]))
  }, [])

  const dismissFeedback = useCallback((id: string) => {
    setDismissedFeedbackIds((current) => (current.includes(id) ? current : [...current, id]))
  }, [])

  const visibleRequestNotifications = useMemo(
    () => (data?.requestNotifications ?? []).filter((item) => !dismissedRequestIds.includes(item.id)),
    [data?.requestNotifications, dismissedRequestIds],
  )

  const visibleFeedbackNotifications = useMemo(
    () => (data?.feedbackNotifications ?? []).filter((item) => !dismissedFeedbackIds.includes(item.id)),
    [data?.feedbackNotifications, dismissedFeedbackIds],
  )

  return (
    <div className="page-grid">
      <header>
        <h2>Student Dashboard</h2>
        <p>Access core library services and updates.</p>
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
        <StatCard
          label="Resource Requests"
          value={data?.requestCount ?? 0}
          loading={loading}
        />
        <StatCard
          label="Feedback Reports"
          value={data?.feedbackCount ?? 0}
          loading={loading}
        />
      </section>

      <Card title="Latest Announcements">
        {loading ? (
          <p className="empty-state" aria-busy="true">
            Loading announcements...
          </p>
        ) : data && data.announcements.length > 0 ? (
          <ul className="list">
            {data.announcements.map((item) => (
              <li key={item.id}>
                <strong>{item.title}</strong>
                <p>{item.content}</p>
                <small>{formatDateTime(item.event_date || item.created_at)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">No new announcements in the last 7 days.</p>
        )}
      </Card>

      <Card title="Notifications">
        <div className="activity-summary">
          <div className="activity-section">
            <h3>Approved/Rejected Requests</h3>
            {visibleRequestNotifications.length > 0 ? (
              <ul className="activity-list">
                {visibleRequestNotifications.map((request) => (
                  <li key={request.id} className="activity-item">
                    <div className="activity-item-header">
                      <strong>{request.title}</strong>
                      <div className="activity-item-actions">
                        <span className={`status-badge ${getRequestStatusBadgeClass(request.status)}`}>
                          {getRequestStatusLabel(request.status)}
                        </span>
                        <button
                          type="button"
                          className="remove-button"
                          onClick={() => dismissRequest(request.id)}
                          aria-label={`Dismiss notification for ${request.title}`}
                          title="Dismiss"
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                    <div className="activity-item-details">
                      <small>{formatDateTime(request.created_at)}</small>
                      <p>{request.admin_notes || 'Your request status has been updated.'}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-state">No new request notifications</p>
            )}
          </div>

          <div className="activity-section">
            <h3>Feedback Issues with Admin Response</h3>
            {visibleFeedbackNotifications.length > 0 ? (
              <ul className="activity-list">
                {visibleFeedbackNotifications.map((report) => (
                  <li key={report.id} className="activity-item">
                    <div className="activity-item-header">
                      <strong>{getFeedbackCategoryLabel(report.category)}</strong>
                      <div className="activity-item-actions">
                        <span className={`status-badge ${getFeedbackStatusBadgeClass(report.status)}`}>
                          {getFeedbackStatusLabel(report.status)}
                        </span>
                        <button
                          type="button"
                          className="remove-button"
                          onClick={() => dismissFeedback(report.id)}
                          aria-label={`Dismiss response for ${getFeedbackCategoryLabel(report.category)}`}
                          title="Dismiss"
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                    <div className="activity-item-details">
                      <small>{formatDateTime(report.updated_at || report.created_at)}</small>
                      <p>{truncateText(report.admin_response || '')}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-state">No new feedback responses</p>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
