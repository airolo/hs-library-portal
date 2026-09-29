import { useState } from 'react'
import { AuthorCell } from '../../components/ui/AuthorCell'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { researchService } from '../../services/libraryService'
import type { ResearchItem } from '../../types/domain'

export const ResearchRepositoryPage = () => {
  const [query, setQuery] = useState('')
  const [thesisCategory, setThesisCategory] = useState<'' | ResearchItem['thesis_category']>('')
  const [yearInput, setYearInput] = useState('')

  const debouncedQuery = useDebouncedValue(query, 300)

  // `yearInput` is a string, so "0" stays distinguishable from "not set". The
  // previous `year || undefined` silently dropped a 0 and showed unfiltered
  // results while the input still displayed a value.
  const year =
    yearInput.trim() !== '' && Number.isFinite(Number(yearInput)) ? Number(yearInput) : undefined

  const { data, loading, error, reload } = useAsyncData(
    async () => {
      const rows = await researchService.list({
        query: debouncedQuery || undefined,
        year,
        // Students only ever see approved entries; the RLS policy enforces this
        // too, but filtering here keeps the request small.
        status: 'approved',
        thesisCategory: thesisCategory || undefined,
      })
      return [...rows].sort((a, b) => a.title.localeCompare(b.title))
    },
    `research|${debouncedQuery}|${year ?? ''}|${thesisCategory}`,
    'The research repository could not be loaded.',
  )

  const items = data ?? []

  return (
    <div className="page-grid">
      <header>
        <h2>Unpublished Materials</h2>
        <p>Search and filter thesis outputs by title, author, and year.</p>
      </header>

      <Card title="Filters">
        <div className="filters-grid">
          <label>
            Search by title, author, or abstract
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Start typing to search"
            />
          </label>
          <label>
            Category
            <select
              value={thesisCategory}
              onChange={(event) => setThesisCategory(event.target.value as '' | ResearchItem['thesis_category'])}
            >
              <option value="">All</option>
              <option value="Undergraduate Nursing Thesis">Undergraduate Nursing Thesis</option>
              <option value="Master of Arts in Nursing Thesis">Master of Arts in Nursing Thesis</option>
              <option value="Dissertation">Dissertation</option>
            </select>
          </label>
          <label>
            Year
            <input
              type="number"
              min={1900}
              max={2100}
              value={yearInput}
              onChange={(event) => setYearInput(event.target.value)}
            />
          </label>
        </div>
      </Card>

      <Card title="Research Repository">
        <div className="table-scroll-y">
          <DataTable
            columns={['Title', 'Category', 'Author/s', 'Year']}
            rows={items.map((item) => ({
              key: item.id,
              cells: [
                item.title,
                item.thesis_category,
                <AuthorCell key="author" author={item.author} stacked />,
                item.year,
              ],
            }))}
            caption="Research repository"
            loading={loading}
            error={error}
            emptyMessage="No research materials match these filters."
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
