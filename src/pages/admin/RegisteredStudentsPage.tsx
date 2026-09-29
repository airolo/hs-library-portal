import { useMemo, useState } from 'react'
import { ActionIconButton } from '../../components/ui/ActionIconButton'
import { Card } from '../../components/ui/Card'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { DataTable } from '../../components/ui/DataTable'
import { Modal } from '../../components/ui/Modal'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useAuth } from '../../hooks/useAuth'
import { profileService } from '../../services/libraryService'
import { formatDate, getErrorMessage } from '../../utils/format'
import type { Profile } from '../../types/domain'

export const RegisteredStudentsPage = () => {
  const { user: currentUser } = useAuth()

  // Every role is listed, not just students. The previous query filtered on
  // role = 'student', so promoting anyone to admin removed them from this table
  // with no way to demote them again -- and promoting your own account locked
  // you out of the portal entirely.
  const { data, loading, error, reload } = useAsyncData(
    () => profileService.listRegisteredStudents(),
    'profiles',
    'Registered accounts could not be loaded.',
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [programFilter, setProgramFilter] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const debouncedSearch = useDebouncedValue(searchQuery, 300)

  const [editingStudent, setEditingStudent] = useState<Profile | null>(null)
  const [editFullName, setEditFullName] = useState('')
  const [editProgram, setEditProgram] = useState('')
  const [editRole, setEditRole] = useState<Profile['role']>('student')
  const [editIsLoading, setEditIsLoading] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [deleteStudent, setDeleteStudent] = useState<Profile | null>(null)
  const [deleteIsLoading, setDeleteIsLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const rows = useMemo(() => data ?? [], [data])

  const programOptions = useMemo(
    () =>
      Array.from(new Set(rows.map((row) => row.program).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b),
      ),
    [rows],
  )

  const filteredRows = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()

    return rows.filter((row) => {
      const matchesSearch =
        !term ||
        row.full_name.toLowerCase().includes(term) ||
        row.email.toLowerCase().includes(term)
      const matchesProgram = !programFilter || (row.program || '') === programFilter
      const matchesRole = !roleFilter || row.role === roleFilter
      return matchesSearch && matchesProgram && matchesRole
    })
  }, [debouncedSearch, programFilter, roleFilter, rows])

  const openEditModal = (student: Profile) => {
    setEditingStudent(student)
    setEditFullName(student.full_name)
    setEditProgram(student.program || '')
    setEditRole(student.role)
    setEditError(null)
  }

  const closeEditModal = () => {
    if (editIsLoading) return
    setEditingStudent(null)
    setEditError(null)
  }

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingStudent) return

    setEditError(null)
    setEditIsLoading(true)

    try {
      await profileService.updateRegisteredStudent(editingStudent.id, {
        full_name: editFullName.trim(),
        program: editProgram.trim() || null,
        role: editRole,
      })
    } catch (saveCause) {
      setEditError(getErrorMessage(saveCause, 'Failed to update the account.'))
      setEditIsLoading(false)
      return
    }

    setEditingStudent(null)
    setEditIsLoading(false)
    reload()
  }

  const confirmDelete = async () => {
    if (!deleteStudent) return

    setDeleteIsLoading(true)
    setDeleteError(null)

    try {
      await profileService.removeRegisteredStudent(deleteStudent.id)
    } catch (deleteCause) {
      setDeleteError(getErrorMessage(deleteCause, 'Failed to delete the account.'))
      setDeleteIsLoading(false)
      return
    }

    setDeleteStudent(null)
    setDeleteIsLoading(false)
    reload()
  }

  return (
    <div className="page-grid">
      <header>
        <h2>Registered Accounts</h2>
        <p>View and manage account details for all registered users in the portal.</p>
      </header>

      <Card title="Registered Accounts">
        <div className="filters-grid" style={{ marginBottom: '0.75rem' }}>
          <label>
            Search
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search name or email"
            />
          </label>
          <label>
            Program
            <select value={programFilter} onChange={(event) => setProgramFilter(event.target.value)}>
              <option value="">All</option>
              {programOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Role
            <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">All</option>
              <option value="student">Student</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        </div>
        <div className="table-scroll-y">
          <DataTable
            columns={['Name', 'Email', 'Program', 'Role', 'Created On', 'Actions']}
            rows={filteredRows.map((row) => ({
              key: row.id,
              cells: [
                row.full_name,
                row.email,
                row.program || '-',
                <span key="role" className={`status-badge ${row.role === 'admin' ? 'status-review' : ''}`}>
                  {row.role === 'admin' ? 'Admin' : 'Student'}
                </span>,
                formatDate(row.created_at),
                <div key="actions" className="table-actions actions-nowrap">
                  <ActionIconButton
                    icon="edit"
                    label={`Edit ${row.full_name}`}
                    onClick={() => openEditModal(row)}
                  />
                  <ActionIconButton
                    icon="delete"
                    label={`Delete ${row.full_name}`}
                    variant="danger"
                    disabled={row.id === currentUser?.id}
                    onClick={() => {
                      setDeleteError(null)
                      setDeleteStudent(row)
                    }}
                  />
                </div>,
              ],
            }))}
            caption="Registered accounts"
            loading={loading}
            error={error}
            emptyMessage="No accounts match these filters."
          />
        </div>
      </Card>

      <Modal
        isOpen={!!editingStudent}
        title="Edit Registered Account"
        onClose={closeEditModal}
        onSubmit={saveEdit}
        submitLabel="Save Changes"
        submitIsLoading={editIsLoading}
        closeIsDisabled={editIsLoading}
      >
        {editingStudent && (
          <div className="form-grid">
            {editError ? (
              <p className="error-text" role="alert">
                {editError}
              </p>
            ) : null}
            {editingStudent.id === currentUser?.id ? (
              <p className="warning-text">
                This is your own account. Removing your admin role signs you out of the admin area
                on the next request.
              </p>
            ) : null}
            <label>
              Full Name
              <input
                required
                value={editFullName}
                onChange={(event) => setEditFullName(event.target.value)}
              />
            </label>
            <label>
              Program
              <input value={editProgram} onChange={(event) => setEditProgram(event.target.value)} />
            </label>
            <label>
              Role
              <select
                value={editRole}
                onChange={(event) => setEditRole(event.target.value as Profile['role'])}
              >
                <option value="student">Student</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        isOpen={!!deleteStudent}
        title="Delete Registered Account"
        subject={deleteStudent?.full_name || 'this account'}
        isLoading={deleteIsLoading}
        error={deleteError}
        warning="This permanently deletes the login account along with their suggestions, feedback reports, and borrowing history. It cannot be undone."
        onConfirm={confirmDelete}
        onClose={() => {
          if (deleteIsLoading) return
          setDeleteStudent(null)
          setDeleteError(null)
        }}
      />
    </div>
  )
}
