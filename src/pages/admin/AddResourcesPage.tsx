import { useCallback, useMemo, useRef, useState } from 'react'
import { ActionIconButton } from '../../components/ui/ActionIconButton'
import { AuthorCell } from '../../components/ui/AuthorCell'
import { Card } from '../../components/ui/Card'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { DataTable } from '../../components/ui/DataTable'
import { Modal } from '../../components/ui/Modal'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useExcelImport, type ImportRowResult } from '../../hooks/useExcelImport'
import { useToast } from '../../hooks/useToast'
import { resourceService } from '../../services/libraryService'
import type { LibraryResource } from '../../types/domain'
import { getExcelNumber, getExcelText, MAX_IMPORT_FILE_BYTES } from '../../utils/excelImport'
import { getErrorMessage } from '../../utils/format'

type ResourcePayload = Omit<LibraryResource, 'id' | 'created_at'>

export const AddResourcesPage = () => {
  const importInputRef = useRef<HTMLInputElement | null>(null)

  const [inventorySearch, setInventorySearch] = useState('')
  const [inventoryType, setInventoryType] = useState<'' | 'book' | 'journal'>('')
  const debouncedSearch = useDebouncedValue(inventorySearch, 300)

  const { data, loading, error, reload } = useAsyncData(
    () =>
      resourceService.list({
        query: debouncedSearch || undefined,
        resourceType: inventoryType || undefined,
      }),
    `resources|${debouncedSearch}|${inventoryType}`,
    'The catalogue could not be loaded.',
  )

  const { toastMessage, showToast } = useToast()

  const [title, setTitle] = useState('')
  const [resourceType, setResourceType] = useState<'book' | 'journal'>('book')
  const [author, setAuthor] = useState('')
  const [callNumber, setCallNumber] = useState('')
  const [copyright, setCopyright] = useState('')
  const [totalCopies, setTotalCopies] = useState(1)
  const [availableCopies, setAvailableCopies] = useState(1)
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [editingItem, setEditingItem] = useState<LibraryResource | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editResourceType, setEditResourceType] = useState<'book' | 'journal'>('book')
  const [editAuthor, setEditAuthor] = useState('')
  const [editCallNumber, setEditCallNumber] = useState('')
  const [editCopyright, setEditCopyright] = useState('')
  const [editTotalCopies, setEditTotalCopies] = useState(1)
  const [editAvailableCopies, setEditAvailableCopies] = useState(1)
  const [editIsSaving, setEditIsSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [deletingItem, setDeletingItem] = useState<LibraryResource | null>(null)
  const [deleteIsLoading, setDeleteIsLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const resources = useMemo(() => data ?? [], [data])

  const buildResourceRow = useCallback(
    (values: Parameters<typeof getExcelText>[0]): ImportRowResult<ResourcePayload> => {
      const resourceTitle = getExcelText(values, ['title'])
      if (!resourceTitle) {
        return { error: 'Title is required.' }
      }

      const warnings: string[] = []

      const typeValue = getExcelText(values, ['type', 'resource type', 'resource_type'])
      const lowered = typeValue.toLowerCase()
      let importedType: 'book' | 'journal' = 'book'
      if (lowered.includes('journal')) {
        importedType = 'journal'
      } else if (lowered && !lowered.includes('book')) {
        warnings.push(`Type "${typeValue}" was not recognised and was saved as Book.`)
      }

      // A blank or unparseable total is coerced to 1 rather than 0, which the
      // old parser produced and which failed the database check constraint.
      const rawTotal = getExcelNumber(values, ['total copies', 'total_copies', 'copies'])
      let resolvedTotal = rawTotal ?? 1
      if (rawTotal === undefined) {
        warnings.push('Total Copies was missing or unreadable; set to 1.')
      } else if (rawTotal < 1) {
        resolvedTotal = 1
        warnings.push(`Total Copies ${rawTotal} is not allowed; set to 1.`)
      }

      // Falling back to the total is what stops a workbook with a blank
      // "Available Copies" cell from importing every book as unborrowable.
      const rawAvailable = getExcelNumber(values, ['available copies', 'available_copies'])
      let resolvedAvailable: number
      if (rawAvailable === undefined) {
        resolvedAvailable = resolvedTotal
        warnings.push('Available Copies was missing or unreadable; set equal to Total Copies.')
      } else if (rawAvailable > resolvedTotal) {
        resolvedAvailable = resolvedTotal
        warnings.push(
          `Available Copies ${rawAvailable} exceeded Total Copies; reduced to ${resolvedTotal}.`,
        )
      } else if (rawAvailable < 0) {
        resolvedAvailable = 0
        warnings.push(`Available Copies ${rawAvailable} was negative; set to 0.`)
      } else {
        resolvedAvailable = rawAvailable
      }

      return {
        payload: {
          title: resourceTitle,
          resource_type: importedType,
          author: getExcelText(values, ['author']),
          call_number: getExcelText(values, ['call number', 'call_number']) || null,
          copyright: getExcelText(values, ['copyright']) || null,
          description: null,
          total_copies: resolvedTotal,
          available_copies: resolvedAvailable,
        },
        warnings,
      }
    },
    [],
  )

  const importer = useExcelImport<ResourcePayload>({
    importInputRef,
    requiredHeaders: ['title'],
    buildRow: (values) => buildResourceRow(values),
    keyOf: (payload) => payload.title.trim().toLowerCase(),
    existingKeys: () => new Set(resources.map((item) => item.title.trim().toLowerCase())),
    commit: async (payloads) => {
      await resourceService.createMany(payloads)
      showToast('Upload successful')
      reload()
    },
    noun: 'resource',
  })

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    setIsSaving(true)

    try {
      await resourceService.create({
        title: title.trim(),
        resource_type: resourceType,
        author: author.trim(),
        call_number: callNumber.trim() || null,
        copyright: copyright.trim() || null,
        description: null,
        total_copies: totalCopies,
        available_copies: Math.min(availableCopies, totalCopies),
      })
    } catch (saveCause) {
      setFormError(getErrorMessage(saveCause, 'Failed to save the resource.'))
      setIsSaving(false)
      return
    }

    // Only reset once the row is stored, so a failure does not destroy input.
    setTitle('')
    setResourceType('book')
    setAuthor('')
    setCallNumber('')
    setCopyright('')
    setTotalCopies(1)
    setAvailableCopies(1)
    setIsSaving(false)
    reload()
  }

  const openEditModal = (item: LibraryResource) => {
    setEditingItem(item)
    setEditTitle(item.title)
    setEditResourceType(item.resource_type)
    setEditAuthor(item.author)
    setEditCallNumber(item.call_number || '')
    setEditCopyright(item.copyright || '')
    setEditTotalCopies(item.total_copies)
    setEditAvailableCopies(item.available_copies)
    setEditError(null)
  }

  const closeEditModal = () => {
    if (editIsSaving) return
    setEditingItem(null)
    setEditError(null)
  }

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingItem) return

    setEditError(null)
    setEditIsSaving(true)

    try {
      await resourceService.update(editingItem.id, {
        title: editTitle.trim(),
        resource_type: editResourceType,
        author: editAuthor.trim(),
        call_number: editCallNumber.trim() || null,
        copyright: editCopyright.trim() || null,
        total_copies: editTotalCopies,
        available_copies: Math.min(editAvailableCopies, editTotalCopies),
      })
    } catch (saveCause) {
      setEditError(getErrorMessage(saveCause, 'Failed to update the resource.'))
      setEditIsSaving(false)
      return
    }

    setEditingItem(null)
    setEditIsSaving(false)
    reload()
  }

  const confirmDelete = async () => {
    if (!deletingItem) return

    setDeleteIsLoading(true)
    setDeleteError(null)

    try {
      await resourceService.remove(deletingItem.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the resource.'))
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
        <h2>Add Books/Journals</h2>
        <p>Add and manage books or journals for the library catalog.</p>
      </header>

      {toastMessage ? (
        <div className="toast-notification" role="status" aria-live="polite">
          {toastMessage}
        </div>
      ) : null}

      <Card
        title="Add New Resource"
        actions={
          <button
            type="button"
            className="btn xs"
            onClick={importer.openImportDialog}
            disabled={importer.isLoading}
          >
            {importer.isLoading ? 'Importing...' : 'Import Excel'}
          </button>
        }
      >
        <input
          ref={importInputRef}
          type="file"
          accept=".xlsx,.xlsm,.xls,.csv"
          onChange={importer.handleFileSelected}
          style={{ display: 'none' }}
        />
        {formError ? (
          <div className="error-message" role="alert">
            {formError}
          </div>
        ) : null}
        <p style={{ fontSize: '0.875rem', color: '#666', marginBottom: '1rem', lineHeight: 1.5 }}>
          <strong>Excel format:</strong> the first worksheet needs a header row with{' '}
          <code>Title</code>, <code>Type</code> (Book/Journal), <code>Author</code>,{' '}
          <code>Call Number</code>, <code>Copyright</code>, <code>Total Copies</code>, and{' '}
          <code>Available Copies</code>. Blank or unreadable values are corrected and reported
          before anything is saved. Maximum {MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.
        </p>
        <form className="form-grid compact-admin-form" onSubmit={submit}>
          <label>
            Title
            <input required value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Type
            <select
              value={resourceType}
              onChange={(event) => setResourceType(event.target.value as 'book' | 'journal')}
            >
              <option value="book">Book</option>
              <option value="journal">Journal</option>
            </select>
          </label>
          <label>
            Author
            <input value={author} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <label>
            Call Number
            <input value={callNumber} onChange={(event) => setCallNumber(event.target.value)} />
          </label>
          <label>
            Copyright
            <input value={copyright} onChange={(event) => setCopyright(event.target.value)} />
          </label>
          <label>
            Total Copies
            <input
              type="number"
              min={1}
              required
              value={totalCopies}
              onChange={(event) => setTotalCopies(Number(event.target.value) || 1)}
            />
          </label>
          <label>
            Available Copies
            <input
              type="number"
              min={0}
              max={totalCopies}
              required
              value={availableCopies}
              onChange={(event) => setAvailableCopies(Number(event.target.value) || 0)}
            />
          </label>
          <div className="actions full-row">
            <button className="btn" type="submit" disabled={isSaving || importer.isLoading}>
              {isSaving ? 'Saving...' : 'Add Resource'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="Catalog Inventory">
        <div className="filters-grid" style={{ marginBottom: '0.75rem' }}>
          <label>
            Search
            <input
              type="search"
              value={inventorySearch}
              onChange={(event) => setInventorySearch(event.target.value)}
              placeholder="Search title, author, copyright, call number"
            />
          </label>
          <label>
            Type
            <select
              value={inventoryType}
              onChange={(event) => setInventoryType(event.target.value as '' | 'book' | 'journal')}
            >
              <option value="">All</option>
              <option value="book">Book</option>
              <option value="journal">Journal</option>
            </select>
          </label>
        </div>
        <div className="table-scroll-y">
          <DataTable
            columns={['Title', 'Type', 'Author', 'Call Number', 'Copyright', 'Copies', 'Actions']}
            rows={resources.map((item) => ({
              key: item.id,
              cells: [
                item.title,
                item.resource_type,
                <AuthorCell key="author" author={item.author} />,
                item.call_number || '-',
                item.copyright || '-',
                `${item.available_copies}/${item.total_copies}`,
                <div key="actions" className="table-actions actions-nowrap">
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
                </div>,
              ],
            }))}
            caption="Catalog inventory"
            loading={loading}
            error={error}
            emptyMessage="No resources match these filters."
          />
        </div>
      </Card>

      <Modal
        isOpen={!!importer.plan}
        title="Review Excel Import"
        onClose={importer.cancelImport}
        closeIsDisabled={importer.isLoading}
        footer={
          <button
            type="button"
            className="btn"
            onClick={importer.confirmImport}
            disabled={importer.isLoading}
          >
            {importer.isLoading
              ? 'Importing...'
              : `Import ${importer.plan?.valid.length ?? 0} resource(s)`}
          </button>
        }
      >
        {importer.plan ? (
          <div>
            <p>
              <strong>{importer.plan.valid.length}</strong> resource(s) ready to import.
              {importer.plan.coerced.length > 0
                ? ` ${importer.plan.coerced.length} value(s) were corrected.`
                : ''}
              {importer.plan.skipped.length + importer.plan.duplicates.length > 0
                ? ` ${importer.plan.skipped.length + importer.plan.duplicates.length} row(s) will be skipped.`
                : ''}
            </p>
            {importer.plan.truncated ? (
              <p className="warning-text">
                Only the first rows of the sheet were read. Anything beyond that was ignored.
              </p>
            ) : null}
            {[
              ...importer.plan.coerced,
              ...importer.plan.duplicates,
              ...importer.plan.skipped,
            ].length > 0 ? (
              <ul className="import-report">
                {[...importer.plan.coerced, ...importer.plan.duplicates, ...importer.plan.skipped]
                  .slice(0, importer.maxListed)
                  .map((note) => (
                    <li key={note}>{note}</li>
                  ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {importer.feedback ? (
        <div
          className={importer.feedback.type === 'error' ? 'error-message' : 'success-message'}
          role={importer.feedback.type === 'error' ? 'alert' : 'status'}
        >
          <p>{importer.feedback.message}</p>
          {importer.feedback.details.length > 0 ? (
            <ul className="import-report">
              {importer.feedback.details.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <Modal
        isOpen={!!editingItem}
        title="Edit Resource"
        onClose={closeEditModal}
        onSubmit={saveEdit}
        submitLabel="Save Changes"
        submitIsLoading={editIsSaving}
        closeIsDisabled={editIsSaving}
      >
        {editingItem && (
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
              Resource Type
              <select
                value={editResourceType}
                onChange={(event) => setEditResourceType(event.target.value as 'book' | 'journal')}
              >
                <option value="book">Book</option>
                <option value="journal">Journal</option>
              </select>
            </label>
            <label>
              Author
              <input value={editAuthor} onChange={(event) => setEditAuthor(event.target.value)} />
            </label>
            <label>
              Call Number
              <input value={editCallNumber} onChange={(event) => setEditCallNumber(event.target.value)} />
            </label>
            <label>
              Copyright
              <input value={editCopyright} onChange={(event) => setEditCopyright(event.target.value)} />
            </label>
            <label>
              Total Copies
              <input
                type="number"
                min={1}
                required
                value={editTotalCopies}
                onChange={(event) => setEditTotalCopies(Number(event.target.value) || 1)}
              />
            </label>
            <label>
              Available Copies
              <input
                type="number"
                min={0}
                max={editTotalCopies}
                required
                value={editAvailableCopies}
                onChange={(event) => setEditAvailableCopies(Number(event.target.value) || 0)}
              />
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deletingItem}
        title="Delete Resource"
        subject={deletingItem?.title ?? ''}
        isLoading={deleteIsLoading}
        error={deleteError}
        warning="Any borrowing history recorded against this resource will be deleted as well."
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
