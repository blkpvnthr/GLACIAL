# Backward Compatibility Report (M2.5)

## Status: PRESERVED by non-modification (C-Engine registry refactor DESIGN-only)

M2 did **not** modify C-Engine. Therefore the existing production configuration is trivially,
fully preserved:
- `trade.py` / `trade2.py` entry points — unchanged.
- `account01` / `account02` — unchanged (OCI `cengine-oci-deploy-v2.1`, account01 active, PID stable).
- Environment variables, systemd services, persistence directories, per-account audit journals,
  market-data feed selection, execution + reconciliation behavior — all unchanged.
- The single-writer `runtime_ownership` lease — untouched.

No compatibility break occurred because no C-Engine code changed.

## When the registry refactor is implemented (future, isolated worktree)
The generalization of `instance_config` MUST remain backward-compatible:
- `account01`/`account02` continue to resolve exactly as today (the 2-account path becomes the default
  branch of a tenant-keyed resolver — additive, not a rewrite).
- A compatibility adapter maps the fixed accounts to registry records; existing env/systemd keep working.
- **Acceptance gate:** the full C-Engine regression suite (2200+ tests) must pass in the worktree, and
  account01/02 behavior must be byte-for-byte unchanged, before any production consideration. No
  unexplained regressions are accepted. Document any break.

## Why deferred this session
The refactor is globally coupled (M0: "the literal 2 is pervasive") and the regression suite needs the
native build in an isolated worktree. Rushing it risks the live trading engine. It is scoped as the
first task before M3, in a C-Engine integration worktree, not folded into GLACIAL commits.
