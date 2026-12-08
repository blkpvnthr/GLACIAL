# GLACIAL Coordination Manifest

Canonical cross-repo integration state. GLACIAL consumes engines through versioned contracts
and **pins verified commits/tags — never auto-advancing branch HEADs**.

| Component | Repo / path | Pinned reference | Role | Status |
|---|---|---|---|---|
| GLACIAL | `/Users/blkpvnthr/GLACIAL` | `main` @ `glacial-m1-foundation-local` | product | M1 local |
| Trading dashboard source | `blkos-trading-dash` | `223a1393` (feature/cengine-trading-dashboard) | extracted into GLACIAL | extracted |
| C-Engine | `/Users/blkpvnthr/C-engine` | OCI deploy `cengine-oci-deploy-v2.1` (df4e678) | financial engine | read-only, preserved |
| C-Engine gateway | `opsgateway` (fronend worktree branch) | n/a (fixture mode in M1) | read-only observability | gated (BA to connect live) |
| STRIX | `/Users/blkpvnthr/STRIX` | `rc1-v0.1.0` (pin a real tag) | verification engine | documented, gated OFF, preserved |
| ATLAS | `/Users/blkpvnthr/Desktop/ATLAS` | `atlas-m9.1-checkpoint` (core); track `m10-integration` (IPC) | computation infra | documented, gated OFF, preserved |
| BLKPVNTHR.OS | `/Users/blkpvnthr/BLKPVNTHR-OS` | n/a | NOT a dependency | preserved, untouched |

## Concurrent-development awareness (observed in M0/M1)
- C-Engine `main` and STRIX/ATLAS branches auto-advance via a `.remember` daemon — **pin tags.**
- ATLAS has an active `m10-integration` branch + an agent worktree; the M0 compile-break was
  transient working-tree churn, now resolved at `c774e18`.
- BLKPVNTHR.OS and STRIX have many parallel worktrees (branch snapshots, not components).

## Guardrails
No GLACIAL change modifies, merges to, or pushes any canonical engine repo. Engine services are
not activated from GLACIAL. All integration is through the adapter boundaries in
`engines/adapters/*` behind feature gates.
