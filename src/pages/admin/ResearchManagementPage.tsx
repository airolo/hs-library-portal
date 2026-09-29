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
import { researchService } from '../../services/libraryService'
import type { ResearchItem } from '../../types/domain'
import {
  getExcelText,
  getExcelYear,
  MAX_ALLOWED_YEAR,
  MAX_IMPORT_FILE_BYTES,
  MIN_ALLOWED_YEAR,
} from '../../utils/excelImport'
import { getErrorMessage } from '../../utils/format'

const DEFAULT_PROGRAM = 'Nursing'
const DEFAULT_LOCATION = 'Unassigned shelf'
const DEFAULT_ABSTRACT = 'No abstract provided.'
const DEFAULT_THESIS_CATEGORY: ResearchItem['thesis_category'] = 'Undergraduate Nursing Thesis'

type ResearchPayload = Omit<ResearchItem, 'id' | 'created_at'>

const THESIS_CATEGORY_OPTIONS: ResearchItem['thesis_category'][] = [
  'Undergraduate Nursing Thesis',
  'Master of Arts in Nursing Thesis',
  'Dissertation',
]

const resolveThesisCategory = (value: string) => {
  const normalized = value.trim().toLowerCase()

  if (normalized.includes('dissertation')) return 'Dissertation' as const
  if (normalized.includes('master') || normalized.includes('m.a') || normalized.includes('man'))
    return 'Master of Arts in Nursing Thesis' as const
  if (normalized.includes('undergrad') || normalized.includes('undergraduate'))
    return 'Undergraduate Nursing Thesis' as const

  return null
}

export const ResearchManagementPage = () => {
  const importInputRef = useRef<HTMLInputElement | null>(null)

  const [queueSearch, setQueueSearch] = useState('')
  const debouncedSearch = useDebouncedValue(queueSearch, 300)

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const rows = await researchService.list()
      return [...rows].sort((a, b) => a.title.localeCompare(b.title))
    },
    'research-admin',
    'Research entries could not be loaded.',
  )

  const { toastMessage, showToast } = useToast()

  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [thesisCategory, setThesisCategory] =
    useState<ResearchItem['thesis_category']>(DEFAULT_THESIS_CATEGORY)
  const [year, setYear] = useState(new Date().getFullYear())
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [editingItem, setEditingItem] = useState<ResearchItem | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editAuthor, setEditAuthor] = useState('')
  const [editThesisCategory, setEditThesisCategory] =
    useState<ResearchItem['thesis_category']>(DEFAULT_THESIS_CATEGORY)
  const [editYear, setEditYear] = useState(new Date().getFullYear())
  const [editIsSaving, setEditIsSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [deletingItem, setDeletingItem] = useState<ResearchItem | null>(null)
  const [deleteIsLoading, setDeleteIsLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const items = useMemo(() => data ?? [], [data])

  const filteredItems = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    if (!term) return items

    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(term) ||
        item.author.toLowerCase().includes(term) ||
        String(item.year).includes(term),
    )
  }, [debouncedSearch, items])

  const buildResearchRow = useCallback(
    (values: Parameters<typeof getExcelText>[0]): ImportRowResult<ResearchPayload> => {
      const entryTitle = getExcelText(values, ['title'])
      if (!entryTitle) return { error: 'Title is required.' }

      const entryAuthor = getExcelText(values, ['author', 'author/s', 'authors'])
      if (!entryAuthor) return { error: 'Author is required.' }

      const warnings: string[] = []

      // getExcelYear reads a date-formatted year ("1/15/20") as 2020. The old
      // parser stripped non-digits instead, producing 11520.
      const rawYear = getExcelYear(values, ['year'])
      if (rawYear === undefined) {
        return { error: 'Year is required and must be a recognisable year.' }
      }
      let resolvedYear = rawYear
      if (rawYear < MIN_ALLOWED_YEAR) {
        resolvedYear = MIN_ALLOWED_YEAR
        warnings.push(`Year ${rawYear} was out of range; set to ${MIN_ALLOWED_YEAR}.`)
      } else if (rawYear > MAX_ALLOWED_YEAR) {
        resolvedYear = MAX_ALLOWED_YEAR
        warnings.push(`Year ${rawYear} was out of range; set to ${MAX_ALLOWED_YEAR}.`)
      }

      const categoryText = getExcelText(values, ['thesis category', 'thesis_category', 'category'])
      // Annotated explicitly: TS narrows a const to its literal initializer, so
      // the inferred type here would have been only the default category.
      let resolvedCategory: ResearchItem['thesis_category'] = DEFAULT_THESIS_CATEGORY
      if (categoryText) {
        const matched = resolveThesisCategory(categoryText)
        if (matched) {
          resolvedCategory = matched
        } else {
          warnings.push(
            `Category "${categoryText}" was not recognised; saved as ${DEFAULT_THESIS_CATEGORY}.`,
          )
        }
      }

      return {
        payload: {
          title: entryTitle,
          author: entryAuthor,
          thesis_category: resolvedCategory,
          location: getExcelText(values, ['location']) || DEFAULT_LOCATION,
          program: getExcelText(values, ['program']) || DEFAULT_PROGRAM,
          year: resolvedYear,
          abstract: getExcelText(values, ['abstract']) || DEFAULT_ABSTRACT,
          keywords: getExcelText(values, ['keywords'])
            .split(/[,;|]/)
            .map((keyword) => keyword.trim())
            .filter(Boolean),
          // Always approved. The previous importer wrote 'approved' for any
          // unrecognised Status value, and nothing in the app could ever move an
          // entry out of 'pending' or 'rejected', so those rows were stuck
          // invisible to students forever.
          status: 'approved',
          file_url: getExcelText(values, ['file url', 'file_url']) || null,
        },
        warnings,
      }
    },
    [],
  )

  const importer = useExcelImport<ResearchPayload>({
    importInputRef,
    requiredHeaders: ['title', 'author'],
    buildRow: (values) => buildResearchRow(values),
    keyOf: (payload) =>
      `${payload.title.trim().toLowerCase()}|${payload.author.trim().toLowerCase()}`,
    existingKeys: () =>
      new Set(
        items.map((item) => `${item.title.trim().toLowerCase()}|${item.author.trim().toLowerCase()}`),
      ),
    commit: async (payloads) => {
      await researchService.createMany(payloads)
      showToast('Upload successful')
      reload()
    },
    noun: 'entry',
  })

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    setIsSaving(true)

    try {
      await researchService.create({
        title: title.trim(),
        author: author.trim(),
        thesis_category: thesisCategory,
        location: DEFAULT_LOCATION,
        program: DEFAULT_PROGRAM,
        year,
        abstract: DEFAULT_ABSTRACT,
        keywords: [],
        status: 'approved',
        file_url: null,
      })
    } catch (saveCause) {
      setFormError(getErrorMessage(saveCause, 'Failed to save the research entry.'))
      setIsSaving(false)
      return
    }

    setTitle('')
    setAuthor('')
    setThesisCategory(DEFAULT_THESIS_CATEGORY)
    setIsSaving(false)
    reload()
    showToast('Upload successful')
  }

  const openEditModal = (item: ResearchItem) => {
    setEditingItem(item)
    setEditTitle(item.title)
    setEditAuthor(item.author)
    setEditThesisCategory(item.thesis_category)
    setEditYear(item.year)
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
      await researchService.update(editingItem.id, {
        title: editTitle.trim(),
        author: editAuthor.trim(),
        thesis_category: editThesisCategory,
        year: editYear,
      })
    } catch (saveCause) {
      // Rendered inside the modal. Previously this error was set on shared state
      // that the modal never displayed, so it appeared behind the overlay.
      setEditError(getErrorMessage(saveCause, 'Failed to update the research entry.'))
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
      await researchService.remove(deletingItem.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the research entry.'))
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
        <h2>Thesis Management</h2>
        <p>Add and manage repository submissions.</p>
      </header>

      {toastMessage ? (
        <div className="toast-notification" role="status" aria-live="polite">
          {toastMessage}
        </div>
      ) : null}

      <Card
        title="Add Research Entry"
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
          <p className="error-text full-row" role="alert">
            {formError}
          </p>
        ) : null}
        <p style={{ fontSize: '0.875rem', color: '#666', marginBottom: '1rem', lineHeight: 1.5 }}>
          <strong>Excel format:</strong> the first worksheet needs a header row with{' '}
          <code>Title</code>, <code>Author</code>, <code>Category</code> (Undergraduate Nursing
          Thesis / Master of Arts in Nursing Thesis / Dissertation), and <code>Year</code>. A year
          column that Excel formatted as a date is read as the correct year. Unreadable values are
          corrected and reported before anything is saved. Maximum{' '}
          {MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.
        </p>
        <form onSubmit={submit} className="form-grid compact-admin-form">
          <label>
            Title
            <input required value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Author
            <input required value={author} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <label>
            Category
            <select
              value={thesisCategory}
              onChange={(event) =>
                setThesisCategory(event.target.value as ResearchItem['thesis_category'])
              }
            >
              {THESIS_CATEGORY_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Year
            <input
              type="number"
              min={MIN_ALLOWED_YEAR}
              max={MAX_ALLOWED_YEAR}
              required
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            />
          </label>
          <div className="actions full-row">
            <button className="btn" type="submit" disabled={isSaving || importer.isLoading}>
              {isSaving ? 'Saving...' : 'Add Research'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="Research Catalog">
        <div className="filters-grid" style={{ marginBottom: '0.75rem' }}>
          <label>
            Search
            <input
              type="search"
              value={queueSearch}
              onChange={(event) => setQueueSearch(event.target.value)}
              placeholder="Search title, author, year"
            />
          </label>
        </div>
        <div className="table-scroll-y">
          <DataTable
            columns={['Title', 'Category', 'Author/s', 'Year', 'Actions']}
            rows={filteredItems.map((item) => ({
              key: item.id,
              cells: [
                item.title,
                item.thesis_category,
                <AuthorCell key="author" author={item.author} stacked />,
                item.year,
                <div key="actions" className="table-actions">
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
            caption="Research catalog"
            loading={loading}
            error={error}
            emptyMessage="No research entries match this search."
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
              : `Import ${importer.plan?.valid.length ?? 0} entries`}
          </button>
        }
      >
        {importer.plan ? (
          <div>
            <p>
              <strong>{importer.plan.valid.length}</strong> entr(ies) ready to import.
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
        title="Edit Research Entry"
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
              Author/s
              <input required value={editAuthor} onChange={(event) => setEditAuthor(event.target.value)} />
            </label>
            <label>
              Category
              <select
                value={editThesisCategory}
                onChange={(event) =>
                  setEditThesisCategory(event.target.value as ResearchItem['thesis_category'])
                }
              >
                {THESIS_CATEGORY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Year
              <input
                type="number"
                min={MIN_ALLOWED_YEAR}
                max={MAX_ALLOWED_YEAR}
                required
                value={editYear}
                onChange={(event) => setEditYear(Number(event.target.value))}
              />
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deletingItem}
        title="Delete Research Entry"
        subject={deletingItem?.title || 'this research entry'}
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
