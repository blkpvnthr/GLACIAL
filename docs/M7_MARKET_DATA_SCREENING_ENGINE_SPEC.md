# GLACIAL M7 — Market Data Screening Engine & Universe Builder (Consolidated Specification)

**Status:** Approved for implementation (2026-12-13). Roadmap milestone **M7 — Market Data + universe selection**.
**Branches:** GLACIAL `feature/market-data-m7` (worktree `/Users/blkpvnthr/GLACIAL-m7`), C-Engine `worktree-marketdata` (opsgateway endpoints).
**Recovery baselines:** `glacial-pre-m7-market-data-baseline` @c05e76c · `cengine-pre-m7-opsgateway-baseline` @b16df76.

---

## 1. Objective & architectural positioning

Transform `/market-data` from a feed-status card into a full **market-screening engine and interactive trading-universe builder**, integrated with the existing C-Engine market-data infrastructure and establishing the first stage of the GLACIAL decision-intelligence workflow:

```
Market Data → Screening Engine → Universe Builder → Strategy Lab
            → ATLAS Optimization → STRIX Verification → C-Engine Execution
```

M7 implements **Market Data → Screening → Universe Builder**, and a **read-only Strategy Lab landing** that consumes an immutable universe snapshot. All downstream capabilities (strategy selection, risk config, backtest, ATLAS optimization, STRIX verification, paper/live promotion) are **declared as forward-compatible contract slots only — not implemented or fabricated in M7**.

### Non-negotiables (inherited from the product spec)
- **No fabricated market data, telemetry, or sources.** Every market payload carries genuine provenance.
- **Live trading stays gated.** Selecting securities / saving universes / opening the Lab never modifies an active trading universe and never places orders.
- **Read-only** access to live trading data; no production schema changes without authorization; no restart of active trading services.
- Reuse existing architecture (auth, gateway, adapters, design system, scanner, Alpaca read path) before adding anything new.

---

## 2. System architecture & data flow

Three existing tiers, unchanged in topology:

```
┌─────────────┐  Supabase JWT (Bearer + X-Tenant-Id)   ┌──────────────────────┐
│  Browser    │ ─────────────────────────────────────▶ │ GLACIAL backend      │
│ apps/web    │ ◀───────────────────────────────────── │ services/api (:8080) │
└─────────────┘        Envelope{state,data,…}           └──────────┬───────────┘
      │                                                             │ proxy (read-only)
      │ universes (CRUD)                                            ▼
      │                                              ┌──────────────────────────┐
      ▼                                              │ C-Engine opsgateway       │
┌─────────────┐                                      │ (:8793 via OCI SSH tunnel)│
│  Supabase   │  RLS, tenant isolation               │  BrokerReader → Alpaca    │
│  (GLACIAL)  │                                       │  READ-ONLY (data + v2)   │
└─────────────┘                                      └──────────────────────────┘
```

- **Market data** flows Browser → GLACIAL backend → opsgateway → Alpaca. Broker credentials never leave the opsgateway host. The browser talks only to the GLACIAL backend (same-origin `/api` in prod; vite proxy in dev).
- **Universes** flow Browser → GLACIAL backend → Supabase (RLS). The browser uses the Supabase client only for auth/session; universe persistence is mediated by the backend so entitlement limits are enforced server-side.
- Every market response uses the existing **`Envelope`** freshness contract, extended with provenance (§4).

---

## 3. Shared contracts (establish FIRST, before dependent components)

These are the interface boundaries. All contracts are versioned and live in a single source of truth per tier: Pydantic models in `services/api/glacial_api/contracts/` (backend), mirrored TypeScript in `apps/web/src/features/market-data/api/types.ts` (frontend), and SQL in `supabase/migrations/`.

### 3.1 Envelope + provenance (extends existing `Envelope`)

```ts
type FreshnessState = "ok" | "stale" | "unavailable";
type Feed           = "sip" | "iex";
type Latency        = "realtime" | "delayed" | "historical";
type DiscoverySource =
  | "market_wide"      // Alpaca market-wide screener/movers (entitled)
  | "cengine_scanner"  // C-Engine scanner ranked universe
  | "active_universe"  // currently-active trading universe (read-only)
  | "user_selected";   // user's draft/selection

interface Envelope<T> {
  state: FreshnessState;
  data: T | null;
  as_of: string | null;      // ISO 8601 UTC timestamp of the data
  feed?: Feed;               // sip vs iex when applicable
  latency?: Latency;         // realtime / delayed / historical
  source?: DiscoverySource;  // discovery origin when applicable
  notes?: string[];          // e.g. "scanner fallback: market-wide movers not entitled"
}
```

**Rule:** `source: "market_wide"` is set **only** for genuinely market-wide Alpaca results. Scanner fallback is always `source: "cengine_scanner"` with an explanatory note. Never relabel scanner results as market-wide.

### 3.2 Market-data endpoints (opsgateway, proxied by GLACIAL backend under `/api/trading/*`)

| Endpoint | Returns (`data`) | Source |
|---|---|---|
| `GET /clock` | `{ is_open, session: "pre"\|"regular"\|"post"\|"closed", next_open, next_close, timestamp }` | Alpaca `/v2/clock` |
| `GET /snapshots?symbols=&feed=` | `{ [sym]: { price, prev_close, change, change_pct, volume, day_high, day_low, bid, ask, latest_trade_ts, feed, stale } }` | Alpaca snapshots |
| `GET /bars?symbols=&timeframe=&feed=` | `{ [sym]: { timeframe, adjusted, feed, bars: [{t,o,h,l,c,v}] } }` | Alpaca bars |
| `GET /catalog?asset_class=&exchange=&q=&cursor=&limit=` | `{ items: [{symbol,name,exchange,asset_class,tradable,fractionable,classification}], next_cursor }` | Alpaca assets (cached) + curated classification |
| `GET /movers?category=gainers\|losers\|most_active&limit=` | `{ items: [{symbol,name,price,change_pct,volume}] }` + `source`/`notes` | Alpaca screener (entitled) **or** scanner fallback |
| `GET /scanner?limit=` | `{ items: [ranked…], ranked_at }`, `source:"cengine_scanner"` | C-Engine scanner |
| `GET /universe/active?account=` | `{ symbols:[…] }`, `source:"active_universe"` | `universe.txt` / warmup (read-only) |
| `GET /screen?…filters…&sort=&cursor=&limit=` | `{ items:[{symbol, metrics…, availability:{…}}], next_cursor, computed_windows }` | catalog/scanner + computed metrics |

**Timeframe → bar resolution + lookback** (documented, applied server-side):
`1D`→5Min/last session · `5D`→15Min/5 sessions · `1M`→1Day/~22 sessions · `3M`→1Day/~66 · `6M`→1Day/~132 · `YTD`→1Day/from Jan 1 · `1Y`→1Day/~252. Bars are split/dividend **adjusted** (`adjustment=all`); `adjusted` flag reported.

**Indicator calculation windows** (genuine bars only; reported in `computed_windows`):
- **RSI** — Wilder, 14-period on daily closes.
- **Historical volatility** — annualized stdev of daily log returns, 20 trading days (`σ·√252`).
- **Relative volume** — current cumulative session volume ÷ average cumulative volume at the **same elapsed-session fraction** over the prior 20 sessions when intraday history is sufficient; otherwise current-day volume ÷ 20-day average daily volume, flagged in `notes`.
- **MA relationships** — close vs SMA(20/50/200); reported as above/below + golden/death-cross state where 200 available.
- **Unavailable:** `market_cap`, `sector`, and any fundamental metric → `availability: "unavailable"`. Never estimated.

### 3.3 Universe model (Supabase, migration `0006`/`0007`)

**`universes`** (mutable container): `id uuid pk`, `tenant_id uuid`, `owner_id uuid`, `name text`, `description text null`, `current_version int default 0`, `schema_version int default 1`, `created_at`, `updated_at`.

**`universe_snapshots`** (immutable, append-only): `id uuid pk`, `universe_id uuid`, `version int`, `schema_version int`, `tenant_id uuid`, `created_by uuid`, `created_at`, `symbols jsonb`, `asset_class_distribution jsonb`, `content_hash text`. `UNIQUE(universe_id, version)`. **Insert+Select only** (no update/delete policy) → a saved snapshot is immutable and does not change when the parent universe is later edited.

`symbols` canonical element: `{ symbol, asset_class, canonical_id }` where `canonical_id` uses the Alpaca asset UUID when available (guards symbol collisions / asset-class differences); `symbol` retained as human identifier.

**Deterministic content hash:** `sha256(utf8(canonical_json))` where `canonical_json` = JSON of `{schema_version, symbols:[sorted-unique by (asset_class,symbol): {symbol,asset_class,canonical_id}]}` with sorted keys, no whitespace. Documented and unit-tested for stability.

**RLS (follow `0004` convention — `to authenticated`, `(select auth.uid())`):** read via `public.is_tenant_member(tenant_id)`; write (insert/update/delete on `universes`) requires `public.tenant_role(tenant_id) in ('admin','owner')` **and** `owner_id = (select auth.uid())` for ownership. `universe_snapshots` read via `is_tenant_member`; insert via the backend service role within a transaction (ownership verified in app). GRANTs added in `0007` (every table needs GRANT + RLS).

### 3.4 Entitlement policy (centralized, server-side)

Single source of truth `services/api/glacial_api/entitlements/policy.py`:

```python
UNIVERSE_LIMITS = {
    "free":    {"max_universes": 1,    "max_symbols_per_universe": 30},
    "pro":     {"max_universes": 10,   "max_symbols_per_universe": 30},
    "premium": {"max_universes": None, "max_symbols_per_universe": 30},  # None = unlimited
}
```

- Configurable in one module (overridable by env); **never hardcoded in the client or scattered**.
- **30-symbol cap is uniform** across tiers and is the *universe-construction* limit — **independent** of any future strategy-specific ticker limit (separate key, separate enforcement).
- Enforced **transactionally** in `AuthorizationService`: creation/duplication take a row lock (`SELECT … FOR UPDATE` on a per-tenant guard / `count(*)` under `REPEATABLE READ`) so concurrent create+duplicate cannot exceed `max_universes`; symbol count validated in the same transaction and additionally guarded by a DB `CHECK`/trigger (`jsonb_array_length(symbols) <= 30`) as defense-in-depth.
- Reason codes: `UNIVERSE_LIMIT_EXCEEDED` (403), `UNIVERSE_SYMBOL_LIMIT_EXCEEDED` (422). Fail-closed.

### 3.5 Universe REST (GLACIAL backend)

`GET /api/universes` (list, tenant-scoped) · `POST /api/universes` (create+first snapshot) · `GET /api/universes/{id}` · `PATCH /api/universes/{id}` (rename/description) · `DELETE /api/universes/{id}` · `POST /api/universes/{id}/snapshots` (save new immutable version) · `GET /api/universes/{id}/snapshots/{version}` · `POST /api/universes/{id}/duplicate`. All ownership- and entitlement-checked server-side.

### 3.6 Strategy Lab handoff contract (versioned)

`UniverseHandoffV1` (query carries `universe` id + `version`; the immutable snapshot is fetched):

```ts
interface UniverseHandoffV1 {
  contract_version: "1";
  universe_id: string;
  snapshot_version: number;
  content_hash: string;
  name: string;
  symbols: { symbol: string; asset_class: string; canonical_id: string | null }[];
  asset_class_distribution: Record<string, number>;
  snapshot_created_at: string;
  tenant_id: string;
  owner_id: string;
  data_availability: Record<string, "available" | "unavailable" | "delayed">;
  // Reserved, forward-compatible, ABSENT in M7 (declared so later milestones extend without rebuild):
  strategy_selection?: never;
  risk_config?: never;
  backtest?: never;
  atlas_optimization?: never;
  strix_verification?: never;
  paper_promotion?: never;
  live_execution?: never;
}
```

---

## 4. Data integrity & provenance (UI rules)

A `ProvenanceBadge` renders on every market surface, derived from the Envelope:
- **SIP vs IEX** (`feed`), **real-time vs delayed vs historical** (`latency`), **data timestamp** (`as_of`), **market session** (from `/clock`), **scanner-derived** (`source`), **stale/unavailable** (`state`).
- Discovery categories are visually and textually distinguished: **Market-wide** (`market_wide`), **C-Engine scanner** (`cengine_scanner`), **Active trading universe** (`active_universe`), **User-selected** (`user_selected`).
- Unavailable metrics render an explicit "unavailable" chip, never a placeholder number.

---

## 5. Subsystem designs

**A. Market-data API** — `services/api/.../adapters/cengine.py` gains proxy methods for the existing `snapshots`/`assets`/`watchlist`/`portfolio-history`/`feeds` (currently falling through the "unavailable" catch-all) plus the new `/clock`, `/bars`, `/catalog`, `/movers`, `/scanner`, `/universe/active`, `/screen`. New opsgateway handlers reuse `BrokerReader` (snapshots/trade/asset), `make_sip_fetch_fn` (bars), `market_scan` ranking (scanner/movers fallback), `universe.py` (active universe). Bounded in-memory TTL caches for snapshots (≈2–5 s) and bars (≈session-aware) with request **deduplication**; existing per-principal rate limiter respected; batch ≤50 symbols/Alpaca call.

**B. Universe persistence** — migrations `0006_universes.sql` + `0007_grants_universes.sql`; `UniverseRepository` (Supabase) + `entitlements/policy.py`; backend REST (§3.5) with transactional limit enforcement (§3.4); immutable snapshots with content hash (§3.3).

**C. Charting layer** — `lightweight-charts` v5. `LwcChart` base (imperative create/dispose, `ResizeObserver`, theme from `.cengine` CSS vars, required **TradingView attribution**), `AreaMiniChart`, `CandleChart`, `VolumeHistogram`. `setData()` initial, `update()` incremental, strict `remove()` on unmount.

**D. Screening UI** — rebuilt `MarketDataPage`: virtualized responsive **4-column** `SecurityCard` grid (ticker, name, price, $ & % change, mini chart, volume, session, selection checkbox, freshness badge) with `IntersectionObserver` lazy chart init + viewport-aware fetch; global timeframe `1D|5D|1M|3M|6M|YTD|1Y`; area/candle toggle; discovery tabs; screening-filter panel (unsupported metrics shown unavailable); 300 ms debounced search against catalog; server-side sort + pagination.

**E. Universe selection + panel** — `useUniverseDraft` Zustand slice: `Set`-backed, deduped, localStorage **recovery cache** (not authoritative), survives filter/timeframe/search/sort/page changes. Card/checkbox toggles membership (cyan `#03e3fc` outline + check + subtle bg); chart zoom/drag/expand use `stopPropagation` and dedicated controls so they never toggle selection. Collapsible right `TradingUniversePanel`: name, count, symbols+latest price, asset-class distribution, per-symbol remove, clear/save/load/new/duplicate/rename/delete, **Open in Strategy Lab**.

**F. Expanded chart modal** — full-size chart, candle/area, volume histogram, crosshair + OHLC readout, timeframe controls, supported indicators, add/remove-universe; close preserves filters, scroll position, selection.

**G. Strategy Lab handoff + landing** — "Open in Strategy Lab" ensures a saved immutable snapshot, then routes `/strategy-lab?universe=<id>&version=<v>`. `/strategy-lab` (currently a gated placeholder) is replaced by read-only `StrategyLabLandingPage`: loads snapshot via `UniverseHandoffV1`, shows name, version, symbols, asset-class distribution, snapshot timestamp, data availability; downstream workflow steps shown as explicitly-labeled **"available in a later milestone"** — not fabricated. Route `/engines/trading/market-data` added as an alias to `/market-data`.

**H. Performance & resource governance** — virtualized grid; bounded concurrent chart instances (dispose offscreen); one shared batched snapshot poller + one batched bars fetch per timeframe change; request dedup; rate-limit handling with backoff; reconnection with backoff for any live stream; resource-aware concurrency caps so **market-wide screening never interferes with active OCI trading processes** (screening reads go through the read-only gateway with its own rate budget; no scanner mutation). Benchmarks recorded: CPU, memory, latency, network, cache hit-rate, chart-instance count, concurrent browser sessions.

---

## 6. Phasing & milestones (each validated milestone → commit + recovery tag)

| # | Milestone | Repos | Tag |
|---|---|---|---|
| M7.0 | Spec committed + shared contracts (types/pydantic/sql stubs) | both | `m7-0-contracts-local` |
| M7.1 | opsgateway market-data endpoints + unit tests + live read verify | C-Engine | `m7-1-opsgateway-marketdata-local` |
| M7.2 | GLACIAL backend proxy + market-data routes + tests | GLACIAL | `m7-2-backend-marketdata-local` |
| M7.3 | Supabase migrations + UniverseRepository + entitlement enforcement + RLS tests | GLACIAL | `m7-3-universe-persistence-local` |
| M7.4 | Charting layer (lightweight-charts components) + vitest | GLACIAL | `m7-4-charting-local` |
| M7.5 | Screening UI (grid/cards/discovery/filters/search/pagination/perf) | GLACIAL | `m7-5-screening-ui-local` |
| M7.6 | Universe builder (draft slice + panel + persistence client) | GLACIAL | `m7-6-universe-builder-local` |
| M7.7 | Expanded chart modal | GLACIAL | `m7-7-expanded-chart-local` |
| M7.8 | Strategy Lab handoff + landing | GLACIAL | `m7-8-lab-handoff-local` |
| M7.9 | E2E acceptance + benchmarks + consolidated report | both | `m7-9-m7-complete-local` |

**Parallelization:** after M7.0 contracts, M7.1 / M7.2(routes) / M7.3 / M7.4 are independent and run concurrently; M7.5–M7.7 depend on M7.2/M7.4; M7.8 depends on M7.6. Shared contracts gate dependents.

---

## 7. Verification plan (live, autonomous)

- **Connectivity (confirmed):** opsgateway `:8793` healthy + fail-closed; GLACIAL backend `:8080` healthy. OCI tunnel up.
- **Market data (live, read-only):** exercise each new endpoint against genuine Alpaca data via the tunnel; capture real payloads + provenance as evidence. Verify SIP/IEX labeling, session, timestamps, movers entitlement (record whether market-wide or scanner fallback).
- **Supabase:** bring up an **isolated local stack** (`supabase start`) or linked staging for migration + persistence + RLS tests; verify two-user tenant isolation, JWT validation, ownership checks, transactional limit enforcement (concurrent create/duplicate). Local stack currently not serving (`:54321` → `000`) — bring-up is a tracked step; gated/interactive steps handed to the operator as exact `! <cmd>`.
- **ATLAS/Observatory:** verify connectivity + genuine-data visualization **without expanding M7 scope** (verification-only).
- **Builds/tests:** `apps/web` → `tsc --noEmit && vite build`, `vitest run`, `playwright test`; backend → `pytest` (GLACIAL + opsgateway); applicable Rust tests (ATLAS/native). Preserve regression baselines.
- **No mock data for live-data acceptance.** Mocks only for isolated unit tests.

---

## 8. Acceptance criteria (maps to the brief §11)

1. TradingView charts render genuine backend market data. 2. Historical timeframes correct. 3. Charts update incrementally when the feed is active. 4. Card click/checkbox toggles membership correctly. 5. Selection persists across screening ops + authenticated sessions. 6. Saved universes isolated between users (RLS). 7. Strategy Lab receives the correct immutable snapshot. 8. Subscription limits enforced server-side (transactional). 9. Missing/stale data accurately represented. 10. Chart resources released. 11. Existing paper/live services unaffected. 12. Production build + regression pass.

---

## 9. Known blockers & production-readiness framing

- **Strategy Lab engine (M5)** deferred by design — only handoff + read-only landing ship.
- **Alpaca market-wide movers/screener** depend on the account's data entitlement; verified at M7.6, scanner fallback (clearly labeled) otherwise.
- **Market-cap / sector / fundamentals** have no source → permanently marked unavailable until a fundamentals feed is added.
- **Local Supabase** stack not currently serving; bring-up required for persistence acceptance (tracked; operator command provided if gated).
- **Implementation completion ≠ production qualification.** M7 targets a locally-verified, genuine-data integrated implementation; commercial/regulatory/security/live-execution qualification remains a later milestone (P1–P4).
