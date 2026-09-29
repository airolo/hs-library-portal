import { useState } from 'react'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { useAsyncData } from '../../hooks/useAsyncData'
import { feedbackService } from '../../services/libraryService'
import type { FeedbackReport } from '../../types/domain'
import { formatDateTime, getErrorMessage } from '../../utils/format'
import { getFeedbackCategoryLabel, getFeedbackStatusBadgeClass, getFeedbackStatusLabel } from '../../utils/labels'

export const FeedbackReportsPage = () => {
  const { data, loading, error, reload } = useAsyncData(
    () => feedbackService.listForCurrentUser(),
    'my-feedback',
    'Your reports could not be loaded.',
  )

  const [category, setCategory] = useState<FeedbackReport['category']>('general_feedback')
  const [description, setDescription] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null)

  const reports = data ?? []

  const createReport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const trimmed = description.trim()
    if (!trimmed) {
      setSubmitError('Please describe the issue or feedback.')
      return
    }

    setIsSubmitting(true)
    setSubmitError(null)
    setSubmitSuccess(null)

    try {
      await feedbackService.create({ category, description: trimmed })
    } catch (submitCause) {
      setSubmitError(getErrorMessage(submitCause, 'Failed to submit the report.'))
      setIsSubmitting(false)
      return
    }

    // The report is stored. Clearing the form and reloading happen outside the
    // failure path so a slow refresh cannot be misreported as a failed submit.
    setDescription('')
    setCategory('general_feedback')
    setSubmitSuccess('Report submitted successfully.')
    setIsSubmitting(false)
    reload()
  }

  return (
    <div className="page-grid">
      <header>
        <h2>Feedback and Issue Reports</h2>
        <p>Submit concerns and suggestions related to books, journals, and the research repository.</p>
      </header>

      <Card title="Submit Feedback or Issue">
        <form onSubmit={createReport} className="form-grid">
          {submitError ? (
            <p className="error-text" role="alert">
              {submitError}
            </p>
          ) : null}
          {submitSuccess ? (
            <p className="success-text" role="status">
              {submitSuccess}
            </p>
          ) : null}
          <label>
            Category
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value as FeedbackReport['category'])}
            >
              <option value="book_request">Book Suggestion</option>
              <option value="journal_access">Resources Problem</option>
              <option value="repository_issue">Research Repository Issue</option>
              <option value="general_feedback">General Feedback</option>
              <option value="bug_report">System Bug Report</option>
            </select>
          </label>
          <label>
            Description
            <textarea
              required
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <button className="btn" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Submitting...' : 'Submit Report'}
          </button>
        </form>
      </Card>

      <Card title="My Reports">
        <div className="table-scroll-y">
          <DataTable
            columns={['Date', 'Category', 'Description', 'Status', 'Admin Response']}
            rows={reports.map((report) => ({
              key: report.id,
              cells: [
                formatDateTime(report.created_at),
                getFeedbackCategoryLabel(report.category),
                report.description,
                <span
                  key="status"
                  className={`status-badge ${getFeedbackStatusBadgeClass(report.status)}`}
                >
                  {getFeedbackStatusLabel(report.status)}
                </span>,
                report.admin_response || '-',
              ],
            }))}
            loading={loading}
            error={error}
            emptyMessage="You have not submitted any reports yet."
          />
        </div>
      </Card>
    </div>
  )
}
