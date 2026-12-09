import { describe, it, expect } from 'vitest'
import { filterSavedSummaries, savedSummaryTitle, parseExportFilename } from './savedLogic'
import type { SavedExperimentSummary } from './api/types'

function s(partial: Partial<SavedExperimentSummary>): SavedExperimentSummary {
  return {
    run_id: 'run-1', algorithm: null, qubits: null, evidence_hash: null,
    created_ms: null, status: null, kind: null, ...partial,
  }
}

describe('filterSavedSummaries', () => {
  const items = [
    s({ run_id: 'run-aaa', algorithm: 'qaoa' }),
    s({ run_id: 'run-bbb', algorithm: 'grover' }),
    s({ run_id: 'run-ccc', algorithm: null }),
  ]
  it('returns the list unchanged for an empty/whitespace query', () => {
    expect(filterSavedSummaries(items, '')).toHaveLength(3)
    expect(filterSavedSummaries(items, '   ')).toHaveLength(3)
    expect(filterSavedSummaries(items, null)).toHaveLength(3)
    expect(filterSavedSummaries(items, undefined)).toHaveLength(3)
  })
  it('matches case-insensitively on algorithm', () => {
    expect(filterSavedSummaries(items, 'QAOA').map((x) => x.run_id)).toEqual(['run-aaa'])
    expect(filterSavedSummaries(items, 'grov').map((x) => x.run_id)).toEqual(['run-bbb'])
  })
  it('matches case-insensitively on run_id', () => {
    expect(filterSavedSummaries(items, 'CCC').map((x) => x.run_id)).toEqual(['run-ccc'])
    expect(filterSavedSummaries(items, 'run-').map((x) => x.run_id)).toHaveLength(3)
  })
  it('tolerates a null algorithm without crashing', () => {
    expect(filterSavedSummaries(items, 'zzz')).toEqual([])
  })
})

describe('savedSummaryTitle', () => {
  it('uses algorithm + qubits', () => {
    expect(savedSummaryTitle(s({ algorithm: 'qaoa', qubits: 4 }))).toBe('qaoa · 4q')
  })
  it('falls back to kind, then "run", and "?q" for missing qubits', () => {
    expect(savedSummaryTitle(s({ algorithm: null, kind: 'optimization', qubits: 2 })))
      .toBe('optimization · 2q')
    expect(savedSummaryTitle(s({ algorithm: null, kind: null, qubits: null }))).toBe('run · ?q')
  })
})

describe('parseExportFilename', () => {
  it('parses a quoted filename', () => {
    expect(parseExportFilename('attachment; filename="run-123.json"', 'fb.json')).toBe('run-123.json')
  })
  it('parses an unquoted filename', () => {
    expect(parseExportFilename('attachment; filename=run-123.json', 'fb.json')).toBe('run-123.json')
  })
  it('falls back when the header is absent or unparseable', () => {
    expect(parseExportFilename(null, 'fb.json')).toBe('fb.json')
    expect(parseExportFilename('attachment', 'fb.json')).toBe('fb.json')
    expect(parseExportFilename(undefined, 'fb.json')).toBe('fb.json')
  })
})
