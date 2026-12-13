/**
 * Level-2 educational modules (§13) + financial (§15) and broader (§16) application sections.
 * DATA ONLY. Expanded for full coverage. Every application item is tagged with an honest status so
 * nothing prospective reads as implemented, and nothing implies quantum advantage or guaranteed
 * returns. Architecture roles (stated consistently): GLACIAL = financial-intelligence application;
 * C-Engine = adaptive financial decision-making/execution; ATLAS = computational-optimization +
 * scientific-computing infrastructure; STRIX = evidence-grounded scientific verification (NOT yet
 * integrated in the Observatory).
 */
import type { ApplicationItem, EducationalModule } from './types'

export const EDUCATIONAL_MODULES: EducationalModule[] = [
  {
    id: 'classical-vs-quantum',
    title: 'Classical vs quantum computing',
    body: [
      'Classical computers store information in bits that are definitely 0 or 1. Quantum computers use qubits, which before measurement hold a blend (superposition) of 0 and 1.',
      'This lets a quantum state represent many possibilities at once, and lets algorithms use interference to make the right answers more likely. A measurement, however, still returns a single classical result.',
      'ATLAS computes quantum behaviour by exact classical simulation — the physics shown is faithful, but it runs on ordinary hardware, not a physical quantum device.',
    ],
  },
  {
    id: 'optimization',
    title: 'Mathematical optimization',
    body: [
      'Optimization means searching for the best choice — the one that minimizes a cost or maximizes a benefit — among many possibilities, often subject to constraints.',
      'ATLAS offers exact methods (which check everything and prove the best answer for small problems) and heuristic methods (which search cleverly for good answers on larger problems). The comparative benchmark runs several on the same problem so you can see the trade-offs honestly.',
    ],
  },
  {
    id: 'qubits-and-states',
    title: 'Qubits and quantum states',
    body: [
      'A classical bit is always exactly 0 or 1. A qubit can hold a blend of 0 and 1 at the same time, described by two complex numbers called amplitudes — one for the 0 outcome and one for the 1 outcome.',
      'The complete description of a set of qubits is its quantum state: one amplitude for every possible combination of 0s and 1s. With n qubits there are 2ⁿ such combinations (basis states), so the amount of information in the state grows very fast.',
      'Each amplitude’s squared size is the probability of that outcome, and all the probabilities add up to 1. The Q-sphere draws each basis state as a node whose size reflects this probability and whose colour reflects the amplitude’s phase.',
    ],
  },
  {
    id: 'superposition',
    title: 'Superposition',
    body: [
      'Superposition is a qubit — or a whole register of qubits — being in several basis states at once rather than a single definite value. On the Q-sphere you see many nodes lit up instead of just one.',
      'Superposition is what lets a quantum state represent many possibilities simultaneously. It is not free parallel computation, though: a measurement still returns just one basis state, so the craft of a quantum algorithm is arranging the amplitudes so the wanted outcome is the likely one.',
    ],
  },
  {
    id: 'entanglement',
    title: 'Entanglement',
    body: [
      'Entanglement is a link between qubits so strong that the group cannot be described qubit-by-qubit — the state of one is bound up with the others. Measuring one qubit then immediately constrains what the others can be.',
      'A GHZ state is a clear example: only the all-zeros and all-ones outcomes appear, so measuring any single qubit as 0 means every qubit is 0. The State Inspector reports an entanglement entropy that is non-zero exactly when the qubits are genuinely entangled.',
    ],
  },
  {
    id: 'interference',
    title: 'Interference',
    body: [
      'Because amplitudes are complex numbers with a phase, two different paths that lead to the same outcome can add up (constructive interference, a bigger node) or cancel out (destructive interference, a smaller node), just like overlapping waves.',
      'Quantum algorithms are built on steering this interference so that wrong answers cancel and the right answer is reinforced. Grover’s search is the clearest case: each round uses interference to make the marked item’s node grow while the others shrink.',
    ],
  },
  {
    id: 'gates-and-circuits',
    title: 'Quantum gates and circuits',
    body: [
      'A quantum circuit is a sequence of quantum gates applied to the qubits. Gates are reversible operations that rotate or combine amplitudes — single-qubit gates such as H, X and the rotations, and multi-qubit gates such as CNOT that let qubits interact and become entangled.',
      'The order and choice of gates define the algorithm. The Observatory’s circuit view lists the genuine gates ATLAS applied, and the per-layer snapshots show how the quantum state changes step by step as the circuit runs.',
      'Circuit "depth" is roughly how many layers of gates run in sequence; deeper circuits can express more but are also harder to simulate and, on real hardware, more error-prone.',
    ],
  },
  {
    id: 'measurement',
    title: 'Quantum measurement',
    body: [
      'Measurement is the act of reading the qubits. It collapses the superposition to a single basis state, chosen at random with probability equal to that state’s squared amplitude (its node size on the Q-sphere).',
      'Because a single measurement returns only one outcome, you recover the full probability distribution by repeating the computation many times — "shots" — and tallying the results. The empirical frequencies approach the true probabilities as the number of shots grows.',
    ],
  },
  {
    id: 'simulation-vs-hardware',
    title: 'Simulation vs physical hardware',
    body: [
      'There are two very different things people mean by "running" a quantum algorithm: simulating it on an ordinary (classical) computer, or executing it on physical quantum hardware. ATLAS does the former — it computes the quantum state exactly with classical arithmetic.',
      'Exact simulation is faithful to the physics and free of hardware noise, which makes it ideal for teaching and verification. Its catch is cost: representing n qubits needs on the order of 2ⁿ numbers, so simulation is only practical for modest qubit counts.',
      'Physical quantum hardware does not pay that exponential memory cost, but it is noisy, limited and still maturing. The Observatory uses no physical quantum device and no paid provider; everything shown is simulated and labelled as such.',
    ],
  },
  {
    id: 'computational-complexity',
    title: 'Computational complexity',
    body: [
      'Computational complexity is about how the work a computation needs grows as the problem gets bigger. It is the honest yardstick for what is and is not practical.',
      'Exact quantum simulation scales as 2ⁿ in the number of qubits n — each extra qubit roughly doubles the memory and effort — which is exactly why the Observatory caps qubit counts. Likewise, exact enumeration of an optimization problem checks a number of candidates that grows combinatorially, so it is only used for small instances.',
      'Heuristics such as greedy search, simulated annealing and QAOA trade that guarantee away: they run on larger problems but return good, not-guaranteed-optimal solutions. Complexity is why those trade-offs exist.',
    ],
  },
  {
    id: 'scientific-verification',
    title: 'Scientific verification',
    body: [
      'A result is only useful if you can check it. For quantum simulations the Observatory compares the computed state against an exact mathematical reference and reports the numerical error, so you can see how faithful the simulation is.',
      'Each run also carries provenance (which algorithm, backend and inputs produced it) and an evidence hash — a fingerprint that lets an identical run be confirmed as reproduced byte-for-byte. Reproducibility supports trust; it is not by itself a proof of correctness.',
      'This verification is a LOCAL harness inside ATLAS. Independent, evidence-grounded verification by STRIX is a separate system and is NOT integrated into the Observatory yet; nothing shown here should be read as STRIX-verified.',
    ],
  },
]

/** §15 — how ATLAS optimization MAY support GLACIAL Financial Intelligence (clearly tagged). */
export const FINANCIAL_APPLICATIONS: ApplicationItem[] = [
  {
    title: 'Portfolio allocation',
    description:
      'A portfolio can combine many assets in many ways. Optimization can weigh combinations against objectives such as expected return, diversification and acceptable risk. This is an illustrative example of the kind of problem such methods address, not a live GLACIAL workflow, and it implies nothing about returns.',
    status: 'illustrative',
  },
  {
    title: 'Risk management',
    description:
      'Keeping a portfolio within risk limits — constraints on exposure, concentration or drawdown — can be framed as a constrained optimization. Shown here as an illustrative example of the problem shape; no live risk system is wired to ATLAS.',
    status: 'illustrative',
  },
  {
    title: 'Asset selection',
    description:
      'Choosing which assets to include from a large universe is a combinatorial choice similar to feature selection. Shown as an illustrative example of the kind of problem these solvers address, not a deployed selection system.',
    status: 'illustrative',
  },
  {
    title: 'Strategy-parameter optimization',
    description:
      'Adaptive decision-making and execution live in C-Engine; tuning a strategy’s parameters is an optimization problem that ATLAS methods could in principle support. This is a prospective integration, not something wired up in the Observatory, and it implies no performance benefit.',
    status: 'prospective',
  },
  {
    title: 'Feature selection',
    description:
      'Choosing which signals to feed a model is itself a combinatorial optimization — exactly the QUBO/feature-selection workload ATLAS can solve and that you can submit in the advanced workspace. This is the one demonstrated financial-shaped workload here.',
    status: 'demonstrated',
  },
  {
    title: 'Scenario analysis',
    description:
      'Exploring how choices fare across many market scenarios is a search/optimization problem. Shown as an illustrative example; no scenario engine is connected to ATLAS.',
    status: 'illustrative',
  },
  {
    title: 'Capital allocation',
    description:
      'Dividing capital across strategies or sleeves — the kind of allocation C-Engine is responsible for — can be posed as a constrained optimization. This is a prospective integration, not an implemented link, and nothing here implies better returns.',
    status: 'prospective',
  },
  {
    title: 'Risk-constrained decision-making',
    description:
      'Many financial decisions take the form "maximize benefit subject to risk limits" — a constrained optimization. Shown as an illustrative example of problem shape, not a deployed decision system.',
    status: 'illustrative',
  },
  {
    title: 'Computational resource allocation',
    description:
      'Assigning limited compute or budget across competing jobs is itself an allocation/optimization problem. Shown as an illustrative example of the breadth of these methods.',
    status: 'illustrative',
  },
]

/** §16 — broader decision-intelligence applications of the same computational capabilities. */
export const BROADER_APPLICATIONS: ApplicationItem[] = [
  {
    title: 'Scientific research',
    description: 'Quantum simulation and variational algorithms are active research tools; ATLAS demonstrates small, exact instances of them.',
    status: 'illustrative',
  },
  {
    title: 'Engineering design',
    description: 'Choosing design parameters to meet targets while respecting physical constraints is an optimization problem the same solvers address in principle.',
    status: 'illustrative',
  },
  {
    title: 'Logistics & scheduling',
    description: 'Routing, scheduling and assignment are classic combinatorial optimization problems the same solvers target.',
    status: 'illustrative',
  },
  {
    title: 'Supply chain',
    description: 'Deciding what to make, store and ship where is a large combinatorial optimization — a classic application area for these methods.',
    status: 'illustrative',
  },
  {
    title: 'Industrial systems',
    description: 'Scheduling machines, batches and maintenance to use capacity well maps onto combinatorial optimization.',
    status: 'illustrative',
  },
  {
    title: 'Energy distribution',
    description: 'Dispatching generation and balancing a grid under constraints is a well-known optimization problem the same methods target.',
    status: 'illustrative',
  },
  {
    title: 'Resource allocation',
    description: 'Dividing limited resources among competing demands to maximize value is a general optimization problem spanning many fields.',
    status: 'illustrative',
  },
]
