/**
 * Education resolver (CP7.2). Deterministic lookups over the authored registries. For an
 * unrecognized ATLAS algorithm id it returns a CONSERVATIVE metadata-driven fallback — it never
 * invents an explanation (directive §10).
 */
import { ALGORITHM_EXPLANATIONS } from './algorithms'
import { GLOSSARY } from './glossary'
import type { AlgorithmExplanation, GlossaryTerm } from './types'

export * from './types'
export { ALGORITHM_EXPLANATIONS } from './algorithms'
export { GLOSSARY } from './glossary'
export { QSPHERE_CONCEPTS, QSPHERE_LEGEND } from './qsphere'
export { EDUCATIONAL_MODULES, FINANCIAL_APPLICATIONS, BROADER_APPLICATIONS } from './modules'

const BY_ID = new Map(ALGORITHM_EXPLANATIONS.map((a) => [a.id, a]))

/** Metadata available from ATLAS discovery / the run record, used only for the fallback. */
export interface AlgorithmMeta {
  id: string
  description?: string | null
  family?: string | null
  isQuantum?: boolean
}

/**
 * Resolve the explanation for an algorithm id. Known ids return the authored entry; unknown ids get
 * a conservative fallback built ONLY from the metadata ATLAS actually provided — clearly flagged as
 * a generic description so nothing is fabricated.
 */
export function getAlgorithmExplanation(id: string | null | undefined, meta?: AlgorithmMeta): AlgorithmExplanation {
  const known = id ? BY_ID.get(id) : undefined
  if (known) return known
  const safeId = (id || meta?.id || 'unknown').toString()
  const quantum = meta?.isQuantum ?? false
  return {
    id: safeId,
    name: safeId,
    family: (meta?.family || (quantum ? 'quantum' : 'computational')).toString(),
    isQuantum: quantum,
    summary: meta?.description?.trim()
      ? meta.description.trim()
      : `A computational workload reported by ATLAS as "${safeId}".`,
    description:
      'This algorithm is not yet in the Observatory’s explanation registry, so only the information ATLAS itself reported is shown. No interpretation has been invented for it.',
    purpose: 'See the ATLAS-reported description above; a detailed plain-English explanation is not yet authored for this workload.',
    vizInterpretation: quantum
      ? 'If a quantum state is present, the Q-sphere shows its genuine amplitudes/probabilities/phases.'
      : 'This is treated as a classical workload; the optimization workspace shows its genuine metrics (no quantum state).',
    metrics: 'Numerical metrics are shown exactly as ATLAS reported them.',
    expectedResults: 'Not characterized in the registry for this workload.',
    applications: [],
    limitations: 'No authored interpretation exists yet; only genuine ATLAS-reported values are displayed.',
  }
}

/** Case-insensitive glossary search over term/definition/aliases. Empty query → all terms. */
export function searchGlossary(query: string): GlossaryTerm[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...GLOSSARY].sort((a, b) => a.term.localeCompare(b.term))
  return GLOSSARY.filter((t) =>
    t.term.toLowerCase().includes(q)
    || t.definition.toLowerCase().includes(q)
    || (t.aliases ?? []).some((a) => a.toLowerCase().includes(q)),
  ).sort((a, b) => a.term.localeCompare(b.term))
}
