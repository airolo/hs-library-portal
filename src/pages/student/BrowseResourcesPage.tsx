import { useState } from 'react'
import { AuthorCell } from '../../components/ui/AuthorCell'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { resourceService } from '../../services/libraryService'
import type { LibraryResource } from '../../types/domain'

export const BrowseResourcesPage = () => {
  const [search, setSearch] = useState('')
  const [resourceType, setResourceType] = useState<'' | 'book' | 'journal'>('')

  // Without debouncing every keystroke fired its own query, and a slow earlier
  // response could land after a newer one and show results for the wrong term.
  const debouncedSearch = useDebouncedValue(search, 300)

  // One query for the page instead of the previous two effects, which both ran
  // on mount and issued an identical duplicate request.
  const { data, loading, error, reload } = useAsyncData(
    () =>
      resourceService.list({
        query: debouncedSearch || undefined,
        resourceType: resourceType || undefined,
      }),
    `resources|${debouncedSearch}|${resourceType}`,
    'The catalogue could not be loaded.',
  )

  const resources = data ?? []

  return (
    <div className="page-grid">
      <header>
        <h2>Books and Journals</h2>
        <p>View books and journals available in OPAC and newly uploaded collections.</p>
      </header>

      <Card title="Catalog Filters">
        <div className="filters-grid">
          <label>
            Search by title, author, call number, or copyright
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Start typing to search"
            />
          </label>
          <label>
            Type
            <select
              value={resourceType}
              onChange={(event) => setResourceType(event.target.value as '' | 'book' | 'journal')}
            >
              <option value="">All</option>
              <option value="book">Book</option>
              <option value="journal">Journal</option>
            </select>
          </label>
        </div>
      </Card>

      <Card title="Books/Journals Available Catalog">
        <div className="table-scroll-y">
          <DataTable
            columns={['Title', 'Type', 'Author', 'Call Number', 'Copyright', 'Copies']}
            rows={resources.map((item: LibraryResource) => ({
              key: item.id,
              cells: [
                item.title,
                item.resource_type,
                <AuthorCell key="author" author={item.author} />,
                item.call_number || '-',
                item.copyright || '-',
                `${item.available_copies}/${item.total_copies}`,
              ],
            }))}
            caption="Library catalogue"
            loading={loading}
            error={error}
            emptyMessage="No books or journals match these filters."
          />
        </div>
        {error ? (
          <button type="button" className="btn outline" onClick={reload}>
            Try again
          </button>
        ) : null}
      </Card>
    </div>
  )
}
