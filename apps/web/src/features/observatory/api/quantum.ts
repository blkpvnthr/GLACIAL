/**
 * Pure quantum-visualization math for the ATLAS Observatory.
 *
 * All functions are deterministic and side-effect-free so they can be unit-tested without a
 * renderer (quantum.test.ts) and reused by the R3F Q-sphere. NONE of this fabricates data — it
 * only transforms genuine ATLAS amplitudes/probabilities/phases into geometry and labels.
 *
 * Conventions (documented, mathematically consistent — directive §6):
 *  - Basis index is little-endian: bit k of the array index is qubit k. Ket strings are printed
 *    high-qubit-first: index 5 (0b101) over 3 qubits → |101⟩.
 *  - Q-sphere latitude is set by Hamming weight: |0…0⟩ (weight 0) at the north pole (+Y),
 *    |1…1⟩ (weight n) at the south pole (−Y); equal-weight states share a latitude ring and are
 *    spread evenly in longitude. Node colour encodes relative phase on a periodic wheel.
 */
import type { RunResult, ExecutionMode } from './types'

export type Complex = [number, number] // [re, im]

export function hammingWeight(i: number): number {
  let w = 0
  let v = i >>> 0
  while (v) { v &= v - 1; w++ }
  return w
}

/** n-bit string, high qubit first (qubit n-1 … qubit 0). */
export function basisBits(index: number, nQubits: number): string {
  let s = ''
  for (let k = nQubits - 1; k >= 0; k--) s += ((index >> k) & 1).toString()
  return s
}

export function ket(index: number, nQubits: number): string {
  return `|${basisBits(index, nQubits)}⟩`
}

export function magnitude(c: Complex): number {
  return Math.hypot(c[0], c[1])
}

/** |amp|^2. */
export function probabilityOf(c: Complex): number {
  return c[0] * c[0] + c[1] * c[1]
}

/** arg(amp) in radians, (−π, π]. */
export function phaseOf(c: Complex): number {
  return Math.atan2(c[1], c[0])
}

/** Map a phase in [−π, π] onto a periodic hue in [0, 360]. −π→0, 0→180, +π→360. */
export function phaseToHue(phase: number): number {
  return ((phase + Math.PI) / (2 * Math.PI)) * 360
}

/** HSL colour string for a phase (saturated, mid-light — readable in the light theme). */
export function phaseColor(phase: number, lightness = 52): string {
  return `hsl(${phaseToHue(phase).toFixed(1)}, 85%, ${lightness}%)`
}

export interface QSphereNode {
  index: number
  weight: number
  x: number
  y: number
  z: number
}

/** Fixed Q-sphere node positions for an n-qubit register (unit sphere). */
export function qSphereLayout(nQubits: number): QSphereNode[] {
  const dim = 1 << nQubits
  const byWeight: number[][] = Array.from({ length: nQubits + 1 }, () => [])
  for (let i = 0; i < dim; i++) byWeight[hammingWeight(i)].push(i)

  const nodes: QSphereNode[] = new Array(dim)
  for (let w = 0; w <= nQubits; w++) {
    const ring = byWeight[w]
    const theta = nQubits === 0 ? 0 : (Math.PI * w) / nQubits // polar angle from +Y
    const y = Math.cos(theta)
    const r = Math.sin(theta)
    ring.forEach((idx, j) => {
      // Offset single-state poles aside; spread rings evenly, nudging odd rings for legibility.
      const phi = ring.length > 1 ? (2 * Math.PI * j) / ring.length + (w % 2) * Math.PI / ring.length : 0
      nodes[idx] = { index: idx, weight: w, x: r * Math.cos(phi), y, z: r * Math.sin(phi) }
    })
  }
  return nodes
}

/**
 * Lay out a SPECIFIC set of basis indices (resource-aware top-k truncated states) using the same
 * latitude-by-Hamming-weight convention as {@link qSphereLayout}, WITHOUT allocating 2^n nodes.
 * Longitude is spread within the provided indices that share a Hamming weight. Used when ATLAS
 * returns only the retained highest-probability states for n > 12 qubits.
 */
export function qSphereLayoutFor(indices: number[], nQubits: number): QSphereNode[] {
  const byWeight = new Map<number, number[]>()
  for (const idx of indices) {
    const w = hammingWeight(idx)
    const ring = byWeight.get(w)
    if (ring) ring.push(idx)
    else byWeight.set(w, [idx])
  }
  const nodes: QSphereNode[] = []
  for (const [w, ring] of byWeight) {
    const theta = nQubits === 0 ? 0 : (Math.PI * w) / nQubits
    const y = Math.cos(theta)
    const r = Math.sin(theta)
    ring.forEach((idx, j) => {
      const phi = ring.length > 1 ? (2 * Math.PI * j) / ring.length + ((w % 2) * Math.PI) / ring.length : 0
      nodes.push({ index: idx, weight: w, x: r * Math.cos(phi), y, z: r * Math.sin(phi) })
    })
  }
  return nodes
}

/**
 * Classify how the observable information was produced, so the UI adapts honestly and never
 * shows a Q-sphere of invented amplitudes when only non-state data exists (directive §13).
 */
export function classifyExecutionMode(result: RunResult): ExecutionMode {
  if (result.measurement) return 'shot_sampled'
  const rep = (result.actual_representation || result.selected_representation || '').toLowerCase()
  if (rep.includes('density_matrix')) return 'density_matrix'
  if (rep.includes('mps') || rep.includes('matrix_product_state')) return 'matrix_product_state'
  if (result.optimization && result.n_qubits === 0) return 'classical_optimization'
  return 'statevector_simulation'
}
