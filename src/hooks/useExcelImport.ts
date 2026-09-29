import { useCallback, useState } from 'react'
import { readExcelRows, MAX_IMPORT_ROWS, type ExcelRow } from '../utils/excelImport'

export interface ImportRowResult<T> {
  /** Row is valid and should be inserted. */
  payload?: T
  /** Row is valid but a value had to be corrected. */
  warnings?: string[]
  /** Row cannot be inserted. `error` is shown to the admin. */
  error?: string
}

export interface ImportPlan<T> {
  valid: T[]
  coerced: string[]
  skipped: string[]
  duplicates: string[]
  truncated: boolean
}

export interface ImportFeedback {
  type: 'success' | 'error'
  message: string
  details: string[]
}

interface UseExcelImportOptions<T> {
  /**
   * Ref for the hidden file input, owned by the caller. The hook takes the ref
   * as input rather than creating and returning one, so that reading it during
   * render never happens (react-hooks/refs).
   */
  importInputRef: React.RefObject<HTMLInputElement | null>
  /** Column headers that must exist for the sheet to be considered valid. */
  requiredHeaders: string[]
  /** Converts one worksheet row into a payload, warnings, or an error. */
  buildRow: (values: ExcelRow, rowNumber: number) => ImportRowResult<T>
  /** Normalised key used to detect rows that already exist in the database. */
  keyOf: (payload: T) => string
  /** Already-persisted keys, so re-importing a workbook does not duplicate it. */
  existingKeys: () => Set<string>
  /** Inserts the validated payloads. Should be a single bulk insert. */
  commit: (payloads: T[]) => Promise<void>
  /** Singular noun used in the summary messages, e.g. "resource". */
  noun: string
}

const MAX_LISTED = 50

/**
 * Two-phase Excel import: parse and validate the whole workbook up front, show
 * the admin exactly what will happen, and only then write anything.
 *
 * Previously each row was inserted inside the loop, so a failure half way
 * through left unrecoverable partial state, per-row errors were collected and
 * then discarded, and the row numbers reported did not match the spreadsheet.
 */
export const useExcelImport = <T,>({
  importInputRef,
  requiredHeaders,
  buildRow,
  keyOf,
  existingKeys,
  commit,
  noun,
}: UseExcelImportOptions<T>) => {
  const [isLoading, setIsLoading] = useState(false)
  const [plan, setPlan] = useState<ImportPlan<T> | null>(null)
  const [feedback, setFeedback] = useState<ImportFeedback | null>(null)

  const openImportDialog = useCallback(() => {
    setFeedback(null)
    setPlan(null)
    importInputRef.current?.click()
  }, [importInputRef])

  const cancelImport = useCallback(() => {
    setPlan(null)
  }, [])

  const handleFileSelected = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      // Allow re-selecting the same file after a failed attempt.
      event.target.value = ''
      if (!file) return

      setIsLoading(true)
      setFeedback(null)
      setPlan(null)

      try {
        const { rows, truncated, headerRowNumber } = await readExcelRows(file, requiredHeaders)
        const seen = existingKeys()
        const valid: T[] = []
        const coerced: string[] = []
        const skipped: string[] = []
        const duplicates: string[] = []

        for (const row of rows) {
          const result = buildRow(row.values, row.rowNumber)

          if (result.error) {
            skipped.push(`Row ${row.rowNumber}: ${result.error}`)
            continue
          }

          if (!result.payload) {
            skipped.push(`Row ${row.rowNumber}: no data found.`)
            continue
          }

          const key = keyOf(result.payload)
          if (seen.has(key)) {
            duplicates.push(`Row ${row.rowNumber}: already exists in the system.`)
            continue
          }
          seen.add(key)

          result.warnings?.forEach((warning) => {
            coerced.push(`Row ${row.rowNumber}: ${warning}`)
          })
          valid.push(result.payload)
        }

        setPlan({ valid, coerced, skipped, duplicates, truncated })

        if (valid.length === 0) {
          setPlan(null)
          setFeedback({
            type: 'error',
            message: `No ${noun}s could be imported from this workbook.`,
            details: [
              ...(skipped.length > 0
                ? [`${skipped.length} row(s) were rejected. The first few reasons:`]
                : []),
              ...skipped.slice(0, MAX_LISTED),
              ...(duplicates.length > 0 ? [`${duplicates.length} row(s) were already in the system.`] : []),
              ...(headerRowNumber > 1
                ? [`Column headers were found on row ${headerRowNumber} of the worksheet.`]
                : []),
            ],
          })
        }
      } catch (error) {
        setFeedback({
          type: 'error',
          message: error instanceof Error ? error.message : 'Failed to read the Excel file.',
          details: [],
        })
      } finally {
        setIsLoading(false)
      }
    },
    [buildRow, existingKeys, keyOf, noun, requiredHeaders],
  )

  const confirmImport = useCallback(async () => {
    if (!plan) return
    if (plan.valid.length === 0) {
      setPlan(null)
      return
    }

    const payloads = plan.valid
    setIsLoading(true)

    try {
      await commit(payloads)

      const skippedCount = plan.skipped.length + plan.duplicates.length
      const summaryParts = [
        `Imported ${payloads.length} ${payloads.length === 1 ? noun : `${noun}s`}.`,
      ]
      if (skippedCount > 0) summaryParts.push(`Skipped ${skippedCount} row(s).`)
      if (plan.coerced.length > 0) summaryParts.push(`Corrected ${plan.coerced.length} value(s).`)

      setFeedback({
        type: 'success',
        message: summaryParts.join(' '),
        details: [
          ...(plan.truncated
            ? [`Only the first ${MAX_IMPORT_ROWS} data rows were read; the rest of the sheet was ignored.`]
            : []),
          ...plan.coerced,
          ...plan.duplicates,
          ...plan.skipped,
        ].slice(0, MAX_LISTED),
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? `The ${noun}s could not be saved: ${error.message}`
            : `The ${noun}s could not be saved.`,
        details: [],
      })
    } finally {
      setPlan(null)
      setIsLoading(false)
    }
  }, [commit, noun, plan])

  const dismissFeedback = useCallback(() => setFeedback(null), [])

  return {
    isLoading,
    plan,
    feedback,
    openImportDialog,
    handleFileSelected,
    confirmImport,
    cancelImport,
    dismissFeedback,
    maxListed: MAX_LISTED,
  }
}
