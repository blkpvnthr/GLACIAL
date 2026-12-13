/**
 * Algorithm explanation registry (CP7.2 §10) — deterministic, versioned, keyed by ATLAS discovery
 * id. DATA ONLY. Expanded to cover every currently-discoverable ATLAS algorithm; unrecognized ids
 * fall back to a conservative metadata-driven entry (see education/index.ts), never an invented one.
 *
 * Accuracy + honesty are mandatory (reviewed): reflect the implemented Q-sphere/optimization
 * visualization, never imply quantum advantage or guaranteed financial returns, and state real
 * limitations (exact simulation cost 2ⁿ; p=1 QAOA quality; local-harness verification, not STRIX).
 */
import type { AlgorithmExplanation } from './types'

export const ALGORITHM_EXPLANATIONS: AlgorithmExplanation[] = [
  {
    id: 'qft',
    name: 'Quantum Fourier Transform',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Rewrites a quantum state into a form that exposes periodic structure and phase.',
    description:
      'The Quantum Fourier Transform is the quantum analogue of the discrete Fourier transform. It spreads information held in the qubits across their phases, turning patterns that repeat (periodicities) into features that later steps can read out.',
    purpose:
      'It is a core building block of many quantum algorithms (for example phase estimation and period finding), where revealing phase/periodic structure is the key step.',
    vizInterpretation:
      'On the Q-sphere you see the probability spread across many basis states while the node colours (phases) rotate in a regular pattern — the hallmark of the transform acting on the phases.',
    metrics:
      'The state stays normalized (Σ probability = 1). The Verification panel reports the numerical error of the simulated state against an exact reference.',
    expectedResults:
      'From the all-zeros input the QFT produces an equal-probability superposition with structured, graded phases.',
    applications: ['Period finding', 'Quantum phase estimation', 'Signal/structure analysis (as a subroutine)'],
    limitations:
      'Shown by exact classical simulation (cost grows as 2ⁿ, so qubit counts are bounded); it is a subroutine, not a standalone solver.',
    technical:
      'Maps |x⟩ ↦ (1/√N) Σ_k e^{2πi x k / N} |k⟩ with N = 2ⁿ, implemented with Hadamard and controlled-phase gates.',
  },
  {
    id: 'exact',
    name: 'Exact enumeration',
    family: 'classical optimization',
    isQuantum: false,
    summary: 'Evaluates every permitted candidate to find the provably best one in the search space.',
    description:
      'Exact enumeration checks all allowed configurations of the decision variables, scores each against the objective, and returns the best. Because it inspects the whole (bounded) search space, the result is a proven optimum within that space.',
    purpose:
      'Provides a ground-truth reference: a guaranteed-optimal answer that heuristic or quantum methods can be measured against.',
    vizInterpretation:
      'There is no quantum state, so no Q-sphere. The optimization workspace shows the final objective value, the chosen solution, and feasibility — enumeration reports a proven optimum rather than an iterative trajectory.',
    metrics:
      'Objective value is the best achievable in the search space; the optimality gap versus itself is 0; feasibility reflects satisfied constraints.',
    expectedResults: 'A single best configuration with optimality gap 0 (the exact optimum).',
    applications: ['Small combinatorial problems', 'Reference/benchmark optimum for other solvers', 'Validating heuristic solvers'],
    limitations:
      'Only tractable for small problems — the number of candidates grows combinatorially, so it does not scale to large search spaces.',
    technical: 'Brute-force argmin/argmax over the full feasible set of variable assignments.',
  },
  {
    id: 'qaoa_gradient',
    name: 'QAOA (gradient descent)',
    family: 'quantum optimization',
    isQuantum: true,
    summary: 'A parameterized quantum circuit tuned by gradient descent to search for good solutions.',
    description:
      'The Quantum Approximate Optimization Algorithm encodes a combinatorial problem into a short quantum circuit with adjustable angles. This variant adjusts those angles by gradient descent — using exact parameter-shift gradients — to lower the expected cost.',
    purpose:
      'To search for low-cost solutions of combinatorial problems (e.g. MaxCut, QUBO) by combining a quantum circuit with classical parameter tuning.',
    vizInterpretation:
      'This is a quantum-optimization workload: the Convergence view plots the genuine objective per iteration and the gradient norm; the returned solution is a bitstring assignment.',
    metrics:
      'Objective = expected cost; gradient norm → 0 near a stationary point; optimality gap compares the returned bitstring to the exact reference when available.',
    expectedResults:
      'At circuit depth p=1 it finds good (not always optimal) solutions; with the best-seen-iterate fix it matches the Nelder–Mead reference on the tested instances.',
    applications: ['Combinatorial optimization (MaxCut, QUBO)', 'Feature selection', 'Research into variational quantum algorithms'],
    limitations:
      'Depth-1 QAOA is a heuristic with no advantage guarantee; shown by exact simulation (bounded qubits); verified by a local harness, not independent STRIX.',
    technical:
      'Minimizes ⟨ψ(γ,β)|H_C|ψ(γ,β)⟩ for a QUBO→Ising cost Hamiltonian H_C; gradients via the parameter-shift rule; returns the best-seen parameter set.',
  },

  // ── Quantum experiments (prepared states / circuit algorithms; drive the Q-sphere) ──────────
  {
    id: 'ghz',
    name: 'GHZ state',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Prepares a maximally-entangled state where many qubits share one strongly-correlated outcome.',
    description:
      'A Greenberger–Horne–Zeilinger (GHZ) state puts every qubit into an equal, entangled blend of all-zeros and all-ones. The qubits are not independent: they behave as one linked system in which either every qubit reads 0 or every qubit reads 1.',
    purpose:
      'A standard demonstration of genuine multi-qubit entanglement, used to illustrate and test strong quantum correlations.',
    vizInterpretation:
      'On the Q-sphere only two nodes are lit — the all-zeros state |0…0⟩ at the top pole and the all-ones state |1…1⟩ at the bottom pole — each the same size (probability ≈ 1/2). Nothing in between is populated, which is the visual signature of this entangled state.',
    metrics:
      'The two outcomes carry ≈ 0.5 probability each (Σ probability = 1). The State Inspector reports a non-zero entanglement entropy, confirming the qubits cannot be described one at a time.',
    expectedResults:
      'Measuring any single qubit as 0 means all the others are 0; measuring 1 means all are 1 — perfectly correlated results.',
    applications: ['Entanglement demonstrations', 'Benchmarking and validating quantum hardware or simulators', 'Quantum error-correction and metrology research'],
    limitations:
      'Shown by exact classical simulation (cost grows as 2ⁿ, so qubit counts are bounded); it is a prepared reference state, not a solver for a problem.',
    technical: 'Prepares (|0…0⟩ + |1…1⟩)/√2 with one Hadamard followed by a chain of CNOT gates.',
  },
  {
    id: 'bell',
    name: 'Bell state',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Prepares the simplest two-qubit entangled pair — the textbook example of entanglement.',
    description:
      'A Bell state is the smallest entangled state: two qubits placed into an equal blend of |00⟩ and |11⟩. It is the two-qubit special case of the GHZ idea and the canonical starting point for explaining entanglement.',
    purpose:
      'A minimal, well-understood demonstration of entanglement between two qubits.',
    vizInterpretation:
      'On the Q-sphere two nodes are lit at equal size — |00⟩ at the top pole and |11⟩ at the bottom pole — while the |01⟩ and |10⟩ nodes stay empty. That pattern is the hallmark of the entangled pair.',
    metrics:
      'The two outcomes each carry ≈ 0.5 probability (Σ probability = 1); the reported entanglement entropy is non-zero.',
    expectedResults:
      'The two qubits always agree: both 0 or both 1, never one of each.',
    applications: ['Teaching entanglement', 'Quantum-teleportation and superdense-coding protocols (research/education)', 'Testing two-qubit operations'],
    limitations:
      'Shown by exact classical simulation; it is a prepared reference state, not a problem solver.',
    technical: 'Prepares (|00⟩ + |11⟩)/√2 with a Hadamard on the first qubit and a CNOT onto the second.',
  },
  {
    id: 'grover',
    name: "Grover's algorithm",
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Uses interference to raise the probability of a marked "answer" in an unstructured search.',
    description:
      'Grover’s algorithm searches an unstructured collection for an item that satisfies some condition. It repeatedly marks the wanted item with a phase flip and then reflects the whole state, so that constructive interference steadily concentrates probability onto the marked basis state while the others shrink.',
    purpose:
      'To find a marked item in an unstructured search space, and to demonstrate amplitude amplification driven by interference.',
    vizInterpretation:
      'On the Q-sphere the node for the marked answer grows larger with each Grover iteration while the other nodes shrink — a direct, visible picture of interference raising the wanted outcome’s probability.',
    metrics:
      'The marked state’s probability (its node size) rises toward — but, except in special cases, not exactly to — 1; Σ probability stays 1. Over-rotating past the optimal number of iterations makes it fall again.',
    expectedResults:
      'After roughly the optimal number of iterations, measuring the register most likely returns the marked item.',
    applications: ['Unstructured-search demonstrations', 'A building block inside larger quantum algorithms', 'Teaching amplitude amplification'],
    limitations:
      'In theory Grover needs about √N evaluations versus about N for an unstructured classical scan — a quadratic query reduction for idealized unstructured search only, and no help when the problem has structure or a direct formula. Here it is shown by exact classical simulation at small scale, which realizes no practical speed-up; no advantage over classical methods is claimed.',
    technical:
      'Alternates an oracle phase flip of the marked state with the diffusion operator 2|s⟩⟨s| − I; the optimal iteration count is ≈ (π/4)√N for N = 2ⁿ.',
  },
  {
    id: 'qpe',
    name: 'Quantum Phase Estimation',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Estimates the phase (angle) associated with a quantum operation acting on a chosen state.',
    description:
      'Quantum Phase Estimation reads out the phase that a unitary operation imparts to one of its eigenstates. It writes that angle into a register of qubits using controlled operations and an inverse Quantum Fourier Transform, so the answer can be measured as a binary fraction.',
    purpose:
      'A core subroutine wherever an eigenvalue or phase must be extracted — for example in period finding and in quantum-chemistry energy estimation.',
    vizInterpretation:
      'On the Q-sphere the readout register concentrates probability onto the basis state(s) whose bits encode the estimated phase; a phase that lands exactly on the grid shows a single dominant node, otherwise a cluster around the nearest values.',
    metrics:
      'The most-probable basis state, read as a binary fraction, is the phase estimate; more readout qubits give finer resolution. Σ probability stays 1.',
    expectedResults:
      'A measurement most likely returns the bits of the phase; estimation error shrinks as readout qubits are added.',
    applications: ['Period finding (a step in factoring algorithms)', 'Eigenvalue/energy estimation', 'As a subroutine in other quantum algorithms'],
    limitations:
      'Needs a good input eigenstate and enough readout qubits for precision; shown by exact classical simulation (bounded qubits). It is a subroutine, not a standalone application.',
    technical:
      'Applies controlled-U^{2^k} operations to a readout register then an inverse QFT; measuring yields an m-bit estimate of φ where U|ψ⟩ = e^{2πiφ}|ψ⟩.',
  },
  {
    id: 'qae',
    name: 'Quantum Amplitude Estimation',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'Estimates how much probability is tied to a marked outcome, using amplitude-amplification machinery.',
    description:
      'Quantum Amplitude Estimation aims to estimate the amplitude (and hence the probability) associated with a particular marked part of a quantum state. It builds on the same marking-and-reflection machinery as Grover’s algorithm and reads the result out with phase estimation. The precise variant used is defined by ATLAS.',
    purpose:
      'To estimate a probability or expectation encoded in a quantum state more directly than by repeated plain sampling.',
    vizInterpretation:
      'As a quantum workload it shows the genuine ATLAS-computed amplitudes, probabilities and phases on the Q-sphere; the readout portion concentrates on the basis states encoding the estimated amplitude.',
    metrics:
      'The reported estimate corresponds to the amplitude/probability of the marked outcome; Σ probability stays 1. Read the exact reported fields as ATLAS provides them.',
    expectedResults:
      'An estimate of the marked outcome’s probability, with accuracy improving as more readout precision is used.',
    applications: ['Estimating probabilities or expectations (research)', 'Monte-Carlo-style estimation studies', 'As a subroutine in larger algorithms'],
    limitations:
      'A specialized, less-common routine; the exact implemented variant and its guarantees are defined by ATLAS. Shown by exact classical simulation (bounded qubits); no practical advantage is claimed here.',
  },
  {
    id: 'durr_hoyer',
    name: 'Dürr–Høyer minimum finding',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'A Grover-based routine for finding the smallest-valued item in an unstructured list.',
    description:
      'The Dürr–Høyer algorithm searches for the minimum of a function over an unstructured set. It repeatedly uses Grover-style search with a running threshold: each round looks for an item better than the best found so far and updates the threshold. The precise implemented variant is defined by ATLAS.',
    purpose:
      'To locate a minimum-valued item in an unstructured search space using amplitude amplification.',
    vizInterpretation:
      'As a quantum workload it shows the genuine ATLAS-computed amplitudes, probabilities and phases on the Q-sphere; probability concentrates on the basis state(s) corresponding to the current best (smallest) candidate.',
    metrics:
      'The most-probable basis state corresponds to the best candidate found; Σ probability stays 1. Read the reported fields as ATLAS provides them.',
    expectedResults:
      'A candidate that is, with high probability, the minimum-valued item after enough rounds.',
    applications: ['Unstructured minimum/argmin search (research)', 'Teaching Grover-based subroutines'],
    limitations:
      'A specialized, less-common routine built on Grover search; its theoretical speed-up applies only to idealized unstructured search and is not realized here — it is shown by exact classical simulation at small scale. The exact implemented variant is defined by ATLAS.',
  },
  {
    id: 'vqe',
    name: 'Variational Quantum Eigensolver',
    family: 'quantum circuit',
    isQuantum: true,
    summary: 'A hybrid method that tunes a quantum circuit to approximate the lowest energy of a system.',
    description:
      'The Variational Quantum Eigensolver prepares a trial quantum state from a parameterized circuit (an "ansatz"), measures its energy against a Hamiltonian, and lets a classical optimizer adjust the parameters to push that energy down toward the system’s ground state.',
    purpose:
      'To approximate the lowest eigenvalue (ground-state energy) of a Hamiltonian — a common goal in quantum chemistry and materials research.',
    vizInterpretation:
      'Run as a quantum experiment, the Q-sphere shows the genuine amplitudes, probabilities and phases of the current trial state; as the classical optimizer updates the parameters the state — and its on-screen pattern — changes.',
    metrics:
      'The estimated energy (the measured expectation of the Hamiltonian) should decrease toward a minimum; it is an upper bound on the true ground-state energy. Σ probability stays 1.',
    expectedResults:
      'An approximate ground-state energy and the trial state that achieves it, as good as the chosen ansatz and optimizer allow.',
    applications: ['Quantum chemistry and materials research', 'Approximating ground-state energies', 'Studying variational quantum algorithms'],
    limitations:
      'Only approximate — the result is limited by the ansatz and can get stuck in poor local minima; there is no advantage guarantee. Shown by exact classical simulation (bounded qubits), verified by a local harness, not independent STRIX.',
    technical:
      'Minimizes ⟨ψ(θ)|H|ψ(θ)⟩ over circuit parameters θ with a classical optimizer; by the variational principle the result is ≥ the true ground-state energy.',
  },

  // ── Optimization algorithms (shown in the optimization workspace / Convergence view) ────────
  {
    id: 'greedy',
    name: 'Greedy heuristic',
    family: 'classical optimization',
    isQuantum: false,
    summary: 'Builds a solution quickly by always taking the locally-best next step.',
    description:
      'A greedy algorithm constructs a solution one decision at a time, each time making the choice that looks best right now, without reconsidering earlier choices. It is simple and fast but can settle on a locally-good solution that is not the global best.',
    purpose:
      'To get a quick, reasonable baseline solution and a fast point of comparison for other methods.',
    vizInterpretation:
      'There is no quantum state, so no Q-sphere. The optimization workspace shows the final objective value, the chosen solution and whether constraints are satisfied; any trajectory is short, because greedy construction does not iterate like a search.',
    metrics:
      'Objective value is the score of the greedy solution; the optimality gap (when an exact reference exists) shows how far above the proven optimum it is; feasibility reflects satisfied constraints.',
    expectedResults:
      'A feasible solution produced quickly, often good but not guaranteed optimal.',
    applications: ['Fast baselines', 'Warm-starting other optimizers', 'Problems where speed matters more than exactness'],
    limitations:
      'No optimality guarantee — it can be trapped in local optima and miss better solutions; quality depends heavily on the problem’s structure.',
    technical: 'Iteratively selects the locally-optimal increment under the objective until a complete solution is formed.',
  },
  {
    id: 'simulated_annealing',
    name: 'Simulated annealing',
    family: 'classical optimization',
    isQuantum: false,
    summary: 'A classical search that sometimes accepts worse moves to escape local optima, then "cools" to settle.',
    description:
      'Simulated annealing is a classical metaheuristic inspired by cooling metal. It wanders the search space accepting improvements and, with a probability set by a falling "temperature", occasionally worse moves too. Early on it explores widely; as the temperature drops it settles toward a good solution.',
    purpose:
      'To search large or rugged search spaces for good solutions while avoiding getting stuck in the first local optimum.',
    vizInterpretation:
      'There is no quantum state, so no Q-sphere. The Convergence view plots the genuine objective per iteration — often noisy early, as worse moves are accepted, then smoothing as it cools — alongside the returned solution and feasibility.',
    metrics:
      'Objective value is the best solution’s score; the trajectory shows progress over iterations; the optimality gap (if an exact reference exists) shows distance from the proven optimum.',
    expectedResults:
      'A good, often near-optimal solution; the outcome can vary with the random seed and cooling schedule, with no guarantee of the global optimum.',
    applications: ['Combinatorial optimization on larger instances', 'Rugged search spaces with many local optima', 'A heuristic baseline alongside exact methods'],
    limitations:
      'No optimality guarantee; results depend on the seed and cooling schedule, and poor settings can leave it stuck or slow. This is a classical method — it is not quantum annealing.',
    technical: 'Metropolis acceptance: a worse move of cost increase Δ is accepted with probability exp(−Δ/T), with temperature T decreasing on a cooling schedule.',
  },
  {
    id: 'qaoa',
    name: 'QAOA',
    family: 'quantum optimization',
    isQuantum: true,
    summary: 'A parameterized quantum circuit tuned by a classical optimizer to search for good combinatorial solutions.',
    description:
      'The Quantum Approximate Optimization Algorithm encodes a combinatorial problem into a short quantum circuit with a few adjustable angles. A classical optimizer repeatedly adjusts those angles to lower the circuit’s expected cost — a hybrid loop of a quantum circuit plus classical optimization. (A gradient-descent variant is listed separately as qaoa_gradient.)',
    purpose:
      'To search for low-cost solutions of combinatorial problems such as MaxCut and QUBO by combining a quantum circuit with a classical parameter search.',
    vizInterpretation:
      'Run as an /optimize workload this is a quantum-optimization problem, so the workspace shows the Convergence view — the genuine objective per iteration — not a Q-sphere; the returned solution is a bitstring assignment.',
    metrics:
      'Objective = expected cost at the current angles; the trajectory shows it falling over iterations; the optimality gap compares the returned bitstring to the exact reference when one is available.',
    expectedResults:
      'At shallow circuit depth (for example p=1) it finds good — not necessarily optimal — solutions; quality depends on depth, the problem and the classical optimizer.',
    applications: ['Combinatorial optimization (MaxCut, QUBO)', 'Feature selection', 'Research into variational quantum algorithms'],
    limitations:
      'Shallow-depth QAOA is a heuristic with no advantage guarantee; shown by exact classical simulation (bounded qubits); verified by a local harness, not independent STRIX.',
    technical:
      'Prepares |ψ(γ,β)⟩ by alternating a cost-Hamiltonian phase operator with a mixing operator, then classically minimizes ⟨ψ(γ,β)|H_C|ψ(γ,β)⟩ for a QUBO→Ising cost Hamiltonian H_C.',
  },
  {
    id: 'nelder_mead_multistart',
    name: 'Nelder–Mead (multi-start)',
    family: 'classical optimization',
    isQuantum: false,
    summary: 'A derivative-free classical optimizer run from several starting points to avoid local traps.',
    description:
      'Nelder–Mead is a classical optimization method that needs no gradients: it maintains a "simplex" of trial points and reshapes it — reflecting, expanding, contracting — to crawl downhill on the objective. The multi-start version repeats this from several random starting points and keeps the best result, reducing the chance of being trapped in one local optimum.',
    purpose:
      'To optimize fairly smooth objectives when gradients are unavailable or unreliable; here it serves as the reference optimizer for tuning QAOA parameters.',
    vizInterpretation:
      'There is no quantum state, so no Q-sphere. The Convergence view plots the genuine objective per iteration as the simplex moves; the best solution across all starts is reported with its feasibility.',
    metrics:
      'Objective value is the best found across starts; the trajectory shows each run’s progress; the optimality gap (if an exact reference exists) shows distance from the proven optimum.',
    expectedResults:
      'A good solution, more robust than a single-start run; still no guarantee of the global optimum.',
    applications: ['Derivative-free optimization', 'Tuning parameters of variational circuits (e.g. QAOA)', 'A reference or baseline optimizer'],
    limitations:
      'No optimality guarantee; it can stall on flat or noisy objectives and depends on the starting points. It is a local, derivative-free search made more robust by restarts, not a global solver.',
    technical: 'Downhill-simplex search (reflection / expansion / contraction / shrink) restarted from multiple seeds, returning the best converged point.',
  },
  {
    id: 'exact_pareto_enumeration',
    name: 'Exact Pareto enumeration',
    family: 'classical optimization',
    isQuantum: false,
    summary: 'Enumerates the search space to find the exact set of best trade-off solutions for competing objectives.',
    description:
      'When a problem has several competing objectives there is usually no single best answer but a set of "non-dominated" trade-offs — the Pareto frontier, where improving one objective means worsening another. This method checks the whole (bounded) feasible set and returns that exact frontier.',
    purpose:
      'To map the exact trade-off frontier for small multi-objective problems, giving a ground-truth reference for trade-off decisions.',
    vizInterpretation:
      'There is no quantum state, so no Q-sphere. The optimization workspace shows the set of Pareto-optimal solutions (the trade-off frontier) and their objective values, rather than a single optimum or an iterative trajectory.',
    metrics:
      'Each returned solution is non-dominated within the search space; because the whole space is checked, the frontier is exact (optimality gap 0 against itself); feasibility reflects satisfied constraints.',
    expectedResults:
      'The complete, provably-exact Pareto frontier for the (small) problem.',
    applications: ['Small multi-objective problems', 'A reference trade-off frontier for heuristic multi-objective solvers', 'Decision analysis with competing objectives'],
    limitations:
      'Only tractable for small problems — the feasible set grows combinatorially, so it does not scale; it is an exact reference, not a large-scale method.',
    technical: 'Brute-force scan of the feasible set, retaining the non-dominated (Pareto-optimal) assignments.',
  },
]
