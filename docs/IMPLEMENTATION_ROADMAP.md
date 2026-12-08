# GLACIAL Implementation Roadmap (revised)

GLACIAL integration milestones (distinct from C-Engine/STRIX/ATLAS internal milestones).
Each milestone beyond M1 requires separate authorization. Mandatory scientific/computational
deliverables are not removed — only sequenced by verified engineering constraints.

## Platform foundation
- **M1 — Independent GLACIAL foundation** ✅ (this milestone; local-qualified).
- **M2 — C-Engine adapter + tenant-aware account architecture** (refactor the hardcoded
  2-account model → tenant-keyed registry; wire FE→backend with tenant context; provision own
  Supabase project).
- **M3 — Declarative strategy specification + safe compiler** (product keystone).
- **M4 — Generalized spec-driven backtesting** (wrap C-Engine simulator/CV/holdout; PIT universe + calendar).

## Commercial strategy development
- M5 Conversational AI Strategy Lab · M6 Strategies + personal Memory · M7 Market Data + universe
  selection · M8 Interactive Risk Management · M9 Autonomous paper trading.

## STRIX track (may proceed independently after authorization)
- S1 financial verification · S2 scholarly ingestion + domain expansion · S3 verification event
  plane · S4 STRIX Scientific Observatory · S5 Silver evidence lakehouse qualification.

## ATLAS track (gated until M10 lands compiling to a tag)
- A1 M10 reconciliation + verified baseline · A2 persistent-worker IPC + versioned contracts ·
  A3 resource management + isolation · A4 C-Engine delegation · A5 adaptive optimization ·
  A6 telemetry event relay · A7 ATLAS Quantum Observatory.

## Integrated intelligence
- I1 Knowledge Base + Bronze lakehouse · I2 cross-engine evaluation · I3 scientific+computational
  qualification · I4 Gold institutional Memory.

## Commercial production qualification
- P1 subscription/entitlements · P2 security + regulatory qualification · P3 authorized live
  trading qualification · P4 commercial release candidate.

**Rule:** the commercial app is not blocked by incomplete scientific/computational features, but
those remain mandatory future deliverables (not silently removed). The final product is not
"complete" while mandatory STRIX/ATLAS deliverables are unimplemented.
