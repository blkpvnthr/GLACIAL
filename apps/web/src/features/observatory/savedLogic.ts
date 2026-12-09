/**
 * Pure, renderer-free helpers for the "Saved experiments" panel (unit-tested in
 * savedLogic.test.ts). They only reshape/filter genuine saved-experiment summaries and parse an
 * export filename — no fabrication, no network, no DOM.
 */
import type { SavedExperimentSummary } from './api/types'

/**
 * Case-insensitive substring filter on algorithm OR run_id — mirrors the backend's `q` filter so
 * the client can filter an already-loaded list without a round-trip. An empty/whitespace query
 * returns the list unchanged.
 */
export function filterSavedSummaries(
  items: SavedExperimentSummary[], q: string | null | undefined,
): SavedExperimentSummary[] {
  const needle = (q ?? '').trim().toLowerCase()
  if (!needle) return items
  return items.filter((s) =>
    (s.algorithm ?? '').toLowerCase().includes(needle) ||
    (s.run_id ?? '').toLowerCase().includes(needle))
}

/** A compact, honest row title, e.g. `qaoa · 4q`. Falls back to kind, then "run", then "?q". */
export function savedSummaryTitle(s: SavedExperimentSummary): string {
  const name = s.algorithm ?? s.kind ?? 'run'
  const q = s.qubits != null ? `${s.qubits}q` : '?q'
  return `${name} · ${q}`
}

/**
 * Parse the `filename` from a Content-Disposition header, falling back to `fallback` when absent
 * or unparseable. Quotes are optional per RFC 6266; we accept either form.
 */
export function parseExportFilename(
  contentDisposition: string | null | undefined, fallback: string,
): string {
  if (!contentDisposition) return fallback
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(contentDisposition)
  return m?.[1]?.trim() || fallback
}
