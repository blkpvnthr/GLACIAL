# GLACIAL Execution Safety Model

Financial execution authority remains in **C-Engine**. GLACIAL orchestrates and displays; it
never bypasses C-Engine's risk, idempotency, or reconciliation.

## M1 posture — read-only
- No order submission, modification, or cancellation; no strategy deployment; no position
  liquidation; no brokerage-credential changes; no live-trading activation.
- The extracted order editor is visible but **non-submitting**; the backend's write routes
  return `403 write_disabled`; the read-only adapter has no write methods.
- Customer sessions are never connected to the owner's `account01`/`account02`.

## Defense layers (as features land)
1. **Backend authorization** — tenant membership + role + account ownership (M1).
2. **C-Engine chokepoint** — any order (future) flows through C-Engine's existing
   `CandidateRouter → OrderManager.submit` (native risk, idempotency, reconciliation). GLACIAL
   never creates a competing broker path. (The C-Engine inbox-bridge pattern from the dashboard
   work applies: enqueue → the lease-owning engine routes.)
3. **Paper vs live separation** — distinct credentials, endpoints, and deployment policies;
   a paper-qualified strategy is never auto-authorized for live.
4. **Platform-level mandatory safeguards** — non-overridable by user preferences; risk
   enforcement stays in C-Engine (native, fail-closed).
5. **Live gating** — eligible subscription + authorized live account + qualified strategy
   version + explicit user authorization + commercial/regulatory qualification. **Payment never
   bypasses deployment safeguards.** Live remains disabled until §31 requirements are satisfied.

## Automated-testing rule
Tests never place live orders. M1 tests use minted tokens + fixtures; no broker is touched.
