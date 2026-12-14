/**
 * Scientific-interpretation content contracts (CP7.2). These are DATA-ONLY, deterministic,
 * versioned structures — a context-aware educational layer that explains the genuine computational
 * processes the Observatory is showing. No external AI service generates any of this; every entry
 * is authored, reviewed for scientific accuracy, and selected deterministically from ATLAS
 * capability-discovery + runtime metadata.
 *
 * Honesty rules baked into the content (enforced by review):
 *  - Accurately reflect the IMPLEMENTED visualization (see api/quantum.ts conventions).
 *  - Never imply quantum advantage, guaranteed returns, or production readiness.
 *  - Distinguish simulated vs physical, amplitude vs probability, relative vs global phase,
 *    complete vs truncated state, visual interpolation vs computed state evolution.
 *  - Distinguish demonstrated capability vs implemented integration vs prospective vs illustrative.
 */

export const EDUCATION_CONTENT_VERSION = 'observatory-education-1.0.0'

/** A context-aware explanation for one ATLAS algorithm (keyed by its discovery id). */
export interface AlgorithmExplanation {
  /** ATLAS algorithm id as discovered (e.g. "qft", "qaoa", "exact"). */
  id: string
  /** Human-readable name. */
  name: string
  /** Family hint ("quantum circuit", "quantum optimization", "classical optimization", …). */
  family: string
  /** True for quantum workloads (drives the Q-sphere); false for classical optimization. */
  isQuantum: boolean
  /** One-line plain-English summary (shown inline). */
  summary: string
  /** Plain-English description (a short paragraph). */
  description: string
  /** Why the computation is performed (computational purpose). */
  purpose: string
  /** What the on-screen visualization represents for THIS algorithm. */
  vizInterpretation: string
  /** How to read the numerical metrics this algorithm reports. */
  metrics: string
  /** Expected result characteristics. */
  expectedResults: string
  /** Honest, non-overclaiming practical applications. */
  applications: string[]
  /** Scientific limitations. */
  limitations: string
  /** Optional technical / mathematical formulation (Level-3). */
  technical?: string
}

/** A plain-English science concept (qubit, superposition, interference, …). */
export interface ConceptEntry {
  id: string
  term: string
  /** Level-1 plain-English explanation. */
  plain: string
  /** Optional Level-2 deeper explanation. */
  detail?: string
}

/** A single legend row tying a visual element to its genuine meaning. */
export interface LegendItem {
  id: string
  label: string
  meaning: string
}

/** A searchable glossary term. */
export interface GlossaryTerm {
  term: string
  definition: string
  aliases?: string[]
}

/** An expandable Level-2 educational module. */
export interface EducationalModule {
  id: string
  title: string
  /** Paragraphs of plain-but-accurate scientific prose. */
  body: string[]
}

/** An honest applications block (financial §15 / broader §16). Every item is explicitly tagged. */
export interface ApplicationItem {
  title: string
  description: string
  /** Honest status so nothing prospective reads as implemented. */
  status: 'demonstrated' | 'implemented' | 'prospective' | 'illustrative'
}
