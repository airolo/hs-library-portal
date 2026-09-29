import { format } from 'date-fns'

/**
 * A `date` column serialises as "2026-09-29", which `new Date()` parses as UTC
 * midnight. Formatting that in any negative-UTC-offset zone renders the previous
 * day, so date-only values are parsed as local dates instead.
 */
const parseDateValue = (value: string) => {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)

  if (dateOnly) {
    const [, year, month, day] = dateOnly
    return new Date(Number(year), Number(month) - 1, Number(day))
  }

  return new Date(value)
}

export const formatDate = (value: string | null) => {
  if (!value) {
    return '-'
  }

  const parsed = parseDateValue(value)
  return Number.isNaN(parsed.getTime()) ? '-' : format(parsed, 'MMM dd, yyyy')
}

export const formatDateTime = (value: string | null) => {
  if (!value) {
    return '-'
  }

  const parsed = parseDateValue(value)
  return Number.isNaN(parsed.getTime()) ? '-' : format(parsed, 'MMM dd, yyyy hh:mm a')
}

/**
 * Calendar date in the browser's own timezone.
 *
 * `toISOString().slice(0, 10)` returns the UTC date, so for a UTC+8 deployment
 * "today" was wrong from midnight until 08:00, and activity was filed against
 * the previous day.
 */
export const toLocalDateString = (date: Date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback
