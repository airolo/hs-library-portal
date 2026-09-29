import type { FeedbackReport, ResourceRequest } from '../types/domain'

/**
 * Label helpers were duplicated verbatim across StudentDashboardPage and
 * FeedbackReportsPage, so the same wording change had to be applied in two
 * places. Kept here as the single source of truth.
 */

export const getFeedbackCategoryLabel = (category: FeedbackReport['category']) => {
  switch (category) {
    case 'book_request':
      return 'Book Suggestion'
    case 'journal_access':
      return 'Resources Problem'
    case 'repository_issue':
      return 'Research Repository Issue'
    case 'bug_report':
      return 'Bug Report'
    case 'general_feedback':
    default:
      return 'General Feedback'
  }
}

export const getFeedbackStatusLabel = (status: FeedbackReport['status']) => {
  switch (status) {
    case 'new':
      return 'New'
    case 'in_review':
      return 'In Review'
    case 'resolved':
      return 'Resolved'
    case 'closed':
      return 'Closed'
    default:
      return status
  }
}

export const getFeedbackStatusBadgeClass = (status: FeedbackReport['status']) => {
  switch (status) {
    case 'new':
      return 'status-new'
    case 'in_review':
      return 'status-review'
    case 'resolved':
      return 'status-approved'
    case 'closed':
      return 'status-closed'
    default:
      return ''
  }
}

export const getRequestStatusLabel = (status: ResourceRequest['status']) => {
  switch (status) {
    case 'pending':
      return 'Pending'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    case 'fulfilled':
      return 'Fulfilled'
    default:
      return status
  }
}

export const getRequestStatusBadgeClass = (status: ResourceRequest['status']) => {
  switch (status) {
    case 'pending':
      return 'status-pending'
    case 'approved':
      return 'status-approved'
    case 'rejected':
      return 'status-rejected'
    case 'fulfilled':
      return 'status-fulfilled'
    default:
      return ''
  }
}
