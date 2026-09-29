import { useMemo, useState } from 'react'
import { ActionIconButton } from '../../components/ui/ActionIconButton'
import { Card } from '../../components/ui/Card'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { DataTable } from '../../components/ui/DataTable'
import { Modal } from '../../components/ui/Modal'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { requestService } from '../../services/libraryService'
import type { ResourceRequest } from '../../types/domain'
import { formatDateTime, getErrorMessage } from '../../utils/format'
import { getRequestStatusBadgeClass, getRequestStatusLabel } from '../../utils/labels'

interface RequestRow extends ResourceRequest {
  profiles: { full_name: string; program: string | null } | null
}

const ALL_STATUSES: ResourceRequest['status'][] = ['pending', 'approved', 'rejected', 'fulfilled']

export const RequestManagementPage = () => {
  const { data, loading, error, reload } = useAsyncData(
    () => requestService.listAll(),
    'all-requests',
    'Suggestions could not be loaded.',
  )

  const [actionItem, setActionItem] = useState<RequestRow | null>(null)
  const [actionStatus, setActionStatus] = useState<ResourceRequest['status'] | null>(null)
  const [actionAdminNote, setActionAdminNote] = useState('')
  const [actionIsLoading, setActionIsLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const [queueSearch, setQueueSearch] = useState('')
  const debouncedSearch = useDebouncedValue(queueSearch, 300)

  const [editingItem, setEditingItem] = useState<RequestRow | null>(null)
  const [editStatus, setEditStatus] = useState<ResourceRequest['status']>('approved')
  const [editAdminNote, setEditAdminNote] = useState('')
  const [editIsLoading, setEditIsLoading] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [deletingItem, setDeletingItem] = useState<RequestRow | null>(null)
  const [deleteIsLoading, setDeleteIsLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const requests = useMemo(() => data ?? [], [data])

  const filteredRequests = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    if (!term) return requests

    return requests.filter((item) =>
      [
        item.profiles?.full_name || '',
        item.profiles?.program || '',
        item.title,
        item.resource_type,
        item.details || '',
        item.status,
        item.admin_notes || '',
      ].some((value) => value.toLowerCase().includes(term)),
    )
  }, [debouncedSearch, requests])

  const openActionModal = (item: RequestRow, status: ResourceRequest['status']) => {
    setActionItem(item)
    setActionStatus(status)
    setActionAdminNote(item.admin_notes || '')
    setActionError(null)
  }

  const closeActionModal = () => {
    if (actionIsLoading) return
    setActionItem(null)
    setActionStatus(null)
    setActionAdminNote('')
    setActionError(null)
  }

  const saveAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!actionItem || !actionStatus) return

    setActionError(null)
    setActionIsLoading(true)

    try {
      // An empty textarea sends undefined, which leaves the existing note in
      // place rather than overwriting it with a canned sentence.
      await requestService.updateStatus(
        actionItem.id,
        actionStatus,
        actionAdminNote.trim() || undefined,
      )
    } catch (saveCause) {
      // Without this, the loading flag stayed true and the modal could not be
      // dismissed by any means: the close handler early-returns on that flag.
      setActionError(getErrorMessage(saveCause, 'Failed to update the request.'))
      setActionIsLoading(false)
      return
    }

    setActionItem(null)
    setActionStatus(null)
    setActionAdminNote('')
    setActionIsLoading(false)
    reload()
  }

  const openEditModal = (item: RequestRow) => {
    setEditingItem(item)
    setEditStatus(item.status)
    setEditAdminNote(item.admin_notes || '')
    setEditError(null)
  }

  const closeEditModal = () => {
    if (editIsLoading) return
    setEditingItem(null)
    setEditError(null)
  }

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingItem) return

    setEditError(null)
    setEditIsLoading(true)

    try {
      await requestService.updateStatus(
        editingItem.id,
        editStatus,
        editAdminNote.trim() || undefined,
      )
    } catch (saveCause) {
      setEditError(getErrorMessage(saveCause, 'Failed to update the request.'))
      setEditIsLoading(false)
      return
    }

    setEditingItem(null)
    setEditIsLoading(false)
    reload()
  }

  const confirmDelete = async () => {
    if (!deletingItem) return

    setDeleteIsLoading(true)
    setDeleteError(null)

    try {
      await requestService.remove(deletingItem.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the request.'))
      setDeleteIsLoading(false)
      return
    }

    setDeletingItem(null)
    setDeleteIsLoading(false)
    reload()
  }

  return (
    <div className="page-grid">
      <header>
        <h2>Book Suggestions Management</h2>
        <p>Approve or reject submitted suggestions and monitor resource demand.</p>
      </header>

      <Card title="All Requests">
        <div className="filters-grid" style={{ marginBottom: '0.75rem' }}>
          <label>
            Search
            <input
              type="search"
              value={queueSearch}
              onChange={(event) => setQueueSearch(event.target.value)}
              placeholder="Search student, program, title, type, details, status"
            />
          </label>
        </div>
        <div className="table-scroll-y">
          <DataTable
            columns={[
              'Date',
              'Student',
              'Program',
              'Title',
              'Type',
              'Details',
              'Status',
              'Admin Notes',
              'Actions',
            ]}
            rows={filteredRequests.map((item) => ({
              key: item.id,
              cells: [
                formatDateTime(item.created_at),
                item.profiles?.full_name || '-',
                item.profiles?.program || '-',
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
                <div key="actions" className="table-actions actions-nowrap">
                  {item.status === 'pending' ? (
                    <>
                      <ActionIconButton
                        icon="approve"
                        label={`Approve ${item.title}`}
                        onClick={() => openActionModal(item, 'approved')}
                      />
                      <ActionIconButton
                        icon="reject"
                        label={`Reject ${item.title}`}
                        variant="outline"
                        onClick={() => openActionModal(item, 'rejected')}
                      />
                    </>
                  ) : (
                    <>
                      <ActionIconButton
                        icon="edit"
                        label={`Edit ${item.title}`}
                        onClick={() => openEditModal(item)}
                      />
                      <ActionIconButton
                        icon="delete"
                        label={`Delete ${item.title}`}
                        variant="danger"
                        onClick={() => {
                          setDeleteError(null)
                          setDeletingItem(item)
                        }}
                      />
                    </>
                  )}
                </div>,
              ],
            }))}
            caption="Book and journal suggestions"
            loading={loading}
            error={error}
            emptyMessage="No suggestions match this search."
          />
        </div>
      </Card>

      <Modal
        isOpen={!!actionItem && !!actionStatus}
        title={actionStatus === 'approved' ? 'Approve Request' : 'Reject Request'}
        onClose={closeActionModal}
        onSubmit={saveAction}
        submitLabel="Save Changes"
        submitIsLoading={actionIsLoading}
        closeIsDisabled={actionIsLoading}
      >
        {actionItem && actionStatus && (
          <div className="form-grid">
            {actionError ? (
              <p className="error-text" role="alert">
                {actionError}
              </p>
            ) : null}
            <p>
              <strong>Request:</strong> {actionItem.title}
            </p>
            <p>
              <strong>Student:</strong> {actionItem.profiles?.full_name || 'Unknown'}
            </p>
            <p>
              <strong>Action:</strong> {actionStatus === 'approved' ? 'Approve' : 'Reject'}
            </p>
            <label>
              Admin Notes (leave empty to keep the existing note)
              <textarea
                rows={4}
                value={actionAdminNote}
                onChange={(event) => setActionAdminNote(event.target.value)}
              />
            </label>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!editingItem}
        title="Edit Request"
        onClose={closeEditModal}
        onSubmit={saveEdit}
        submitLabel="Save Changes"
        submitIsLoading={editIsLoading}
        closeIsDisabled={editIsLoading}
      >
        {editingItem && (
          <div className="form-grid">
            {editError ? (
              <p className="error-text" role="alert">
                {editError}
              </p>
            ) : null}
            <label>
              Status
              <select
                value={editStatus}
                onChange={(event) => setEditStatus(event.target.value as ResourceRequest['status'])}
              >
                {/* Every status is offered. The previous select listed only
                    approved/rejected, so opening a 'fulfilled' request showed
                    "approved" in the browser and saved that on submit. */}
                {ALL_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {getRequestStatusLabel(status)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Admin Notes (leave empty to keep the existing note)
              <textarea
                rows={4}
                value={editAdminNote}
                onChange={(event) => setEditAdminNote(event.target.value)}
              />
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deletingItem}
        title="Delete Request"
        subject={deletingItem?.title || 'this request'}
        isLoading={deleteIsLoading}
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => {
          if (deleteIsLoading) return
          setDeletingItem(null)
          setDeleteError(null)
        }}
      />
    </div>
  )
}
