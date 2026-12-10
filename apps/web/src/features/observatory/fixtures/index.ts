/**
 * Genuine captured ATLAS RunRecords (verbatim REST `GET /runs/{id}.result` payloads from the
 * running engine — exact `rust.statevector` evolution, complex64 reference). They are REAL
 * computational output, bundled so the Observatory workstation is populated for offline dev and
 * so the Q-sphere can be exercised without a live backend. They are ALWAYS surfaced as explicit
 * "captured fixture / recorded playback" — never presented as a live run (directive: no fabrication).
 */
import type { RunRecord } from '../api/types'
import ghz from './atlas_run_ghz.json'
import qft from './atlas_run_qft.json'
import phase from './atlas_run_phase.json'

export const GHZ_RUN = ghz as unknown as RunRecord
export const QFT_RUN = qft as unknown as RunRecord
// Phase-sensitive capture: custom H·S on 1 qubit → (|0⟩ + i|1⟩)/√2. Independently-known complex
// amplitudes [0.7071, 0.7071i] with relative phases [0, π/2] — exercises genuine phase rendering.
export const PHASE_RUN = phase as unknown as RunRecord

export interface SampleRun {
  record: RunRecord
  label: string
  note: string
}

/** Bundled, genuine captured runs offered in the Experiment History as offline samples. */
export const SAMPLE_RUNS: SampleRun[] = [
  { record: GHZ_RUN, label: 'GHZ · 3 qubits', note: 'captured ATLAS fixture (exact statevector)' },
  { record: QFT_RUN, label: 'QFT · 3 qubits', note: 'captured ATLAS fixture (exact statevector)' },
  { record: PHASE_RUN, label: '|0⟩+i|1⟩ · 1 qubit', note: 'phase-sensitive capture (relative phase π/2)' },
]
