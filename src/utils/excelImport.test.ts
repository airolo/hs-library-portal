import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  ExcelImportError,
  getExcelNumber,
  getExcelText,
  getExcelYear,
  MAX_ALLOWED_YEAR,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  MIN_ALLOWED_YEAR,
  readExcelRows,
} from './excelImport'

/**
 * Regression tests for silent data corruption in the Excel importer.
 *
 * The original parser stripped every non-numeric character and coerced the
 * remainder, which produced three distinct failures, all verified by running the
 * old code:
 *
 *   Year "1/15/20"   -> 11520     (digit-stripping joined three separate numbers)
 *   Year "2020/2021" -> 20202021  (same cause)
 *   Total "N/A"      -> 0         (non-numeric became 0, and 0 is NOT nullish)
 *
 * The last one is the nastiest: because 0 is not nullish, the `?? fallback` at
 * every call site silently never fired, so a workbook with a blank
 * "Available Copies" column imported every book with available_copies = 0, which
 * the borrow check then rejected forever.
 */

const rowsTo = (values: Record<string, unknown>) => values

describe('getExcelYear', () => {
  it('reads a plain year', () => {
    expect(getExcelYear(rowsTo({ Year: 2020 }), ['year'])).toBe(2020)
    expect(getExcelYear(rowsTo({ Year: '2020' }), ['year'])).toBe(2020)
  })

  it('reads a year cell that Excel auto-formatted as a date', () => {
    // Previously imported as 11520, which the database accepted because `year`
    // was an unconstrained int.
    expect(getExcelYear(rowsTo({ Year: '1/15/20' }), ['year'])).toBe(2020)
    expect(getExcelYear(rowsTo({ Year: '2020-01-15' }), ['year'])).toBe(2020)
  })

  it('returns undefined for ambiguous or unreadable years', () => {
    expect(getExcelYear(rowsTo({ Year: '2020/2021' }), ['year'])).toBeUndefined()
    expect(getExcelYear(rowsTo({ Year: 'N/A' }), ['year'])).toBeUndefined()
    expect(getExcelYear(rowsTo({ Year: '' }), ['year'])).toBeUndefined()
    expect(getExcelYear(rowsTo({ Year: 'someday' }), ['year'])).toBeUndefined()
  })

  it('reads a real Date cell', () => {
    expect(getExcelYear(rowsTo({ Year: new Date(2021, 0, 1) }), ['year'])).toBe(2021)
  })

  it('surfaces a year the caller can range-check', () => {
    // The importer clamps using MIN/MAX_ALLOWED_YEAR, so those must be sane.
    expect(MIN_ALLOWED_YEAR).toBe(1900)
    expect(MAX_ALLOWED_YEAR).toBeGreaterThan(new Date().getFullYear())
  })
})

describe('getExcelNumber', () => {
  it('never returns 0 for a blank or unreadable cell', () => {
    // The single most important assertion in this file. 0 is not nullish, so it
    // defeats `?? fallback` at every call site.
    expect(getExcelNumber(rowsTo({ Copies: '' }), ['copies'])).toBeUndefined()
    expect(getExcelNumber(rowsTo({ Copies: '   ' }), ['copies'])).toBeUndefined()
    expect(getExcelNumber(rowsTo({ Copies: 'N/A' }), ['copies'])).toBeUndefined()
    expect(getExcelNumber(rowsTo({ Copies: 'TBD' }), ['copies'])).toBeUndefined()
  })

  it('preserves a genuine zero', () => {
    expect(getExcelNumber(rowsTo({ Copies: 0 }), ['copies'])).toBe(0)
    expect(getExcelNumber(rowsTo({ Copies: '0' }), ['copies'])).toBe(0)
  })

  it('rejects values with more than one distinct number', () => {
    // Previously "Total: 5/10" became 510.
    expect(getExcelNumber(rowsTo({ Copies: 'Total: 5/10' }), ['copies'])).toBeUndefined()
    expect(getExcelNumber(rowsTo({ Copies: '5/10' }), ['copies'])).toBeUndefined()
  })

  it('treats thousands separators as formatting', () => {
    expect(getExcelNumber(rowsTo({ Copies: '1,250' }), ['copies'])).toBe(1250)
    expect(getExcelNumber(rowsTo({ Copies: '12,345' }), ['copies'])).toBe(12345)
  })

  it('truncates fractional values', () => {
    expect(getExcelNumber(rowsTo({ Copies: 2.7 }), ['copies'])).toBe(2)
  })

  it('returns undefined when the column is absent', () => {
    expect(getExcelNumber(rowsTo({ Title: 'A' }), ['copies'])).toBeUndefined()
  })
})

describe('getExcelText', () => {
  it('trims and stringifies primitives', () => {
    expect(getExcelText(rowsTo({ Title: '  A  ' }), ['title'])).toBe('A')
    expect(getExcelText(rowsTo({ Title: 7 }), ['title'])).toBe('7')
  })

  it('returns an empty string for missing or blank cells', () => {
    expect(getExcelText(rowsTo({}), ['title'])).toBe('')
    expect(getExcelText(rowsTo({ Title: '' }), ['title'])).toBe('')
  })

  it('matches headers case- and separator-insensitively', () => {
    expect(getExcelText(rowsTo({ 'Call Number': 'QZ 4' }), ['call_number'])).toBe('QZ 4')
    expect(getExcelText(rowsTo({ 'call_number': 'QZ 4' }), ['call number'])).toBe('QZ 4')
    // No separator at all in the source header. This used to normalise to
    // "callnumber" while the candidate became "call number", so the column
    // silently matched nothing and every row reported "Title is required".
    expect(getExcelText(rowsTo({ CallNumber: 'QZ 4' }), ['call number'])).toBe('QZ 4')
    // getExcelText is the string accessor by design; numbers go through
    // getExcelNumber.
    expect(getExcelNumber(rowsTo({ 'TOTALCOPIES': 5 }), ['total copies'])).toBe(5)
    expect(getExcelNumber(rowsTo({ TotalCopies: 5 }), ['total_copies'])).toBe(5)
  })

  it('does not match a longer header against a shorter candidate', () => {
    // Guard against over-eager matching now that separators are dropped.
    expect(getExcelText(rowsTo({ YearProgram: 2020 }), ['year'])).toBe('')
  })
})

const workbookFile = (rows: unknown[][], name = 'test.xlsx') => {
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  const buffer = XLSX.write(
    { SheetNames: ['Sheet1'], Sheets: { Sheet1: sheet } },
    { type: 'buffer', bookType: 'xlsx' },
  )
  return new File([new Uint8Array(buffer as ArrayBuffer)], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

describe('readExcelRows', () => {
  it('finds the header row beneath a title/banner row', async () => {
    // Previously row 1 was always treated as the header, so every row failed
    // with "Title is required" and the admin got no explanation.
    const file = workbookFile([
      ['Health Sciences Library Holdings 2026'],
      [],
      ['Title', 'Year'],
      ['Thesis A', 2020],
    ])

    const result = await readExcelRows(file, ['title'])

    expect(result.headerRowNumber).toBe(3)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].values).toMatchObject({ Title: 'Thesis A' })
  })

  it('reports the true spreadsheet row for every record', async () => {
    // Blank rows are skipped, but the reported numbers must still point at the
    // physical rows. Using an array index here produced "Row N" for the wrong
    // row after any blank line.
    const file = workbookFile([
      ['Title', 'Year'],
      ['First', 2020],
      [],
      ['Third', 2022],
    ])

    const result = await readExcelRows(file, ['title'])

    expect(result.rows.map((row) => row.rowNumber)).toEqual([2, 4])
    expect(result.rows.map((row) => row.values.Title)).toEqual(['First', 'Third'])
  })

  it('does not treat a blank row as a validation failure', async () => {
    const file = workbookFile([['Title', 'Year'], ['A', 2020], ['', ''], ['B', 2021]])
    const result = await readExcelRows(file, ['title'])
    expect(result.rows).toHaveLength(2)
  })

  it('fails clearly when no header row can be found', async () => {
    const file = workbookFile([['Library Holdings 2026', '', 'Author'], ['A', '', 'Doe']])
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(ExcelImportError)
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(/header row could not be found/i)
  })

  it('rejects a workbook with no worksheets', async () => {
    const file = new File([new Uint8Array(10)], 'empty.xlsx')
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(ExcelImportError)
  })

  it('rejects an unsupported file type', async () => {
    const file = new File([new Uint8Array(10)], 'payload.html')
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(/unsupported file type/i)
  })

  it('rejects an empty file', async () => {
    const file = new File([new Uint8Array(0)], 'empty.xlsx')
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(/empty/i)
  })

  it('rejects a file over the size limit before parsing it', async () => {
    const file = new File([new Uint8Array(MAX_IMPORT_FILE_BYTES + 1)], 'huge.xlsx')
    await expect(readExcelRows(file, ['title'])).rejects.toThrow(/limit is/i)
  })

  it('caps the number of rows read and flags truncation', async () => {
    const rows: unknown[][] = [['Title']]
    for (let index = 0; index < MAX_IMPORT_ROWS + 25; index += 1) {
      rows.push([`Row ${index}`])
    }

    const result = await readExcelRows(workbookFile(rows), ['title'])

    expect(result.rows).toHaveLength(MAX_IMPORT_ROWS)
    expect(result.truncated).toBe(true)
  })
})
