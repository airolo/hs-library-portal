import { useState } from 'react'
import { ActionIconButton } from '../../components/ui/ActionIconButton'
import { Card } from '../../components/ui/Card'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { DataTable } from '../../components/ui/DataTable'
import { Modal } from '../../components/ui/Modal'
import { useAsyncData } from '../../hooks/useAsyncData'
import { announcementService } from '../../services/libraryService'
import type { Announcement } from '../../types/domain'
import { formatDate, getErrorMessage } from '../../utils/format'

export const AnnouncementManagementPage = () => {
  const { data, loading, error, reload } = useAsyncData(
    () => announcementService.list(),
    'announcements',
    'Announcements could not be loaded.',
  )

  // Create and Edit use separate state. They previously shared title/content/
  // eventDate, so opening the Edit modal overwrote an in-progress Create form and
  // closing it wiped the Create form silently.
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [createIsLoading, setCreateIsLoading] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const [editingEntry, setEditingEntry] = useState<Announcement | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [editEventDate, setEditEventDate] = useState('')
  const [editIsLoading, setEditIsLoading] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [deleteEntry, setDeleteEntry] = useState<Announcement | null>(null)
  const [deleteIsLoading, setDeleteIsLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const entries = data ?? []

  const openEditModal = (entry: Announcement) => {
    setEditingEntry(entry)
    setEditTitle(entry.title)
    setEditContent(entry.content)
    setEditEventDate(entry.event_date ? entry.event_date.slice(0, 10) : '')
    setEditError(null)
  }

  const closeEditModal = () => {
    if (editIsLoading) return
    setEditingEntry(null)
    setEditError(null)
  }

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingEntry) return

    setEditError(null)
    setEditIsLoading(true)

    try {
      await announcementService.update(editingEntry.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        event_date: editEventDate || null,
      })
    } catch (saveCause) {
      setEditError(getErrorMessage(saveCause, 'Failed to update the announcement.'))
      setEditIsLoading(false)
      return
    }

    setEditingEntry(null)
    setEditIsLoading(false)
    reload()
  }

  const confirmDelete = async () => {
    if (!deleteEntry) return

    setDeleteIsLoading(true)
    setDeleteError(null)

    try {
      await announcementService.remove(deleteEntry.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the announcement.'))
      setDeleteIsLoading(false)
      return
    }

    setDeleteEntry(null)
    setDeleteIsLoading(false)
    reload()
  }

  const submitCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const trimmedTitle = title.trim()
    const trimmedContent = content.trim()
    if (!trimmedTitle || !trimmedContent) {
      setCreateError('Both a title and content are required.')
      return
    }

    setCreateError(null)
    setCreateIsLoading(true)

    try {
      // Previously unguarded, so a double-click created two identical entries
      // and a failure produced no visible error at all.
      await announcementService.create({
        title: trimmedTitle,
        content: trimmedContent,
        event_date: eventDate || null,
      })
    } catch (saveCause) {
      setCreateError(getErrorMessage(saveCause, 'Failed to publish the announcement.'))
      setCreateIsLoading(false)
      return
    }

    setTitle('')
    setContent('')
    setEventDate('')
    setCreateIsLoading(false)
    reload()
  }

  return (
    <div className="page-grid announcement-management-page">
      <header>
        <h2>Announcements and Events Management</h2>
        <p>Create, update, and delete announcement and event entries.</p>
      </header>

      <Card title="Create Announcement/Event">
        <form className="form-grid" onSubmit={submitCreate}>
          {createError ? (
            <p className="error-text full-row" role="alert">
              {createError}
            </p>
          ) : null}
          <label>
            Title
            <input required value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Date
            <input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
          </label>
          <label>
            Content
            <textarea
              required
              rows={4}
              value={content}
              onChange={(event) => setContent(event.target.value)}
            />
          </label>
          <div className="actions">
            <button className="btn" type="submit" disabled={createIsLoading}>
              {createIsLoading ? 'Publishing...' : 'Publish'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="Published Entries">
        <div className="table-scroll-y">
          <DataTable
            columns={['Title', 'Date', 'Content', 'Actions']}
            rows={entries.map((entry) => ({
              key: entry.id,
              cells: [
                <span key="title" className="announcement-table-title">
                  {entry.title}
                </span>,
                <span key="date" className="announcement-table-date">
                  {formatDate(entry.event_date || entry.created_at)}
                </span>,
                <p key="content" className="announcement-table-content">
                  {entry.content}
                </p>,
                <div key="actions" className="table-actions announcement-table-actions">
                  <ActionIconButton
                    icon="edit"
                    label={`Edit ${entry.title}`}
                    onClick={() => openEditModal(entry)}
                  />
                  <ActionIconButton
                    icon="delete"
                    label={`Delete ${entry.title}`}
                    variant="danger"
                    onClick={() => {
                      setDeleteError(null)
                      setDeleteEntry(entry)
                    }}
                  />
                </div>,
              ],
            }))}
            caption="Published announcements and events"
            loading={loading}
            error={error}
            emptyMessage="No announcements have been published."
          />
        </div>
      </Card>

      <Modal
        isOpen={!!editingEntry}
        title="Edit Announcement/Event"
        onClose={closeEditModal}
        onSubmit={saveEdit}
        submitLabel="Save Changes"
        submitIsLoading={editIsLoading}
        closeIsDisabled={editIsLoading}
      >
        {editingEntry && (
          <div className="form-grid">
            {editError ? (
              <p className="error-text" role="alert">
                {editError}
              </p>
            ) : null}
            <label>
              Title
              <input required value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
            </label>
            <label>
              Event Date
              <input
                type="date"
                value={editEventDate}
                onChange={(event) => setEditEventDate(event.target.value)}
              />
            </label>
            <label>
              Content
              <textarea
                required
                rows={4}
                value={editContent}
                onChange={(event) => setEditContent(event.target.value)}
              />
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deleteEntry}
        title="Delete Announcement/Event"
        subject={deleteEntry?.title || 'this announcement'}
        isLoading={deleteIsLoading}
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => {
          if (deleteIsLoading) return
          setDeleteEntry(null)
          setDeleteError(null)
        }}
      />
    </div>
  )
}
