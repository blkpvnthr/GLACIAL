# Declarative Strategy Specification — Architecture (M1 documents; M3 implements)

The declarative strategy spec is GLACIAL's **product keystone** and its principal commercial
gap (M0). It is documented in M1; the full schema + safe compiler are the next authorized
critical milestone (M3). **Do not begin compiler implementation until M3 is authorized.**

## Why net-new
C-Engine strategies are hardcoded Python classes (`strategies.py` + `*Config` + literal configs
in `trade.py`); there is **no serializable spec and no loader**. The "AI agent → spec →
backtest → deploy" flow requires a constrained, versioned specification and a safe compiler.

## Design
- **One immutable spec drives everything:** backtesting, risk evaluation, ATLAS optimization,
  STRIX implementation verification, paper trading, and (eventually) live. No separate
  backtest-vs-execution representations.
- **Draft schema:** `packages/schemas/strategy-spec.schema.json` — `universe` (static/dynamic/
  hybrid), `entry`/`exit` as Boolean composition over **allowlisted** indicators + operators
  (`>`, `<`, `crosses_above`, …), `sizing`, declarative `risk`, `session`, `execution`.
- **Safe compilation (hard constraints):** no arbitrary Python, no expression eval, no shell,
  no network, no credential access. The compiler maps the allowlisted spec onto C-Engine's
  existing `*Config`/`FAMILY_SPECS` primitives + a new per-strategy risk layer, and validates
  semantics (indicator availability, parameter bounds, session/fractional eligibility).
- **Spec-driven backtest service (M4):** wraps C-Engine's existing simulator + purged
  walk-forward + sealed-holdout + causality certification (`cengine/optimization`,
  `cengine/certification`), extended to run an arbitrary compiled spec (today it scores a
  fixed incumbent). Add a point-in-time universe (survivorship) + exchange calendar.
- **Versioning:** every spec is immutable + versioned; any logic/risk/universe/execution change
  creates a new version and triggers revalidation. Deployed strategies reference an immutable
  version. The AI agent never silently mutates an active strategy.

## Lifecycle
DRAFT → SPECIFICATION_VALIDATED → EVIDENCE_EVALUATED → BACKTESTED → OPTIMIZED →
OUT_OF_SAMPLE_EVALUATED → IMPLEMENTATION_VERIFIED → PAPER_ELIGIBLE → PAPER_DEPLOYED →
PAPER_QUALIFIED → LIVE_ELIGIBLE → LIVE_DEPLOYED (+ FAILED/REJECTED/PAUSED/STOPPED/ARCHIVED/
VERIFICATION_REQUIRED/REVALIDATION_REQUIRED; NOT_APPLICABLE/UNAVAILABLE for optional stages).
Separate state machines for dev / verification / computation / backtest / deployment / orders.
