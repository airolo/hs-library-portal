import type * as XLSXTypes from 'xlsx'

export type ExcelRow = Record<string, unknown>

/** A worksheet row plus the 1-based row number it physically occupied. */
export interface ExcelRowRecord {
  /** 1-based row number in the spreadsheet, so error messages point at the right row. */
  rowNumber: number
  values: ExcelRow
}

/**
 * XLSX.read buffers and fully parses the whole file, so an untrusted upload can
 * lock up the tab. Admins only ever import catalogues, never huge workbooks.
 */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_ROWS = 5000

const ALLOWED_EXTENSIONS = ['.xlsx', '.xlsm', '.xlsb', '.xls', '.csv']

/** How many leading rows to scan when hunting for the real header row. */
const HEADER_SEARCH_DEPTH = 5

export class ExcelImportError extends Error {}

/**
 * Reduces a header to a comparable token by dropping every non-alphanumeric
 * character.
 *
 * The separator must be removed rather than collapsed to a space, otherwise
 * "Call Number" normalises to "call number" while "CallNumber" normalises to
 * "callnumber" and a spreadsheet written without spaces silently matches no
 * column at all.
 */
const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

const assertUsableFile = (file: File) => {
  const lowerName = file.name.toLowerCase()
  const hasAllowedExtension = ALLOWED_EXTENSIONS.some((extension) => lowerName.endsWith(extension))

  if (!hasAllowedExtension) {
    throw new ExcelImportError(
      `Unsupported file type. Please choose an Excel workbook (${ALLOWED_EXTENSIONS.join(', ')}).`,
    )
  }

  if (file.size === 0) {
    throw new ExcelImportError('The selected file is empty.')
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new ExcelImportError(
      `That file is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The limit is ${
        MAX_IMPORT_FILE_BYTES / (1024 * 1024)
      } MB.`,
    )
  }
}

const isBlankRow = (cells: unknown[]) =>
  cells.every((cell) => cell === null || cell === undefined || String(cell).trim() === '')

export interface ReadExcelResult {
  sheetName: string
  headerRowNumber: number
  rows: ExcelRowRecord[]
  /** True when the sheet had more data rows than MAX_IMPORT_ROWS. */
  truncated: boolean
}

/**
 * Reads the first worksheet as objects keyed by header name.
 *
 * The header row is located by scanning the first few rows, because catalogues
 * are routinely exported with a title/banner row above the real headers. Using
 * row 1 unconditionally made every row fail with "Title is required".
 *
 * `requiredHeaders` are header names that must all be present; the first row
 * matching them is treated as the header row.
 */
export const readExcelRows = async (file: File, requiredHeaders: string[] = []): Promise<ReadExcelResult> => {
  assertUsableFile(file)

  let workbook: XLSXTypes.WorkBook

  try {
    // Loaded on demand: xlsx is ~800 kB and only the admin import screens need
    // it, so keeping it in the main bundle shipped it to every student.
    const XLSX = await import('xlsx')
    workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  } catch {
    throw new ExcelImportError('That file could not be read as an Excel workbook.')
  }

  const sheetName = workbook.SheetNames[0]

  if (!sheetName) {
    throw new ExcelImportError('The workbook does not contain any worksheets.')
  }

  // header: 1 yields raw rows so we can locate the header row and keep the true
  // row numbers that the default object form discards. Blank rows must be
  // retained here (blankrows defaults to true) so that grid index + 1 still
  // equals the physical spreadsheet row; they are skipped when building records.
  const XLSX = await import('xlsx')
  const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: false,
  })

  const expected = requiredHeaders.map(normalizeHeader).filter(Boolean)
  const scanDepth = expected.length > 0 ? HEADER_SEARCH_DEPTH : 1

  let headerIndex = -1

  for (let index = 0; index < Math.min(scanDepth, grid.length); index += 1) {
    if (expected.length === 0) {
      headerIndex = index
      break
    }
    const candidate = grid[index].map((cell) => normalizeHeader(String(cell ?? '')))
    if (expected.every((header) => candidate.includes(header))) {
      headerIndex = index
      break
    }
  }

  if (headerIndex === -1) {
    const expectedLabel = expected.length > 0 ? ` a column named "${expected.join('", "')}"` : ''
    throw new ExcelImportError(
      `The header row could not be found. Row 1 of the first worksheet must contain${expectedLabel} as column headers, with no title or banner row above it.`,
    )
  }

  const headerCells = grid[headerIndex].map((cell) => String(cell ?? '').trim())

  const rows: ExcelRowRecord[] = []
  let truncated = false

  for (let index = headerIndex + 1; index < grid.length; index += 1) {
    const cells = grid[index]
    if (isBlankRow(cells)) continue

    if (rows.length >= MAX_IMPORT_ROWS) {
      truncated = true
      break
    }

    const values: ExcelRow = {}
    headerCells.forEach((header, columnIndex) => {
      if (header) {
        values[header] = cells[columnIndex] ?? ''
      }
    })

    rows.push({ rowNumber: index + 1, values })
  }

  return { sheetName, headerRowNumber: headerIndex + 1, rows, truncated }
}

const cellToText = (value: unknown) => {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim()
  return ''
}

const getCell = (values: ExcelRow, keys: string[]) => {
  const normalizedKeys = keys.map(normalizeHeader)

  for (const [key, value] of Object.entries(values)) {
    if (normalizedKeys.includes(normalizeHeader(key))) {
      return value
    }
  }

  return undefined
}

export const getExcelText = (values: ExcelRow, keys: string[]) => cellToText(getCell(values, keys))

const NUMERIC_TOKEN = /-?\d+(?:\.\d+)?/g

/**
 * Parses a single unambiguous number.
 *
 * The previous implementation stripped every non-numeric character and coerced
 * the remainder, which concatenated multiple numbers ("2020/2021" -> 20202021)
 * and turned any non-numeric cell into 0 -- and 0 is not nullish, so the
 * `?? fallback` at every call site silently never fired.
 */
export const getExcelNumber = (values: ExcelRow, keys: string[]): number | undefined => {
  const raw = getCell(values, keys)

  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.trunc(raw) : undefined
  }

  const text = cellToText(raw)
  if (!text) return undefined

  // Thousands separators are formatting noise; other separators are not.
  const cleaned = text.replace(/(\d),(\d{3})/g, '$1$2')
  const matches = cleaned.match(NUMERIC_TOKEN)

  if (!matches) return undefined

  // More than one distinct number is ambiguous ("5/10", "2020/2021", a date).
  if (new Set(matches).size > 1) return undefined

  const parsed = Number(matches[0])
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
}

export const MIN_ALLOWED_YEAR = 1900
export const MAX_ALLOWED_YEAR = new Date().getFullYear() + 1

/**
 * Reads a year, tolerating the date formatting Excel applies to year columns.
 * A "Year" cell that Excel rendered as "1/15/20" previously imported as 11520
 * (the digit-stripping parser read it as three separate numbers and joined them).
 */
export const getExcelYear = (values: ExcelRow, keys: string[]): number | undefined => {
  const raw = getCell(values, keys)
  const text = cellToText(raw)

  if (!text) return undefined

  if (raw instanceof Date) {
    return raw.getFullYear()
  }

  // Only treat as a date when it is not a plain 4-digit year.
  if (!/^\d{4}$/.test(text) && /[-/]/.test(text)) {
    const parsed = new Date(text)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.getFullYear()
  }

  return getExcelNumber(values, keys)
}
