# M0 Reconciliation (accepted baseline + owner decisions)

The M0 assessment (`M0_REPOSITORY_ASSESSMENT.md`) is the accepted baseline. Owner decisions and
subsequent findings reconcile it as follows:

1. **STRIX scientific verification — retained (not descoped).** Financial verification is the
   first domain; scientific is a mandatory deliverable (`STRIX_DOMAIN_EXPANSION.md`).
2. **ATLAS — mandatory, gated (not optional).** Integration deferred until implementation
   blockers clear; role unchanged. M0's "working tree does not compile" is **resolved**:
   `m9.1-convergence` HEAD `c774e18` is clean (committed 14-member workspace); the M10
   service/optimize work is on the separate `m10-integration` branch (no tag yet). Pin
   `atlas-m9.1-checkpoint`; integrate via persistent-worker IPC (ADR-0006).
3. **Standalone GLACIAL repo — approved** at `/Users/blkpvnthr/GLACIAL`; engines preserved and
   consumed via versioned adapters.
4. **Strategy spec — pulled forward** to M3 (product keystone), ahead of AI Strategy Lab.
5. **Account model finding confirmed** — C-Engine is a hardcoded 2-account model; isolation
   primitives are excellent and will be refactored to a tenant-keyed registry in M2.
6. **Supabase own-project** — required (sharing the BLKPVNTHR.OS project is forbidden);
   provisioning is an external blocker.

No material M0 finding was contradicted; the "ATLAS won't compile" point is the one that changed
(now resolved). The directive's M0–M18 roadmap is reconciled in `IMPLEMENTATION_ROADMAP.md`.
