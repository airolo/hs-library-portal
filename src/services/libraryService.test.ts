import { describe, expect, it } from 'vitest'
import { sanitizeSearchTerm } from './libraryService'

/**
 * The search box interpolates user input straight into a PostgREST `or=()`
 * filter. PostgREST parses the string as a filter expression, so unescaped
 * `,` `(` `)` or `.` can terminate the intended `ilike` clause and append
 * attacker-chosen conditions -- for example a query string could widen a
 * "my own suggestions" read into "everyone's suggestions".
 *
 * `%` and `_` are LIKE wildcards, so leaving them in silently turns a literal
 * search into a prefix match.
 */

describe('sanitizeSearchTerm', () => {
  it('leaves ordinary search text untouched', () => {
    expect(sanitizeSearchTerm('Harrison')).toBe('Harrison')
    expect(sanitizeSearchTerm('internal medicine')).toBe('internal medicine')
    expect(sanitizeSearchTerm('QZ 4 R635 2020')).toBe('QZ 4 R635 2020')
  })

  it('strips PostgREST filter separators', () => {
    // Each of these could otherwise close the ilike clause and open a new one.
    expect(sanitizeSearchTerm('a,b')).toBe('a b')
    expect(sanitizeSearchTerm('a(b)c')).toBe('a b c')
    expect(sanitizeSearchTerm('a.b')).toBe('a b')
    expect(sanitizeSearchTerm('a\\)or(id.eq.1')).toBe('a or id eq 1')
  })

  it('strips LIKE wildcards so a search stays literal', () => {
    expect(sanitizeSearchTerm('50%')).toBe('50')
    expect(sanitizeSearchTerm('a_b')).toBe('a b')
    expect(sanitizeSearchTerm('100%')).toBe('100')
  })

  it('strips backslashes used to escape the escape character', () => {
    expect(sanitizeSearchTerm('a\\b')).toBe('a b')
  })

  it('cannot be made to produce a filter separator', () => {
    // Property-style assertion: whatever the input, the output can never
    // contain a character that would change the parsed filter structure.
    const hostile = [
      ',or(id.not.is.null)',
      ').or(status.eq.approved',
      'a,id.eq.admin',
      '%',
      '_',
      '\\',
      '.,()%_\\',
      'x'.repeat(500) + ',injected.eq.1',
    ]

    for (const input of hostile) {
      const result = sanitizeSearchTerm(input)
      expect(result).not.toMatch(/[,()%_\\]/)
    }
  })

  it('collapses the resulting whitespace and trims', () => {
    expect(sanitizeSearchTerm('  a ,  b  ')).toBe('a b')
    expect(sanitizeSearchTerm(',,,,')).toBe('')
  })

  it('returns an empty string for input made entirely of special characters', () => {
    // Callers must treat this as "no filter" rather than as a match-all filter.
    expect(sanitizeSearchTerm('%_%_%')).toBe('')
    expect(sanitizeSearchTerm('()')).toBe('')
  })

  it('is idempotent', () => {
    const once = sanitizeSearchTerm('a,b(c)%d')
    expect(sanitizeSearchTerm(once)).toBe(once)
  })
})
