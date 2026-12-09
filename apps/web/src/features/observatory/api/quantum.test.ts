import { describe, it, expect } from 'vitest'
import {
  basisBits, ket, magnitude, phaseOf, probabilityOf, phaseToHue, qSphereLayout,
  qSphereLayoutFor, classifyExecutionMode, hammingWeight,
} from './quantum'
import type { RunResult } from './types'

describe('basis-state labelling (little-endian: bit k = qubit k)', () => {
  it('formats the index as an n-bit string, high qubit first', () => {
    expect(basisBits(0, 3)).toBe('000')
    expect(basisBits(1, 3)).toBe('001') // qubit0 = 1
    expect(basisBits(4, 3)).toBe('100') // qubit2 = 1
    expect(basisBits(7, 3)).toBe('111')
  })
  it('wraps in a ket', () => {
    expect(ket(5, 3)).toBe('|101⟩')
  })
  it('hamming weight counts set bits', () => {
    expect(hammingWeight(0)).toBe(0)
    expect(hammingWeight(7)).toBe(3)
    expect(hammingWeight(5)).toBe(2)
  })
})

describe('complex amplitude helpers', () => {
  it('magnitude and probability', () => {
    expect(magnitude([3, 4])).toBeCloseTo(5)
    expect(probabilityOf([3, 4])).toBeCloseTo(25)
    expect(magnitude([0, 0])).toBe(0)
  })
  it('phase via atan2 in radians', () => {
    expect(phaseOf([1, 0])).toBeCloseTo(0)
    expect(phaseOf([0, 1])).toBeCloseTo(Math.PI / 2)
    expect(phaseOf([-1, 0])).toBeCloseTo(Math.PI)
  })
})

describe('phase → hue (periodic color wheel over [-π, π])', () => {
  it('maps -π→0, 0→180, +π→360 degrees', () => {
    expect(phaseToHue(-Math.PI)).toBeCloseTo(0)
    expect(phaseToHue(0)).toBeCloseTo(180)
    expect(phaseToHue(Math.PI)).toBeCloseTo(360)
  })
})

describe('Q-sphere layout convention (latitude by Hamming weight)', () => {
  it('returns one unit-radius node per basis state', () => {
    const nodes = qSphereLayout(3)
    expect(nodes).toHaveLength(8)
    for (const n of nodes) {
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5)
    }
  })
  it('places |000…⟩ (weight 0) at the north pole and |111…⟩ (weight n) at the south pole', () => {
    const nodes = qSphereLayout(3)
    expect(nodes[0].y).toBeCloseTo(1, 5)   // weight 0 → +Y
    expect(nodes[7].y).toBeCloseTo(-1, 5)  // weight 3 → -Y
  })
  it('groups equal-weight states on the same latitude ring', () => {
    const nodes = qSphereLayout(3)
    // indices 1,2,4 all have weight 1 → identical y
    expect(nodes[1].y).toBeCloseTo(nodes[2].y, 6)
    expect(nodes[2].y).toBeCloseTo(nodes[4].y, 6)
    // but distinct longitudes (not all the same point)
    const same = nodes[1].x === nodes[2].x && nodes[1].z === nodes[2].z
    expect(same).toBe(false)
  })
})

describe('top-k layout for truncated large states (no 2^n allocation)', () => {
  it('places a retained GHZ pair (|0…0⟩, |1…1⟩) at the poles for n=14', () => {
    const nodes = qSphereLayoutFor([0, 16383], 14) // 16383 = 2^14 - 1
    expect(nodes).toHaveLength(2)
    const byIdx = Object.fromEntries(nodes.map((n) => [n.index, n]))
    expect(byIdx[0].y).toBeCloseTo(1, 5)      // weight 0 → north pole
    expect(byIdx[16383].y).toBeCloseTo(-1, 5) // weight 14 → south pole
    for (const n of nodes) expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5)
  })
  it('spreads equal-weight retained states to distinct longitudes', () => {
    const nodes = qSphereLayoutFor([1, 2, 4], 14) // three weight-1 states
    expect(nodes.every((n) => Math.abs(n.y - nodes[0].y) < 1e-9)).toBe(true)
    const distinct = new Set(nodes.map((n) => `${n.x.toFixed(4)},${n.z.toFixed(4)}`))
    expect(distinct.size).toBe(3)
  })
})

describe('execution-mode classification (honest, no fabrication)', () => {
  const base: RunResult = {
    n_qubits: 3, circuit: { n_qubits: 3, gates: [] },
    requested_backend: 'native', selected_backend: 'rust.statevector', executing_backend: 'rust.statevector',
    requested_representation: 'exact_statevector', selected_representation: 'exact_statevector',
    actual_representation: 'exact_statevector', precision: 'complex64',
    layers: [], final_state: { amplitudes: [], probabilities: [], phases: [], truncated: false },
    observables: {}, verification: null, cost_usd: 0, evidence_hash: null, provenance: '',
  }
  it('exact statevector', () => {
    expect(classifyExecutionMode(base)).toBe('statevector_simulation')
  })
  it('density matrix', () => {
    expect(classifyExecutionMode({ ...base, actual_representation: 'density_matrix' })).toBe('density_matrix')
  })
  it('mps', () => {
    expect(classifyExecutionMode({ ...base, actual_representation: 'matrix_product_state' })).toBe('matrix_product_state')
  })
  it('shot-sampled when a measurement is present', () => {
    const m = { requested_shots: 1024, executed_shots: 1024, counts: {}, frequencies: {}, basis: 'computational', seed: 7, sampling_uncertainty: null, max_total_variation_vs_exact: null }
    expect(classifyExecutionMode({ ...base, measurement: m })).toBe('shot_sampled')
  })
  it('classical optimization when there is no quantum state', () => {
    const opt = { trajectory: [{ iter: 0, objective: 1 }] }
    expect(classifyExecutionMode({ ...base, n_qubits: 0, optimization: opt })).toBe('classical_optimization')
  })
})
