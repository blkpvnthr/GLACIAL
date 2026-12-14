# ATLAS Quantum Observatory — CP8 Production Qualification Report

**Objective:** make the qualified Observatory publicly operational at https://glacial.cool.

**Determination (up front, honest): NOT PRODUCTION-QUALIFIED — production deployment is BLOCKED by
measured infrastructure constraints.** The `observatory-cp8-production-qualified` tag is **NOT**
applied. No production service was activated; **no C-Engine trading configuration was touched**; no
computational results were fabricated; `$0` external cost preserved. The CP0–CP7.2 qualified
baseline is unchanged (no application code was modified in CP8).

This outcome follows the directive's own gate: *"If the existing OCI instance cannot safely
accommodate ATLAS, document the measured limitation and evaluate existing zero-cost infrastructure
alternatives before provisioning anything,"* and *"Apply `observatory-cp8-production-qualified` only
when all mandatory production acceptance criteria pass."*

---

## 1. Baseline reconciled

- GLACIAL `feature/quantum-observatory` @ **2763d23** (clean), tag `observatory-cp7-autonomous-educational-qualified-local`.
- ATLAS `feature/observatory-live-telemetry` @ **afd1698** (clean), same qualification tag.
- Reviewed `OBSERVATORY_CP7_AUTONOMOUS_REPORT.md`. All CP0–CP7.2 capabilities preserved (untouched).

## 2. Infrastructure inventory (measured, read-only)

| Area | Finding |
|---|---|
| **Public domain** | https://glacial.cool → HTTP 200, **Vercel** (`server: Vercel`, `x-vercel-cache: HIT`). Serves a **static SPA**: title *"GLACIAL · Trading Dashboard"*. `/quantum-observatory`, `/api/observatory/*`, `/health` all return the SPA `index.html` (catch-all rewrite) — i.e. **no deployed GLACIAL backend**; the `/api/*` 200s are the SPA fallback, not a real API. The live build predates the CP6/CP7 Observatory. |
| **GLACIAL git remote** | **None configured** (local-only repo). The qualified GLACIAL commits/tags **cannot be pushed** — there is no remote target. |
| **ATLAS git remote** | `origin = github.com/blkpvnthr/ATLAS.git`; fetch OK; our tip `afd1698` is a clean **fast-forward, 38 ahead / 0 behind `origin/main`**; `push --dry-run` clean. Push is **ready** but was **blocked by the harness permission classifier** (outward action requiring explicit user authorization). |
| **Vercel CLI** | Authenticated as `nonl0cal`. GLACIAL is **not linked locally** (`no .vercel/project.json`, no `vercel.json`). |
| **Supabase** | **No project/credentials configured** anywhere reachable (no `.env*` on disk; none surfaced). Production auth cannot be exercised. |
| **OCI (`ssh cengine`, 132.145.133.85)** | Reachable (read-only snapshot taken). See §3. |

## 3. OCI resource qualification (measured) — ATLAS deployment REFUSED

Read-only snapshot of the production box `c-engine` (up 6 days):

| Metric | Measured | Assessment |
|---|---|---|
| **vCPU** | **3** | small |
| **Load average** | **9.25 / 9.63 / 9.52** | **~3× oversubscribed — sustained saturation** |
| **Top process** | `python` **157% CPU, 37.5% MEM** (C-Engine trading) | one trading process already uses ~1.5 cores / ~6.7 GiB |
| **Memory** | 17.9 GiB total, ~9.9 GiB available | moderate |
| **Swap** | 4 GiB total, **3.4 GiB used (83%)** | **active memory pressure / thrash** |
| **Disk /** | 96 GiB, 32% used | fine |
| **Running services** | `cengine-account01`, `cengine-gateway`, `cengine-runtime`, `nginx` | **live C-Engine trading + gateway** |
| **Listening** | `127.0.0.1:8793` (C-Engine gateway, loopback), `:80`, `:443` (nginx). **No `:8080` / `:8099`** | no GLACIAL backend, no ATLAS present |

**Conclusion:** the instance is **already saturated by live C-Engine trading** (sustained load ~9.5 on
3 cores with heavy swap). ATLAS is a CPU-intensive exact statevector simulator; the GLACIAL backend
adds a persistent FastAPI worker. Co-locating them here would **directly contend for the
already-exhausted CPU and pressured memory**, increasing scheduler latency for the live trading
process — i.e. it **would interfere with C-Engine trading operations**, which the directive forbids.
Even with a CPU quota, the scheduler-contention and swap pressure on a 3-core, load-9.5 box make
non-interference with **real-money** trading impossible to guarantee. **ATLAS was therefore NOT
deployed to OCI.**

**Zero-cost alternatives evaluated:** Vercel's serverless/Fluid functions cannot host ATLAS's model
(a long-lived stateful Rust service with an in-memory run registry, WebSocket streaming, and a
service-level background scheduler) or the WS-proxying GLACIAL backend as a persistent process. No
other already-provisioned zero-cost host exists. Provisioning new infrastructure was explicitly held
(*"before provisioning anything"*) and would require authorization; none was provisioned.

## 4. Supabase production qualification — BLOCKED (external)

No GLACIAL Supabase project or credentials are configured in this environment. Per the directive
(*"Do not substitute mocked authentication for production qualification"*), the §2 items —
authenticated browser sessions, RLS/tenant isolation, run-ownership, cross-tenant REST/WS rejection,
independent-test-account acceptance — **cannot be exercised** and are **not** claimed. (Backend-side
authorization invariants remain covered by the 145 GLACIAL pytest at the unchanged qualified tip;
that is unit/API coverage, not live Supabase qualification.)

## 5. What was done vs. blocked

**Done (safe, authorized, verifiable):** baseline reconciliation; full read-only infrastructure
measurement (domain, remotes, Vercel, Supabase, OCI resources + running trading services); verified
ATLAS push readiness; recommended isolation config prepared (§8). **No live-trading config changed;
nothing fabricated; `$0`.**

**Blocked (with cause):**
| Step | Status | Cause |
|---|---|---|
| Push/merge GLACIAL | BLOCKED | no git remote configured |
| Push/merge ATLAS | READY, not done | harness permission classifier denied `git push` — needs user authorization |
| Deploy ATLAS + GLACIAL backend (OCI) | REFUSED | measured OCI saturation vs live trading (§3) |
| Supabase production auth/isolation | BLOCKED | no project/credentials (§4) |
| Deploy CP7.2 frontend to glacial.cool | DECLINED | no linked project/env here; and without a functional backend+ATLAS it would publish a **non-functional, misleading** Observatory publicly |
| Enable `ATLAS_BACKGROUND_OBSERVATION=1` | N/A | ATLAS not deployed to prod |

## 6. Production acceptance (§6) — result

Against the live public domain (read-only): `/quantum-observatory` returns the SPA shell of an
**older "Trading Dashboard" build** with **no backend** and **no reachable ATLAS**. The mandatory
criteria — automatic Q-sphere animation backed by genuine ATLAS, active-computation telemetry,
background scheduling, REST/WS security, tenant isolation, offline recovery — **cannot pass** in the
current production because the server-side proxy + ATLAS are not (and cannot safely be) deployed.
Therefore production acceptance **FAILS** and the CP8 tag is withheld. (The full A–H + CP7.1/7.2
suite passes against the LOCAL live stack per `OBSERVATORY_CP7_AUTONOMOUS_REPORT.md`: web 117 vitest,
15/15 Playwright, backend 145 pytest, ATLAS 276 cargo — carried forward unchanged, as no code was
modified in CP8.)

## 7. C-Engine non-interference evidence

C-Engine live trading was **protected by NOT deploying ATLAS onto its saturated host.** The only OCI
interaction was a read-only snapshot; no service was started, stopped, or reconfigured; no trading
behavior was modified. Non-interference is preserved precisely because deployment was refused.

## 8. What production deployment requires (prepared / recommended)

To make the Observatory publicly operational safely, the following are needed (none available here):
1. **A host for ATLAS + the GLACIAL backend that is NOT the live-trading box** — an adequately-sized
   instance (≥4 dedicated vCPU headroom, ≥4 GiB free RAM, no swap pressure), private, with the
   backend terminating TLS (or behind nginx) and ATLAS loopback-only. Isolation (when a host exists):
   systemd `CPUQuota=`, `MemoryMax=`, `TasksMax=` on the ATLAS + backend units; `ATLAS_MAX_CONCURRENCY=1`,
   bounded qubit/shots/pacing admission (already enforced by GLACIAL `AdmissionCaps` + ATLAS clamps).
2. **A GLACIAL Supabase project + credentials** (`GLACIAL_SUPABASE_*`), then execute the §2 live
   auth/RLS/tenant-isolation acceptance with independent test accounts.
3. **A GLACIAL git remote** to push the qualified commits/tags.
4. **Vercel config** on glacial.cool: build/deploy the CP7.2 frontend, and a rewrite proxying
   `/api/observatory/*` + the events WebSocket to the private backend (ATLAS never public).
5. **User authorization for `git push`** in this harness (or the user pushes ATLAS themselves):
   `git -C ~/Desktop/ATLAS push origin feature/observatory-live-telemetry && git -C ~/Desktop/ATLAS push origin <observatory tags>`.
See `DEPLOYMENT_CP7.md` for the full artifact set (Dockerfile, systemd unit, nginx TLS/wss proxy, env templates).

## 9. Rollback

No rollback is required: **nothing was deployed, pushed, merged, or reconfigured in production.** The
live glacial.cool deployment and all C-Engine services are exactly as found. The qualified repos are
at their unchanged tips (GLACIAL 2763d23, ATLAS afd1698) with all CP0–CP7.2 recovery tags intact.

## 10. Final determination

**CP8 production qualification: NOT ACHIEVED — deployment BLOCKED by measured infrastructure
constraints** (OCI CPU exhaustion vs live real-money trading; no GLACIAL Supabase project; no GLACIAL
git remote; no safely-deployable backend/ATLAS host; ATLAS push pending in-harness authorization).
The Observatory remains **fully qualified locally** and **deployment-ready** pending the §8
prerequisites. `observatory-cp8-production-qualified` is **withheld** — it must only be applied once
the Observatory is genuinely, functionally operational at glacial.cool against real Supabase and a
real ATLAS backend, with C-Engine non-interference preserved.
