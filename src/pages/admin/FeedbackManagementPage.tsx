import { useMemo, useState } from 'react'
import { ActionIconButton } from '../../components/ui/ActionIconButton'
import { Card } from '../../components/ui/Card'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { DataTable } from '../../components/ui/DataTable'
import { Modal } from '../../components/ui/Modal'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { feedbackService } from '../../services/libraryService'
import type { FeedbackReport } from '../../types/domain'
import { formatDateTime, getErrorMessage } from '../../utils/format'
import {
  getFeedbackCategoryLabel,
  getFeedbackStatusBadgeClass,
  getFeedbackStatusLabel,
} from '../../utils/labels'

type FeedbackRow = FeedbackReport & {
  profiles: { full_name: string; program: string | null } | null
}

const ALL_STATUSES: FeedbackReport['status'][] = ['new', 'in_review', 'resolved', 'closed']

export const FeedbackManagementPage = () => {
  const { data, loading, error, reload } = useAsyncData(
    () => feedbackService.listAll(),
    'all-feedback',
    'Feedback reports could not be loaded.',
  )

  const [queueSearch, setQueueSearch] = useState('')
  const debouncedSearch = useDebouncedValue(queueSearch, 300)

  const [selectedReport, setSelectedReport] = useState<FeedbackRow | null>(null)
  const [targetStatus, setTargetStatus] = useState<FeedbackReport['status']>('resolved')
  const [adminResponse, setAdminResponse] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const [deletingReport, setDeletingReport] = useState<FeedbackRow | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const reports = useMemo(() => data ?? [], [data])

  const filteredReports = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    if (!term) return reports

    return reports.filter((item) =>
      [
        item.profiles?.full_name || '',
        item.profiles?.program || '',
        getFeedbackCategoryLabel(item.category),
        item.description,
        getFeedbackStatusLabel(item.status),
        item.admin_response || '',
      ].some((value) => value.toLowerCase().includes(term)),
    )
  }, [debouncedSearch, reports])

  const openActionModal = (report: FeedbackRow, status: FeedbackReport['status']) => {
    setSelectedReport(report)
    setTargetStatus(status)
    setAdminResponse(report.admin_response || '')
    setActionError(null)
  }

  const closeActionModal = () => {
    if (isSaving) return
    setSelectedReport(null)
    setActionError(null)
  }

  const saveAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedReport) return

    const trimmedResponse = adminResponse.trim()

    // Resolving without telling the student anything used to write a canned
    // "Request has been resolved by the admin." into admin_response, so a
    // genuinely unanswered report was indistinguishable from a answered one.
    if (targetStatus === 'resolved' && !trimmedResponse) {
      setActionError('Please write a response for the student before resolving this report.')
      return
    }

    setIsSaving(true)
    setActionError(null)

    try {
      // undefined leaves an existing response untouched.
      await feedbackService.updateStatus(
        selectedReport.id,
        targetStatus,
        trimmedResponse || undefined,
      )
    } catch (saveCause) {
      setActionError(getErrorMessage(saveCause, 'Failed to update the feedback report.'))
      setIsSaving(false)
      return
    }

    setSelectedReport(null)
    setAdminResponse('')
    setIsSaving(false)
    reload()
  }

  const deleteReport = async () => {
    if (!deletingReport) return

    setIsDeleting(true)
    setDeleteError(null)

    try {
      await feedbackService.remove(deletingReport.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the feedback report.'))
      setIsDeleting(false)
      return
    }

    setDeletingReport(null)
    setIsDeleting(false)
    reload()
  }

  return (
    <div className="page-grid">
      <header>
        <h2>Feedback and Issue Management</h2>
        <p>Review student reports and track resolution of library and repository concerns.</p>
      </header>

      <Card title="Submitted Reports">
        <div className="filters-grid" style={{ marginBottom: '0.75rem' }}>
          <label>
            Search
            <input
              type="search"
              value={queueSearch}
              onChange={(event) => setQueueSearch(event.target.value)}
              placeholder="Search student, program, category, description, status"
            />
          </label>
        </div>
        <div className="table-scroll-y">
          <DataTable
            columns={[
              'Date',
              'Student',
              'Program',
              'Category',
              'Description',
              'Status',
              'Admin Response',
              'Actions',
            ]}
            rows={filteredReports.map((item) => ({
              key: item.id,
              cells: [
                formatDateTime(item.created_at),
                item.profiles?.full_name || '-',
                item.profiles?.program || '-',
                getFeedbackCategoryLabel(item.category),
                item.description,
                <span
                  key="status"
                  className={`status-badge ${getFeedbackStatusBadgeClass(item.status)}`}
                >
                  {getFeedbackStatusLabel(item.status)}
                </span>,
                item.admin_response || '-',
                <div key="actions" className="table-actions actions-nowrap">
                  <ActionIconButton
                    icon="edit"
                    label={`Update ${getFeedbackCategoryLabel(item.category)} report`}
                    onClick={() => openActionModal(item, item.status)}
                  />
                  <ActionIconButton
                    icon="delete"
                    label={`Delete ${getFeedbackCategoryLabel(item.category)} report`}
                    variant="danger"
                    onClick={() => {
                      setDeleteError(null)
                      setDeletingReport(item)
                    }}
                  />
                </div>,
              ],
            }))}
            caption="Submitted feedback and issue reports"
            loading={loading}
            error={error}
            emptyMessage="No feedback reports match this search."
          />
        </div>
      </Card>

      <Modal
        isOpen={!!selectedReport}
        title={`Update Report - ${selectedReport ? getFeedbackCategoryLabel(selectedReport.category) : ''}`}
        onClose={closeActionModal}
        onSubmit={saveAction}
        submitLabel="Save Changes"
        submitIsLoading={isSaving}
        closeIsDisabled={isSaving}
      >
        {selectedReport && (
          <div className="form-grid">
            {actionError ? (
              <p className="error-text" role="alert">
                {actionError}
              </p>
            ) : null}
            <p>
              <strong>Student:</strong> {selectedReport.profiles?.full_name || '-'}
            </p>
            <p>
              <strong>Category:</strong> {getFeedbackCategoryLabel(selectedReport.category)}
            </p>
            <p>
              <strong>Description:</strong> {selectedReport.description}
            </p>
            <label>
              Status
              <select
                value={targetStatus}
                onChange={(event) =>
                  setTargetStatus(event.target.value as FeedbackReport['status'])
                }
              >
                {/* Every status is selectable. The previous modal hard-coded
                    'resolved', which made the in_review and closed branches
                    unreachable and left reports unable to move out of 'new'. */}
                {ALL_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {getFeedbackStatusLabel(status)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Admin Response {targetStatus === 'resolved' ? '(required to resolve)' : '(optional)'}
              <textarea
                rows={4}
                value={adminResponse}
                onChange={(event) => setAdminResponse(event.target.value)}
                placeholder={
                  targetStatus === 'in_review'
                    ? 'Add a note for the student while the report is being reviewed.'
                    : 'Add a response for the student.'
                }
              />
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deletingReport}
        title="Delete Feedback Report"
        subject={
          deletingReport ? getFeedbackCategoryLabel(deletingReport.category) : 'this report'
        }
        isLoading={isDeleting}
        error={deleteError}
        onConfirm={deleteReport}
        onClose={() => {
          if (isDeleting) return
          setDeletingReport(null)
          setDeleteError(null)
        }}
      />
    </div>
  )
}
