/**
 * Searchable scientific glossary (CP7.2 §13 Level-2). DATA ONLY; expanded to cover the terms used
 * across the Observatory. Definitions are plain-English and accurate; no overclaiming — nothing
 * implies quantum advantage, guaranteed returns or production readiness, and verification is
 * described as a LOCAL harness (not independent STRIX).
 */
import type { GlossaryTerm } from './types'

export const GLOSSARY: GlossaryTerm[] = [
  {
    term: 'Classical bit vs qubit',
    definition:
      'A classical bit is always exactly 0 or 1. A qubit can hold a blend (superposition) of both until it is measured, when it yields a single 0 or 1.',
    aliases: ['bit vs qubit'],
  },
  { term: 'Qubit', definition: 'The basic unit of quantum information; before measurement it holds a blend of 0 and 1.' },
  { term: 'Superposition', definition: 'A quantum system being in several basis states at once, with a complex amplitude for each.' },
  { term: 'Entanglement', definition: 'A link between qubits such that measuring one constrains the others; it cannot be described qubit-by-qubit.' },
  { term: 'Interference', definition: 'Amplitudes adding or cancelling like waves; algorithms steer it to raise wanted outcomes and suppress unwanted ones.' },
  { term: 'Amplitude', definition: 'The complex number attached to a basis state; its squared magnitude is that state’s measurement probability.' },
  {
    term: 'Phase',
    definition:
      'The angle of a complex amplitude. Only RELATIVE phase differences between states are physically meaningful and drive interference; a single GLOBAL phase shared by the whole state cannot be measured.',
    aliases: ['relative phase', 'global phase'],
  },
  { term: 'Measurement', definition: 'Reading a quantum state, which collapses it to one basis state at random, weighted by the probabilities.' },
  {
    term: 'Basis state',
    definition:
      'One specific combination of 0s and 1s for the qubits (e.g. |101⟩) — a single possible measurement outcome. n qubits have 2ⁿ basis states.',
    aliases: ['computational basis state'],
  },
  {
    term: 'Statevector',
    definition:
      'The full list of complex amplitudes, one per basis state, that completely describes a pure quantum state. For n qubits it has 2ⁿ entries.',
    aliases: ['state vector'],
  },
  {
    term: 'Hamiltonian',
    definition:
      'A mathematical object describing a system’s energy. Many algorithms encode a problem as a Hamiltonian and look for its lowest-energy state.',
  },
  {
    term: 'QUBO',
    definition:
      'Quadratic Unconstrained Binary Optimization — a cost function over 0/1 variables with linear and pairwise-quadratic terms.',
    aliases: ['quadratic unconstrained binary optimization'],
  },
  {
    term: 'Ising model',
    definition:
      'A model of ±1 "spin" variables with pairwise couplings and individual biases. QUBO problems map directly onto it, so it is a common way to express optimization cost functions.',
  },
  {
    term: 'Objective function',
    definition:
      'The quantity an optimizer tries to minimize (a cost) or maximize (a benefit). Each candidate solution gets a score from it.',
    aliases: ['cost function'],
  },
  {
    term: 'Gradient',
    definition:
      'The direction and rate of steepest change of a function. It points toward higher values; its negative points downhill toward lower values.',
  },
  {
    term: 'Gradient descent',
    definition:
      'An optimization method that repeatedly steps in the downhill (negative-gradient) direction to reduce an objective. It can settle at a local, not necessarily global, minimum.',
  },
  {
    term: 'Nelder–Mead',
    definition:
      'A classical, derivative-free optimizer that reshapes a simplex of trial points to crawl toward a minimum. Useful when gradients are unavailable; it is a local search with no global guarantee.',
    aliases: ['nelder-mead', 'downhill simplex'],
  },
  {
    term: 'Convergence',
    definition:
      'When an iterative method has settled so that further steps barely change the solution. The Observatory reports states such as "optimal", "converged", "budget_exhausted" or "failed".',
  },
  { term: 'Optimality gap', definition: 'How far a solution’s objective is from a known exact reference (0 means it matched the exact optimum).' },
  {
    term: 'Exact enumeration',
    definition:
      'Checking every allowed candidate to find the provably best one. Exact for small, bounded problems, but it does not scale — the number of candidates grows combinatorially.',
    aliases: ['brute force'],
  },
  {
    term: 'QAOA',
    definition:
      'Quantum Approximate Optimization Algorithm — a short parameterized quantum circuit whose angles a classical optimizer tunes to search for good combinatorial solutions. Shallow-depth QAOA is a heuristic with no advantage guarantee.',
    aliases: ['quantum approximate optimization algorithm'],
  },
  {
    term: 'VQE',
    definition:
      'Variational Quantum Eigensolver — a hybrid method that tunes a parameterized circuit with a classical optimizer to approximate a system’s lowest energy. The result is an upper bound on the true ground-state energy.',
    aliases: ['variational quantum eigensolver'],
  },
  {
    term: "Grover's algorithm",
    definition:
      'A quantum search that uses interference to amplify the probability of a marked item in an unstructured collection. Its theoretical speed-up applies only to idealized unstructured search and is not realized by classical simulation here.',
    aliases: ['grover search', 'amplitude amplification'],
  },
  {
    term: 'Quantum Fourier Transform',
    definition:
      'The quantum analogue of the discrete Fourier transform; it exposes periodic structure in a state’s phases and is a building block of algorithms such as phase estimation.',
    aliases: ['QFT'],
  },
  {
    term: 'GHZ state',
    definition:
      'A maximally-entangled multi-qubit state, (|0…0⟩ + |1…1⟩)/√2, in which every qubit reads the same value when measured.',
    aliases: ['greenberger-horne-zeilinger'],
  },
  {
    term: 'Bell state',
    definition: 'The simplest two-qubit entangled state, e.g. (|00⟩ + |11⟩)/√2 — the two qubits always agree when measured.',
    aliases: ['bell pair', 'epr pair'],
  },
  { term: 'Simulation', definition: 'Computing quantum behaviour exactly on a classical machine; faithful but with cost that grows as 2ⁿ.' },
  {
    term: 'Computational complexity',
    definition:
      'How the resources a computation needs (time or memory) grow with problem size. Exact simulation of n qubits needs on the order of 2ⁿ amplitudes, which is why qubit counts are bounded.',
  },
  {
    term: 'Scientific verification',
    definition:
      'Independently checking that computed results are correct — e.g. comparing a simulated state to an exact reference. In the Observatory this is a LOCAL verification harness, not independent STRIX verification.',
  },
  {
    term: 'Provenance',
    definition:
      'The recorded origin and history of a result — which algorithm, backend and inputs produced it — so an observation can be traced and reproduced.',
  },
  {
    term: 'Evidence hash',
    definition:
      'A compact fingerprint of a run’s inputs and outputs. Matching hashes indicate the same result was reproduced byte-for-byte; it supports reproducibility, it is not a proof of correctness.',
  },
  {
    term: 'Top-k truncation',
    definition:
      'For large states, showing only the k most-probable basis states (k ≤ 64 above 12 qubits). The omitted probability is disclosed and the shown states are never renormalized.',
    aliases: ['truncation'],
  },
  {
    term: 'Shots / measurement sampling',
    definition:
      'Running a computation and measuring repeatedly; the empirical frequencies of outcomes approximate the true probabilities, getting closer as the number of shots grows.',
    aliases: ['shots', 'measurement sampling'],
  },
]
