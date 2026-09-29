import { useState } from 'react'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { useAsyncData } from '../../hooks/useAsyncData'
import { requestService } from '../../services/libraryService'
import type { ResourceRequest } from '../../types/domain'
import { formatDateTime, getErrorMessage } from '../../utils/format'
import { getRequestStatusBadgeClass, getRequestStatusLabel } from '../../utils/labels'

export const ResourceRequestsPage = () => {
  const { data, loading, error, reload } = useAsyncData(
    () => requestService.listForCurrentUser(),
    'my-requests',
    'Your suggestions could not be loaded.',
  )

  const [title, setTitle] = useState('')
  const [resourceType, setResourceType] = useState('Book')
  const [details, setDetails] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null)

  const requests = data ?? []

  const submitRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setSubmitError('Please enter a title.')
      return
    }

    setIsSubmitting(true)
    setSubmitError(null)
    setSubmitSuccess(null)

    try {
      await requestService.create({
        title: trimmedTitle,
        resource_type: resourceType,
        details: details.trim() || null,
      })

      // Only clear the form once the row is actually stored, so a failure does
      // not discard what the student typed.
      setTitle('')
      setDetails('')
      setSubmitSuccess('Suggestion submitted. You can track its status below.')
      reload()
    } catch (submitCause) {
      setSubmitError(getErrorMessage(submitCause, 'Failed to submit the suggestion.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="page-grid">
      <header>
        <h2>Book and Journal Suggestions</h2>
        <p>Suggest new books or journals to be added and track approval status updates.</p>
      </header>

      <Card title="Create Suggestion">
        <form onSubmit={submitRequest} className="form-grid">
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
            Title
            <input
              required
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            Type
            <select value={resourceType} onChange={(event) => setResourceType(event.target.value)}>
              {/* Explicit values: the stored value must not change if the label is reworded. */}
              <option value="Book">Book</option>
              <option value="Journal">Journal</option>
            </select>
          </label>
          <label>
            Details (e.g. author, edition, copyright year)
            <textarea value={details} rows={3} onChange={(event) => setDetails(event.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={isSubmitting}>
            {isSubmitting ? 'Submitting...' : 'Submit Suggestion'}
          </button>
        </form>
      </Card>

      <Card title="Request Tracking">
        <div className="table-scroll-y">
          <DataTable
            columns={['Date', 'Title', 'Type', 'Details', 'Status', 'Admin Notes']}
            rows={requests.map((item: ResourceRequest) => ({
              key: item.id,
              cells: [
                formatDateTime(item.created_at),
                item.title,
                item.resource_type,
                item.details || '-',
                <span
                  key="status"
                  className={`status-badge ${getRequestStatusBadgeClass(item.status)}`}
                >
                  {getRequestStatusLabel(item.status)}
                </span>,
                item.admin_notes || '-',
              ],
            }))}
            loading={loading}
            error={error}
            emptyMessage="You have not submitted any suggestions yet."
          />
        </div>
      </Card>
    </div>
  )
}
