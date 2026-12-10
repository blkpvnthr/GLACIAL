# ATLAS Quantum Observatory — CP7 Release-Readiness Runbook

**Scope:** production-deployment PREPARATION for the GLACIAL ATLAS Quantum Observatory
(a web + backend app that visualizes *genuine* ATLAS quantum/optimization computation).

> **ACTIVATION GATE — read first.** These artifacts are **preparation only**. Nothing here
> starts, deploys, or activates a production service. **No production service may be started
> until explicit authorization is given.** Every `systemctl enable --now`, `docker run`, and
> `nginx reload` in this document is written as an instruction for a human operator to run
> *after* that authorization — not an action taken by building these files. External execution
> budget remains **$0.00**.

**Repos / branches**
- GLACIAL (web + backend): `/Users/blkpvnthr/GLACIAL` @ `feature/quantum-observatory`
- ATLAS (Rust compute): `/Users/blkpvnthr/Desktop/ATLAS` @ `feature/observatory-live-telemetry`

**Artifacts created for CP7** (all under `deploy/observatory/` unless noted):
| File | Purpose | Deliverable |
|---|---|---|
| `docs/observatory/DEPLOYMENT_CP7.md` | this runbook | all |
| `glacial-api.env.production.example` | backend env template (server-side secrets) | §1, §10 |
| `web.env.production.example` | web build env template (public values only) | §1, §10 |
| `Dockerfile.glacial-api` | GLACIAL backend image (ARM64) | §12 |
| `glacial-observatory-api.service` | systemd unit for the backend | §7 |
| `nginx-observatory.conf` | TLS reverse proxy: SPA + `/api/*` + `wss` | §4 |
| `README.md` | short index for the deploy dir | — |

**Reused ATLAS artifacts** (already present — do NOT duplicate): `ATLAS/deploy/Dockerfile`,
`ATLAS/deploy/atlas-service.service`, `ATLAS/deploy/atlas-service.env.example`,
`ATLAS/deploy/README.md`.

> **CP7 app-code hardening — IMPLEMENTED (supersedes the "follow-up" notes below).**
> The three app-code gaps this runbook originally flagged as follow-ups are now implemented in the
> backend and covered by pytest (145 backend tests pass) + live-verified:
> - **Resource-admission caps (§6):** `AdmissionCaps` in `adapters/atlas.py`, env-driven via
>   `GLACIAL_OBS_MAX_QUBITS` / `GLACIAL_OBS_RECORD_LAYERS_MAX_QUBITS` / `GLACIAL_OBS_MAX_SHOTS` /
>   `GLACIAL_OBS_MAX_STREAM_PACING_MS` (see `config.py`). Over-cap workloads are rejected with a
>   typed **400** BEFORE forwarding to ATLAS (qubits, record_layers-by-qubits, shots, stream pacing).
>   Defaults match ATLAS's own limits; tighten on OCI per §6. ATLAS also clamps stream pacing
>   (≤250ms, strided ≤120 points) server-side as defence in depth.
> - **Deep readiness (§5):** `GET /api/observatory/ready` probes BOTH ATLAS (`telemetry`) and the
>   persistence store; returns **503** until both are ready (the shallow `/ready` is unchanged).
> - **Versioned compatibility (§2):** `GET /api/observatory/version` returns the observatory contract
>   (`glacial-atlas-observatory-1.0.0`), the live ATLAS optimize contract (`atlas.optimize.v1`),
>   reachability, and the active admission caps — so a client can detect a mismatch.
>
> Still genuinely external / deferred: a durable Postgres store + a migration framework for
> `observatory_store.py` (SQLite is sufficient for the single-node OCI target), and memory-aware
> admission inside ATLAS (`crates/**`). These remain as noted in §3/§6.

---

## 0. Architecture recap (authoritative trust boundary)

```
Browser (React/Vite SPA, /quantum-observatory)
  │  HTTPS  /api/observatory/*        │  WSS  /api/observatory/runs/{id}/events?access_token=<jwt>
  ▼                                   ▼
nginx (:443, TLS) ── static SPA + reverse proxy ──┐
                                                  ▼
GLACIAL backend (FastAPI, 127.0.0.1:8080)  — verifies Supabase JWT; holds the ATLAS bearer
  token SERVER-SIDE; mints single-use WS tickets; enforces read-only + $0 admission; owns
  the durable SQLite saved-experiment store
  │  REST http://127.0.0.1:8099/api/v1/*   │  WS (ticket) ws://127.0.0.1:8099/...
  ▼
ATLAS atlas-serve (Rust, 127.0.0.1:8099, LOOPBACK ONLY) — authoritative compute, sim-only, $0
```

**Invariants the deployment must preserve:**
1. The browser NEVER receives `ATLAS_BASE_URL` or `ATLAS_API_TOKEN`. They live only in the
   backend env (`glacial_api/config.py` → `HttpAtlasTransport`).
2. ATLAS (`:8099`) is bound to loopback / a private subnet and is NEVER proxied to the public
   internet. `nginx-observatory.conf` deliberately has no `:8099` location.
3. The browser talks ONLY to GLACIAL, over `/api/observatory/*` (REST) and the single WS route.
4. Everything is read-only and zero-cost: the adapter whitelists experiment fields and rejects
   any `budgets`/`allow_physical`/brokerage field; ATLAS independently rejects nonzero spend.

---

## 1. Production environment configuration

Two templates, strictly separated by trust side:

- **Backend (server-side, secrets allowed):** `deploy/observatory/glacial-api.env.production.example`
  → install as `/etc/glacial/glacial-api.env` (mode `0600`, owned by `glacial`). Sets real
  Supabase (`GLACIAL_SUPABASE_URL`/`_AUDIENCE`/optional JWKS/HS256), the server-side
  `ATLAS_BASE_URL` + `ATLAS_API_TOKEN`, `GLACIAL_OBSERVATORY_DB`, CORS allowlist, and the
  safety rails (`GLACIAL_READ_ONLY=1`, `GLACIAL_FIXTURE_MODE=0`). The **dev bypass**
  (`GLACIAL_DEV_ALLOW_ANON`) is left **unset** — see §10.
- **Web (build-time, PUBLIC only):** `deploy/observatory/web.env.production.example`
  → copy to `apps/web/.env.production` for `vite build`. Contains only `VITE_*` values
  (public Supabase URL + anon key). **No `VITE_DEV_AUTH_BYPASS`** — see §10.

Source of truth for every backend variable: `glacial_api/config.py::load_settings`. Confirmed
mappings: `GLACIAL_SUPABASE_URL`, `GLACIAL_SUPABASE_AUDIENCE`, `GLACIAL_SUPABASE_JWKS_URL`,
`GLACIAL_SUPABASE_HS256_SECRET`, `GLACIAL_ALLOWED_ORIGINS`, `ATLAS_BASE_URL`, `ATLAS_API_TOKEN`,
`GLACIAL_OBSERVATORY_DB`, `GLACIAL_READ_ONLY`, `GLACIAL_FIXTURE_MODE`, `GLACIAL_DEV_ALLOW_ANON`,
`GLACIAL_REAUTH_MAX_AGE_SECONDS`, `GLACIAL_ALLOW_LIVE_ACTIVATION`.

> Production defaults worth stating explicitly: `ATLAS_API_TOKEN` defaults to `"dev"` and
> `ATLAS_BASE_URL` to `http://127.0.0.1:8099` in code. The token default is UNSAFE for prod —
> it MUST be overridden with a long random secret that matches `/etc/atlas/atlas-service.env`.

---

## 2. Versioned API compatibility (`glacial-atlas-observatory-1.0.0` ↔ `atlas.v1`)

Three version identities are in play:

| Identity | Value (verified in source) | Where |
|---|---|---|
| GLACIAL ↔ browser contract | `glacial-atlas-observatory-1.0.0` | `apps/web/src/features/observatory/api/types.ts` (`OBSERVATORY_CONTRACT_VERSION`) |
| ATLAS wire schema | `atlas.v1` | ATLAS `crates/atlas-service/src/model.rs` (`SCHEMA_VERSION`), served at `/api/v1/version.contract` |
| ATLAS optimize contract | `atlas.optimize.v1` | ATLAS `crates/atlas-optimize/src/contract.rs` (`CONTRACT_VERSION`), served at `/api/v1/version.optimize_contract` |

The REST surface is versioned by the `/api/v1` path prefix (applied in `HttpAtlasTransport`).
ATLAS exposes `GET /api/v1/version` → `{engine, version, contract:"atlas.v1",
optimize_contract:"atlas.optimize.v1", rust_native:true}`.

**Compatibility story for operators:**
- **Pin, don't float.** Deploy a specific ATLAS build and record its `/api/v1/version` output in
  the release notes. Health-gate the deploy (§5, §11) on the expected `version`/`contract`.
- **The GLACIAL contract (`1.0.0`) mirrors `atlas.v1`.** If a future ATLAS build changes
  `contract` away from `atlas.v1`, treat it as a breaking change: do NOT promote until the
  GLACIAL web contract (`types.ts`) and backend adapter are reconciled and the version constant
  is bumped.

**Mismatch detection — current reality + gap (follow-up for the app owners):**
- Today the web client holds `OBSERVATORY_CONTRACT_VERSION` as a *constant* and does not fetch
  or compare ATLAS's `/version`. The backend does not currently re-expose ATLAS `/version` to
  the browser (there is no `/api/observatory/version` route; `app.py` does not proxy it).
- **Recommended follow-up (app code, not in CP7 scope):** add a backend `GET
  /api/observatory/version` that returns ATLAS `/api/v1/version` alongside the backend's own
  contract id, and have the web client compare them on load and surface a clear banner on
  mismatch (expected `atlas.v1` / `atlas.optimize.v1` / `glacial-atlas-observatory-1.0.0`).
  Until then, mismatch is caught only by the operator's pin + health-gate.

---

## 3. Persistent storage + migrations

**What persists, and where.** `glacial_api/observatory_store.py` is a stdlib-`sqlite3` store (WAL
mode, `synchronous=NORMAL`, single shared connection guarded by a `threading.Lock`). Path from
`GLACIAL_OBSERVATORY_DB` (default `./state/observatory.sqlite` — override to an absolute,
backed-up path in prod, e.g. `/var/lib/glacial/observatory.sqlite`).

Schema (single table — the authoritative RunRecord a user chose to keep):
```sql
CREATE TABLE IF NOT EXISTS saved_experiments (
    owner         TEXT    NOT NULL,   -- always principal.user_id (owner-scoped)
    run_id        TEXT    NOT NULL,
    algorithm     TEXT,
    qubits        INTEGER,
    request_json  TEXT    NOT NULL,   -- the stored request (replay/rerun source)
    record_json   TEXT    NOT NULL,   -- the genuine RunRecord fetched from ATLAS
    evidence_hash TEXT,
    created_ms    REAL,
    PRIMARY KEY (owner, run_id)
);
```

**Migration approach.** There is no migration framework today; the table is created idempotently
via `CREATE TABLE IF NOT EXISTS` on startup. Because the heavy columns are opaque JSON
(`request_json`, `record_json`), most schema evolution is additive and low-risk:
- For an **additive** column: add a guarded `ALTER TABLE ... ADD COLUMN` (SQLite supports it) in
  the store's init path, defaulting NULL; existing rows remain valid. (App-code change — flagged
  as a follow-up; do not hand-edit a live DB.)
- Keep every change backward-compatible with the previous binary during a rolling deploy.
- **Back up before any migration.** With WAL, the safe online backup is the SQLite backup API or
  `sqlite3 <db> ".backup '/backup/observatory-$(date +%F).sqlite'"` (copies `-wal`/`-shm`
  consistently). A cold copy requires stopping the backend first so the WAL is checkpointed.

**Backup / restore (operational).**
```bash
# Hot backup (consistent across WAL):
sqlite3 /var/lib/glacial/observatory.sqlite ".backup '/var/backups/glacial/observatory-$(date +%F_%H%M).sqlite'"
# Restore: stop the backend, replace the file (+ remove stale -wal/-shm), restart.
```
Schedule a daily backup (cron/systemd timer) to a path outside the service's `ReadWritePaths`.

**Postgres for production — recommended if you scale past one host.** SQLite is correct and
durable for a single small OCI node (one backend worker), but it is single-writer and host-local:
no horizontal scale-out, and backups are file-level. If you ever run >1 backend instance or want
managed PITR backups, port `observatory_store.py` to Postgres (the dev extra already pins
`psycopg[binary]`; `pyproject.toml`). That is an app-code migration, out of CP7 scope — noted as a
follow-up. For the current single-node OCI target, **SQLite on a backed-up volume is sufficient.**

---

## 4. Secure WebSocket proxying + TLS

Use `deploy/observatory/nginx-observatory.conf` (nginx) — it:
- terminates TLS on `:443` (HSTS, sane protocols/ciphers), redirects `:80`→`:443`, leaves the
  ACME webroot reachable for free certbot renewal ($0);
- serves the SPA from `/var/www/observatory` with hashed-asset caching + history fallback to
  `index.html`;
- proxies `/api/*` to `127.0.0.1:8080`;
- upgrades the single WS route `^/api/observatory/runs/[^/]+/events$` to `wss` (the `Upgrade`/
  `Connection` map, `proxy_http_version 1.1`, `proxy_buffering off`, 1h read/send timeout — the
  backend heartbeats ~every 15s so an idle-but-alive socket is never dropped);
- ships a CSP/security-header baseline;
- **exposes no ATLAS (`:8099`) location — by design.** The browser's WS auth travels as
  `?access_token=<supabase_jwt>` (verified in `observatory_ws.handle`); the ATLAS token and the
  single-use ticket are minted/attached server-side and never cross nginx.

Install (after authorization):
```bash
sudo cp deploy/observatory/nginx-observatory.conf /etc/nginx/conf.d/observatory.conf
# edit server_name + cert paths + the Supabase host in the CSP connect-src
sudo certbot --nginx -d observatory.REPLACE.example      # or any $0 ACME client
sudo nginx -t && sudo systemctl reload nginx
```

**Caddy alternative** (TLS is automatic; same boundary — no `:8099` upstream):
```
observatory.REPLACE.example {
    encode gzip
    @ws path_regexp ws ^/api/observatory/runs/[^/]+/events$
    reverse_proxy @ws 127.0.0.1:8080
    reverse_proxy /api/* 127.0.0.1:8080
    root * /var/www/observatory
    try_files {path} /index.html
    file_server
}
```

---

## 5. Health & readiness endpoints

**What exists today** (`glacial_api/app.py`, both unauthenticated — good for probes):
- `GET /health` → `{"status":"ok","service":"glacial-api","version":"0.1.0"}` — **liveness**
  (static; does not touch ATLAS or the DB).
- `GET /ready` → `{"ready":true,"auth_configured":<bool>,"read_only":<bool>}` — a **shallow**
  readiness signal. `auth_configured` reflects whether Supabase verification is wired.

ATLAS side (already deployed): `GET /api/v1/health` → `{status, external_cost_budget_usd:0.0,
zero_cost_policy:"fail_closed"}` and `GET /api/v1/version`. The ATLAS container/unit health-check
already targets `/api/v1/health`.

Probe wiring:
- nginx forwards `/health` and `/ready` to the backend (see the config).
- The GLACIAL Docker image health-checks `/health`; the systemd unit relies on process liveness
  (health is checked out of band / by nginx upstream + the deploy health-gate).

**GAP → app-code follow-up (for the `app.py` owner).** `/ready` is shallow: it does NOT verify
(a) that the ATLAS adapter is actually reachable, or (b) that the SQLite store is writable. A true
readiness probe for the Observatory should check both before a load balancer sends traffic.
Recommended: add `GET /api/observatory/ready` (or deepen `/ready`) that performs a cheap
`atlas.capabilities()`/ATLAS `/health` round-trip and a store write-probe, returning 503 until
both pass. CP7 does not add this (no app-source edits); documented as a required follow-up.

---

## 6. Resource admission controls + OCI constraints  *(most load-bearing section)*

**Why this matters.** ATLAS runs an exact statevector simulator: a run on `n` qubits holds a
`2^n`-amplitude complex vector = **`2^n · 16` bytes**, and the Observatory records a snapshot
**per layer** when `record_layers` is set. Verified caps in ATLAS source:
- `engine.rs`: `build_circuit` **rejects `n == 0` or `n > 20`** (→ HTTP 400). Full amplitudes are
  emitted only for `n ≤ 12` (`FULL_STATE_MAX_QUBITS`); above that, serialization is bounded to the
  top-64 states (`TOP_K_STATES`) — **but the internal statevector is still `2^n` during compute.**
- `solver.rs`: QAOA / `qaoa_gradient` optimization is capped at **12 qubits**.
- Ancilla-expanding algorithms (e.g. Grover) inflate the effective register to `qubits+ancillas`,
  so the real memory driver can exceed the logical `n` (the capability model notes Grover n=20 →
  ~38 effective qubits = astronomically large).
- Service admission: `ATLAS_MAX_CONCURRENCY` (default **4**), `ATLAS_MAX_QUEUE` (default **64**);
  a full queue returns a `REJECTED` run (never silently dropped).

**Per-snapshot memory, and why high `n` is unsafe on a small host:**

| n | statevector (`2^n·16`) | ~QFT layers | peak with `record_layers` | small-OCI verdict |
|---|---|---|---|---|
| 12 | 64 KiB | ~78 | ~5 MiB | safe |
| 14 | 256 KiB | ~105 | ~26 MiB | safe |
| 16 | 1 MiB | ~136 | ~136 MiB | borderline |
| 18 | 4 MiB | ~171 | ~684 MiB | unsafe |
| 20 | 16 MiB | ~210 | **~3.3 GiB** | **unsafe — can OOM** |

**OCI ARM64 target.** Treat the host as small/constrained (plan against ~1–2 vCPU / ~6 GB RAM,
shared by ATLAS + GLACIAL backend + nginx + OS, even if the Ampere A1 free allowance is nominally
larger). **Not every workload ATLAS accepts locally is safe here:** ATLAS permits up to 20 qubits,
but 18–20-qubit runs *with per-layer recording* will exhaust a small host.

**Recommended admission caps (enforce at the GLACIAL backend, before forwarding to ATLAS):**

| Control | Recommended cap (small OCI) | Rationale |
|---|---|---|
| Max qubits (experiments) | **14** (hard-refuse `> 16`) | keeps peak recorded memory ≤ ~30 MiB |
| `record_layers` | allow only for **n ≤ 12**; force off for 13–16 | per-layer snapshots are the dominant memory cost |
| Max shots | **50,000** (typical 4k–10k) | sampling is O(shots) CPU; prevents a CPU-starvation DoS |
| Max concurrent runs | **1** (2 only if ≥4 vCPU) | each run can hold a full statevector trajectory |
| Max queued runs | `ATLAS_MAX_QUEUE=16` | bounded backlog; fail fast with `REJECTED` |
| Per-run wall-clock | ~30–60 s soft timeout | abort pathological circuits |

Apply the service-level half now via env (ATLAS unit / `atlas-service.env`):
`ATLAS_MAX_CONCURRENCY=1`, `ATLAS_MAX_QUEUE=16`, and `MemoryMax=1500M` on the ATLAS unit (leaves
room for the backend + nginx + OS on a 6 GB host). Keep the GLACIAL backend unit at
`MemoryMax=512M`.

**GAP → app-code follow-up (HIGHEST PRIORITY, for the `adapters/atlas.py` owner).** The per-request
caps above (max qubits ≤14/16, force `record_layers` off for n>12, max shots) are **NOT currently
enforced.** `_sanitize_experiment` only whitelists fields and rejects budget/physical/brokerage
keys — it does not bound `qubits`, `shots`, or `record_layers`. ATLAS's own only guard is `n > 20`.
**Net effect: on a small OCI host a user could submit n=20 with `record_layers` and OOM ATLAS.**
Recommended fix: have the adapter read an OCI admission profile (e.g. `GLACIAL_OBS_MAX_QUBITS`,
`GLACIAL_OBS_MAX_SHOTS`, `GLACIAL_OBS_RECORD_LAYERS_MAX_QUBITS`, `GLACIAL_OBS_MAX_CONCURRENT_RUNS`)
and reject out-of-bounds requests as typed 400s *before* forwarding. (The env template already
documents these variable names, commented, so the operator can set them once the code lands.)
A complementary ATLAS-side memory-aware admission (reject by estimated `2^n·16·layers`) is an
ATLAS-owned enhancement (`crates/**/src` — out of scope here).

---

## 7. Service restart recovery

**GLACIAL survives restart; ATLAS does not (by design).**
- GLACIAL's saved-experiment store is durable SQLite (§3). After a backend restart, a user's saved
  runs are intact; replay/export read only from this store and never touch ATLAS. Cross-restart
  replay is live-verified (implementation report §4, Test E — including surviving an **ATLAS**
  restart).
- **ATLAS's run store is in-memory.** On an ATLAS restart, in-flight/unsaved run metadata is lost
  (the service is intentionally stateless/horizontally stateless). Implication: a browser watching
  a LIVE run during an ATLAS restart will see the stream end (the WS proxy emits the honest
  `error` frame `upstream_unavailable`); the user recovers by replaying from GLACIAL storage (if
  they saved it) or re-submitting. **Only saved runs are durable — unsaved live runs are not.**

**Units.** Backend: `deploy/observatory/glacial-observatory-api.service` (`Restart=on-failure`,
ordered `After=atlas-service.service`). ATLAS: reuse the existing
`ATLAS/deploy/atlas-service.service` (already has `Restart=on-failure`, hardening, journald).
Start order on a co-located host: `atlas-service` → `glacial-observatory-api` → `nginx`.

---

## 8. Operational logging

- **ATLAS:** structured to journald, `SyslogIdentifier=atlas-service` (existing unit). View:
  `journalctl -u atlas-service`.
- **GLACIAL backend:** uvicorn + the app's own audit logger. `glacial_api/app.py` logs via
  `logging.getLogger("glacial.audit")` (e.g. `api_error ... cid=<correlation-id>`), and every
  response carries an `X-Correlation-ID` (generated if the client didn't send one) — use it to
  stitch a browser action to its backend log line. The systemd unit sends stdout/stderr to
  journald, `SyslogIdentifier=glacial-observatory-api`. View: `journalctl -u glacial-observatory-api`.
- **Recommended levels:** run uvicorn at `--log-level info` in prod (add to the ExecStart/ENTRYPOINT
  if desired); keep `glacial.audit` at `INFO` so denials/errors are captured without leaking bodies.
  Do **not** raise to `DEBUG` in prod (httpx/websockets debug can log URLs that include the ATLAS
  host). **Never log `ATLAS_API_TOKEN`, Supabase JWTs, or the `?access_token`/`ticket` query
  params** — scrub them if you add request logging.
- **nginx:** standard access/error logs; avoid logging full query strings for the WS route (they
  contain `access_token`). Prefer `access_log off;` on the events location, or a log format that
  omits `$query_string`.
- **Rotation:** journald is size-capped by config; rotate nginx logs via the distro default
  `logrotate`. All $0.

---

## 9. ARM64 (aarch64) compatibility

- **GLACIAL backend (Python):** pure-Python except `cryptography` (via `pyjwt[crypto]`), which ships
  prebuilt `manylinux` aarch64 wheels — no compiler needed. `fastapi`, `uvicorn`, `pydantic` (v2
  has aarch64 wheels), `httpx`, `websockets` are all aarch64-clean. `Dockerfile.glacial-api` builds
  `--platform=linux/arm64` on `python:3.12-slim-bookworm`. Requires Python ≥3.11 (`pyproject.toml`).
- **Web SPA:** built once (anywhere) to static assets; the runtime is the browser, so the server
  arch is irrelevant. If building on the OCI host, Node + the Vite toolchain run fine on aarch64.
- **ATLAS (Rust):** see `ATLAS/deploy/README.md` — a clean CPU build on aarch64 (Metal is macOS-only
  and target-gated out on Linux; native statevector + Rayon, density-matrix, MPS). Build with
  `docker buildx --platform linux/arm64` or cross-compile to `aarch64-unknown-linux-gnu --locked`.
- **Honest caveat (inherited from ATLAS):** actual Linux ARM64 *execution* was UNVERIFIED on the
  build host (Apple Silicon). First deploy must smoke-test both services' `/health` + a known GHZ
  experiment on the real OCI aarch64 host before promotion.

---

## 10. Production authentication configuration

- **Real Supabase, server-authoritative.** `current_principal` (`app.py`) requires a verified
  Supabase JWT (`JwtVerifier`, built from `GLACIAL_SUPABASE_*`). The REST routes and the WS
  handshake both verify it; the WS route reads it from `?access_token=` because browsers can't set
  a WS `Authorization` header (`observatory_ws.handle` → 1008 close on invalid/missing token).
- **Tenant isolation.** The Observatory's own surface is compute, not account data, so it is
  authenticated but not tenant-scoped. The data it *persists* (saved experiments) is **owner-scoped
  by `principal.user_id`** in every `observatory_store` method — a caller can only ever read/write
  its own saved runs (verified: implementation report §4 Test G). The trading surface (if deployed
  alongside) resolves tenant from the user's OWN memberships and never trusts a client-supplied
  tenant id.
- **Dev bypass must be IMPOSSIBLE in prod — two independent reasons:**
  1. **Backend:** `GLACIAL_DEV_ALLOW_ANON` is left unset/`0` (the template never sets it). When
     unset, there is no `dev-anon` principal and no auth shortcut; the JWT is mandatory.
  2. **Web:** the bypass is `import.meta.env.DEV && VITE_DEV_AUTH_BYPASS === '1'`
     (`AuthProvider.tsx`). A production `vite build` sets `DEV === false`, so the branch is **dead
     code in the prod bundle** — it cannot be enabled by any env var at runtime. The template also
     omits `VITE_DEV_AUTH_BYPASS` as belt-and-braces.
  Operationally: build the web with `NODE_ENV=production`/`vite build` (never `vite dev`), and
  confirm the backend env file contains no `GLACIAL_DEV_ALLOW_ANON=1`. A quick post-build check:
  `grep -r "dev-anon" apps/web/dist || echo "clean"`.
- **CORS:** set `GLACIAL_ALLOWED_ORIGINS` to the real public origin(s) only; drop all localhost
  entries. Keep the ATLAS unit's `ATLAS_CORS_ORIGINS` pointed at the GLACIAL origin (not `*`).

---

## 11. Rollback procedures

**Recovery tags (local, verified present — nothing pushed).**
- GLACIAL: `observatory-cp1-vertical-slice-local`, `observatory-cp2-frontend-local`,
  `observatory-cp3-hybrid-streaming-local`, `observatory-cp4-persistence-replay-local`,
  `observatory-cp5-qualification-local`.
- ATLAS: `observatory-cp2-atlas-capabilities-local` (@ `a2595a4`).

**Image / binary pinning.**
- GLACIAL backend (Docker): tag each build immutably (e.g. `glacial-observatory-api:cp7-<gitsha>`);
  roll back by `docker stop` + `docker run` the prior tag. systemd path: keep the prior venv
  (`/opt/glacial/venv.prev`) or prior wheel and reinstall, then `systemctl restart`.
- ATLAS: per `ATLAS/deploy/README.md` — keep the previous image tag, or
  `/usr/local/bin/atlas-serve.prev`; restart. No ATLAS schema migrations (in-memory), so rollback
  is safe.
- Web SPA: keep the previous `dist/` as `observatory.prev/` and repoint nginx `root` (atomic
  symlink swap), then `nginx -s reload`.

**Data safety on rollback.** The only durable state is the GLACIAL SQLite store. Rolling the
*binary* back is safe as long as the schema is unchanged. If a release added a column (§3), a
rollback to a binary that doesn't know the column is still fine (extra columns are ignored); a
rollback that would *remove* a column needed by older data is not — back up first and never
down-migrate a populated DB without a restore plan.

**Health-gate every promotion.** Promote only after: ATLAS `/api/v1/version` reports the expected
`version`/`contract:"atlas.v1"`, ATLAS + GLACIAL `/health` return 200, and a known GHZ experiment
renders end-to-end (implementation report §4 Test A).

---

## 12. Containerization & build/run notes

**GLACIAL backend image** — `deploy/observatory/Dockerfile.glacial-api` (ARM64, non-root, venv,
single uvicorn worker, `/health` healthcheck, `/var/lib/glacial` volume for the SQLite store):
```bash
# Build (context = services/api):
docker buildx build --platform linux/arm64 \
  -t glacial-observatory-api:cp7-local \
  -f deploy/observatory/Dockerfile.glacial-api services/api

# Run (AFTER authorization) — loopback via host network so it's not public; ATLAS on the same host:
docker run --rm --network host \
  --env-file /etc/glacial/glacial-api.env \
  -v /var/lib/glacial:/var/lib/glacial \
  glacial-observatory-api:cp7-local
#   (--network host makes --host 127.0.0.1:8080 reachable by host-nginx while staying off the
#    public internet. Alternatively publish -p 127.0.0.1:8080:8080 and bind the app to 0.0.0.0
#    INSIDE the container — but host-network keeps the loopback-only guarantee simplest.)
```
Entrypoint is the ASGI app factory `glacial_api.app:create_app --factory` — it reads all settings
from the environment, so no extra production module is required. **Single worker** is intentional
(the SQLite store is a single-writer connection; §3).

**Web app build.**
```bash
cd apps/web
cp ../../deploy/observatory/web.env.production.example .env.production   # edit public values
npm ci
npm run build            # tsc --noEmit && vite build  → apps/web/dist
# Deploy the static output:
sudo rsync -a --delete dist/ /var/www/observatory/
```
The SPA is served by nginx (§4); it calls same-origin `/api/*`, so no API URL is baked into the
bundle. Confirm no dev bypass leaked: `grep -r "dev-anon" dist || echo clean`.

**ATLAS image** — reuse `ATLAS/deploy/Dockerfile` as-is (see `ATLAS/deploy/README.md`). Do NOT
recreate it. Run ATLAS loopback-only with its token set, behind this backend.

---

## Pre-activation checklist (operator — run only after authorization)

- [ ] `/etc/glacial/glacial-api.env` created from the template, `0600`, real Supabase + a strong
      `ATLAS_API_TOKEN` matching `/etc/atlas/atlas-service.env`; `GLACIAL_DEV_ALLOW_ANON` unset;
      `GLACIAL_FIXTURE_MODE=0`; `GLACIAL_OBSERVATORY_DB` on a backed-up volume.
- [ ] Web built with `vite build` (not dev); `grep -r dev-anon dist` → clean; no `VITE_DEV_AUTH_BYPASS`.
- [ ] ATLAS bound loopback/private only; `ATLAS_MAX_CONCURRENCY=1`, `ATLAS_MAX_QUEUE=16`,
      `MemoryMax≈1500M`; nginx has NO `:8099` location.
- [ ] TLS cert issued; nginx `nginx -t` passes; WS route upgrades; security headers present.
- [ ] Health-gate green: both `/health` 200, ATLAS `/api/v1/version.contract == atlas.v1`, GHZ renders.
- [ ] Daily SQLite backup scheduled.
- [ ] **Follow-ups tracked** (see below) — especially the §6 admission caps.

---

## App-code follow-ups (for the engineers who own the app source — NOT done in CP7)

1. **[HIGH] Resource-admission caps (`adapters/atlas.py`).** `_sanitize_experiment` does not bound
   `qubits`, `shots`, or `record_layers`; ATLAS only rejects `n>20`. Add an env-driven OCI
   admission profile (`GLACIAL_OBS_MAX_QUBITS`, `GLACIAL_OBS_MAX_SHOTS`,
   `GLACIAL_OBS_RECORD_LAYERS_MAX_QUBITS`, `GLACIAL_OBS_MAX_CONCURRENT_RUNS`) returning typed 400s
   before forwarding. Without it a small OCI host can be OOM'd by a 20-qubit `record_layers` run (§6).
2. **[MED] Deep readiness probe (`app.py`).** `/ready` is shallow. Add `GET /api/observatory/ready`
   (or deepen `/ready`) that probes ATLAS reachability + SQLite writability and returns 503 until
   both pass (§5).
3. **[MED] Version mismatch surfacing (`app.py` + web).** Add `GET /api/observatory/version` that
   re-exposes ATLAS `/api/v1/version`, and have the web client compare it to
   `OBSERVATORY_CONTRACT_VERSION` + the expected `atlas.v1`/`atlas.optimize.v1`, warning on mismatch (§2).
4. **[LOW] Storage migration path (`observatory_store.py`).** No migration framework; add guarded
   additive `ALTER TABLE` handling, and evaluate a Postgres backend if scaling past one node (§3).
5. **[LOW, ATLAS-owned] Memory-aware admission in ATLAS (`crates/**/src`).** Reject by estimated
   `2^n·16·layers` so a resource-unsafe run is refused at the authoritative layer too (§6).

> None of the above is required for the CP7 artifacts to be *correct* — they are correctness/safety
> improvements to the app that the deployment depends on for a *small* host. The §6 admission caps
> are the one the operator must not forget: until item 1 lands, keep `ATLAS_MAX_CONCURRENCY=1` and a
> conservative `MemoryMax`, and treat 18–20-qubit `record_layers` runs as operationally prohibited.
