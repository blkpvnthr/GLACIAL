/**
 * Q-sphere educational content (CP7.2 §11) — authored to EXACTLY match the implemented
 * visualization in `api/quantum.ts` + `components/QSphere.tsx`. Every statement here is checked
 * against the real geometry/color/size conventions, so the legend never describes something the
 * renderer does not draw.
 *
 * Implemented conventions (the ground truth these explanations reflect):
 *  - Each node is one computational basis state |b⟩ (a possible measurement outcome).
 *  - Latitude is set by Hamming weight (number of 1s): |0…0⟩ at the top pole, |1…1⟩ at the bottom;
 *    equal-weight states share a latitude ring and are spread around it.
 *  - Node RADIUS ∝ √(probability) — a bigger node is a more likely measurement outcome.
 *  - Node COLOR encodes the RELATIVE phase arg(amplitude) on a periodic hue wheel (−π … +π).
 *  - The amplitude is a complex number [re, im]; its squared magnitude is the probability.
 *  - For >12 qubits only the highest-probability (top-k ≤ 64) states are shown; the omitted
 *    probability mass is disclosed and states are never renormalized.
 */
import type { ConceptEntry, LegendItem } from './types'

/** The interactive legend shown beside the Q-sphere — each row maps a visual to its genuine meaning. */
export const QSPHERE_LEGEND: LegendItem[] = [
  { id: 'node', label: 'A node', meaning: 'One possible measurement outcome — a basis state |b⟩ written as a bit per qubit.' },
  { id: 'size', label: 'Node size', meaning: 'Radius grows with √(probability): a larger node is more likely to be the measured result.' },
  { id: 'color', label: 'Node colour', meaning: 'The relative phase (the angle of the complex amplitude, −π to +π) on a periodic colour wheel.' },
  { id: 'latitude', label: 'Vertical position', meaning: 'How many qubits are 1: the all-zeros state |0…0⟩ sits at the top, all-ones |1…1⟩ at the bottom.' },
  { id: 'vector', label: 'Amplitude vector', meaning: 'The complex amplitude itself (length = √probability, direction = phase) whose square gives the probability.' },
  { id: 'truncation', label: 'Large systems', meaning: 'Above 12 qubits only the most-probable states are shown; the left-out probability is disclosed, never hidden or faked.' },
]

/** Plain-English science concepts for the Q-sphere + quantum basics (Level-1 plain, Level-2 detail). */
export const QSPHERE_CONCEPTS: ConceptEntry[] = [
  {
    id: 'bit-vs-qubit',
    term: 'Classical bit vs qubit',
    plain: 'A classical bit is either 0 or 1. A qubit can hold a blend of both at once until it is measured.',
    detail: 'That blend is described by two complex numbers (amplitudes) for 0 and 1. Measuring forces a single 0 or 1, with probabilities set by those amplitudes.',
  },
  {
    id: 'qubit',
    term: 'Qubit',
    plain: 'The basic unit of quantum information. Before measurement it carries a combination of 0 and 1.',
  },
  {
    id: 'quantum-state',
    term: 'Quantum state',
    plain: 'The complete description of what the qubits are doing right now — one complex amplitude for every possible combination of 0s and 1s.',
    detail: 'For n qubits there are 2ⁿ combinations (basis states). The state is the list of their amplitudes; the probabilities are the squared magnitudes and always sum to 1.',
  },
  {
    id: 'qsphere',
    term: 'The Q-sphere',
    plain: 'A 3-D map of the whole quantum state. Each dot is a possible outcome; its size is how likely it is and its colour is its phase.',
    detail: 'Dots are arranged by how many qubits are 1 (top = all zeros, bottom = all ones), so the overall shape shows at a glance where the probability lives.',
  },
  {
    id: 'basis-state',
    term: 'Basis state',
    plain: 'One specific combination of 0s and 1s, e.g. |101⟩ — a single possible measurement result.',
  },
  {
    id: 'superposition',
    term: 'Superposition',
    plain: 'A qubit (or a whole register) being in several basis states at once. On the Q-sphere you see many dots lit up instead of just one.',
    detail: 'Superposition is what lets a quantum computer represent many possibilities simultaneously — but a measurement still returns only one of them.',
  },
  {
    id: 'interference',
    term: 'Quantum interference',
    plain: 'Amplitudes can add up or cancel out, like overlapping waves. Algorithms use this to make wanted answers more likely and unwanted ones less likely.',
    detail: 'Because amplitudes are complex numbers with a phase (colour), two paths to the same outcome can reinforce (bigger node) or cancel (smaller node). Grover’s algorithm is built on this.',
  },
  {
    id: 'entanglement',
    term: 'Quantum entanglement',
    plain: 'When qubits become linked so that measuring one instantly tells you about the others. A GHZ state is a strong example.',
    detail: 'In the GHZ state |0…0⟩+|1…1⟩ only the all-zeros and all-ones dots are lit: measuring any qubit as 0 means every qubit is 0. The State Inspector reports the entanglement entropy.',
  },
  {
    id: 'measurement',
    term: 'Quantum measurement',
    plain: 'Looking at the qubits collapses the superposition to a single basis state. Which one you get is random, weighted by the probabilities (node sizes).',
    detail: 'Repeating a computation and measuring many times reproduces the probability distribution — that is what the Measurement panel’s shot sampling shows.',
  },
  {
    id: 'probability-vs-amplitude',
    term: 'Probability vs amplitude',
    plain: 'The amplitude is the underlying complex number; the probability is its squared magnitude. Node SIZE shows probability, node COLOUR shows the amplitude’s phase.',
  },
  {
    id: 'relative-vs-global-phase',
    term: 'Relative vs global phase',
    plain: 'Only phase DIFFERENCES between states are physically meaningful (and drive interference). A single overall phase shared by everything cannot be measured.',
    detail: 'The colour wheel shows each state’s phase; what matters is how the colours differ between nodes, not the absolute hue.',
  },
  {
    id: 'simulated-vs-physical',
    term: 'Simulated vs physical quantum computing',
    plain: 'ATLAS computes these states by exact classical simulation of the maths — not on physical quantum hardware. The physics is faithful; the execution is a simulator.',
    detail: 'Simulation is exact for small systems but its cost grows as 2ⁿ, which is why qubit counts are bounded. No physical quantum device or paid provider is used.',
  },
  {
    id: 'complete-vs-truncated',
    term: 'Complete vs truncated state',
    plain: 'Small systems show every basis state. Large ones show only the most likely states; the probability left out is stated explicitly.',
  },
  {
    id: 'interpolation-vs-computed',
    term: 'Animation vs computed evolution',
    plain: 'Smooth camera motion and transitions between snapshots are presentation only. The dots, sizes and colours are genuine ATLAS-computed values — never invented to fill in motion.',
  },
]
