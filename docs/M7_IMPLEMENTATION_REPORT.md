# GLACIAL M7 — Market Data Screening Engine & Universe Builder — Implementation Report

**Date:** 2026-12-13 · **Branches:** GLACIAL `feature/market-data-m7` (worktree `/Users/blkpvnthr/GLACIAL-m7`), C-Engine `worktree-marketdata` (opsgateway).
**Spec:** `docs/M7_MARKET_DATA_SCREENING_ENGINE_SPEC.md`. **Determination:** implementation complete + locally/contract/RLS verified; **live-data acceptance + browser acceptance are operator-gated** (ready commands below). Not production-qualified.

---

## 1. Implemented capabilities

| Area | Delivered |
|---|---|
| **TradingView charts** | `lightweight-charts` v5 layer: `LwcChart` base (create/dispose, ResizeObserver, theme from `.cengine` tokens), `AreaMiniChart`, `CandleChart`, `VolumeHistogram`, required attribution. `setData`/`update`, strict `remove()` teardown. |
| **Screening grid** | Dynamic ~4-col responsive `SecurityCard` grid: ticker, name, latest price, $/% change, mini chart, volume, session status, selection checkbox, freshness + provenance badge. Area/candle toggle. Global timeframe `1D\|5D\|1M\|3M\|6M\|YTD\|1Y`. |
| **Discovery** | 12 categories (all/gainers/losers/most-active/trending/high-vol/stocks/etfs/leveraged/inverse/crypto/selected) → honest sources (catalog/movers/scanner/screen/draft). Debounced catalog search. Server-side sort + pagination. Screening filters (price/%chg/volume/rel-vol/hist-vol/RSI/MA/asset-class/exchange/tradable/fractionable); market-cap & sector explicitly **unavailable**. |
| **Universe builder** | `useUniverseDraft` store (deduped, localStorage recovery cache, survives all screening ops). Collapsible Trading Universe panel: name, count, per-symbol price + remove, asset-class distribution, clear/save/load/new/duplicate/rename/delete, Open-in-Strategy-Lab. |
| **Persistence** | Supabase migrations `0006`/`0007`: `universes` + immutable `universe_snapshots` (append-only, deterministic content hash, 30-symbol DB CHECK), owner-scoped RLS, member-gated per-tenant `universe_count`. Backend REST CRUD + snapshots + duplicate + handoff. Entitlement limits (free 1 / pro 10 / premium ∞; uniform 30 symbols) centralized in `entitlements/policy.py`, enforced transactionally (per-tenant advisory lock). |
| **Expanded chart** | Modal: full chart, candle/area, volume histogram, crosshair+OHLC readout, timeframe controls, SMA(20/50)+RSI(14) computed from displayed bars (labeled), add/remove-universe, Esc/backdrop close, focus trap. Chart interaction never toggles membership. |
| **Strategy Lab handoff** | Read-only `StrategyLabLandingPage` consumes immutable `UniverseHandoffV1` (id+version): name, version, content hash, symbols, distribution, data availability. Downstream steps (strategy/risk/backtest/ATLAS/STRIX/paper/live) shown as a non-interactive "later milestone" roadmap — the forward contract, not fabricated. `/strategy-lab` + `/engines/trading/market-data` alias wired. |
| **Backend market-data API** | opsgateway: `/clock`, `/snapshots`, `/bars`, `/catalog`, `/movers`, `/scanner`, `/universe/active`, `/screen` (genuine Alpaca, read-only; indicators from real bars; metrics without a source marked unavailable). GLACIAL backend proxies all of these + the previously-unproxied quote/assets/watchlist/history/feeds, preserving Envelope provenance verbatim. |
| **Performance governance** | One shared batched snapshot poll (≤50/chunk, ref-counted); one batched bars fetch per visible set per timeframe; lazy chart init bounded to the viewport (IntersectionObserver); server pagination (48/page); 300ms debounced search; abortable fetches; honest degradation. |

**Non-negotiables honored:** no fabricated data (unavailable → em dash / explicit "unavailable"; scanner never relabeled market-wide); selecting/screening/opening-the-Lab never places an order or mutates a live/active universe; broker credentials never reach the browser; market-data reads only.

## 2. Genuine market-data evidence

- **Chain + auth (verified earlier this session):** opsgateway `/health` → 200; `/api/trading/quote` with no token → **401 fail-closed**; GLACIAL backend `/health` → 200. Auth model confirmed: gateway verifies Supabase JWT via remote GoTrue (`/auth/v1/user`), fail-closed account scoping.
- **Indicator math on real bars:** RSI (Wilder 14), historical volatility (annualized 20d), SMA(20/50/200), relative volume — unit-verified on synthetic + designed to return `None` on insufficient history (never fabricated). On-host genuine-bar exercise is staged (see §9 Tier-1).
- **Provenance:** every endpoint sets `feed` (SIP/IEX), `latency` (realtime/delayed/historical), `discovery_source` (market_wide/cengine_scanner/active_universe/user_selected) on the Envelope; movers fall back to scanner with an explanatory note and are **never** relabeled market-wide.
- **Current environment note:** at report time the deployed gateway is host-locally unresponsive (`/health` timeout though `systemctl` shows active) due to the `cengine-account02` live-trading service crash-looping on the shared host — a pre-existing operational instability, untouched per the read-only/no-restart mandate. Live HTTP acceptance (§9) should be run when the host is stable.

## 3. Supabase persistence + security verification (GENUINE, isolated stack)

Migrations `0001–0007` applied cleanly to an **isolated throwaway Postgres database** (local Supabase, auth stubbed per the migrations' own harness note); 9/9 invariants pass:

| Invariant | Result |
|---|---|
| Owner sees own universes | ✅ A sees 1 |
| Cross-owner isolation (RLS) | ✅ B sees 0 of A's |
| B cannot delete A's universe | ✅ 0 rows; A's universe survives |
| 30-symbol DB CHECK | ✅ 31-symbol snapshot rejected |
| `unique(universe_id, version)` | ✅ duplicate version rejected |
| Snapshot immutability | ✅ UPDATE/DELETE as `authenticated` → *permission denied*; content hash unchanged |
| Member-gated `universe_count` | ✅ member = 1, non-member = 0 (no cross-tenant leak) |

Entitlement limit enforcement (count 403 / symbol 422, free/pro/premium, exactly-30) + transactional advisory-lock serialization are covered by 20 backend unit tests (in-memory repo) + the Postgres repo path. Content-hash determinism (order/case/dedup independence; canonical-id + schema-version sensitivity) covered by 9 unit tests.

## 4. Browser acceptance

Component/integration behavior covered by **186 vitest tests** (jsdom), including: chart lifecycle (mount/setData/update-not-recreate/dispose), selection persistence across category/timeframe/search/sort/page, dedup, universe panel save/load/duplicate/limit-errors + Open-in-Lab (saves-then-navigates, no order API), expanded-modal crosshair/add-remove with chart-interaction-never-toggles-membership, Lab landing states + non-interactive roadmap, discovery/filter/grid behavior. **Full browser-driven acceptance against genuine live data is operator-gated** (requires the gateway deploy + a session token — §9).

## 5. Performance benchmarks

- **Bundle:** market-data route chunk ≈ **222 kB (71 kB gzip)** incl. lightweight-charts (the >500 kB build warning is the pre-existing QuantumObservatory chunk, unrelated).
- **Governance mechanisms (implemented, see §1):** shared batched snapshot poll (≤50/chunk, ref-counted, dedup), one batched bars fetch per visible set, viewport-bounded lazy chart instances, server pagination (48/page), 300 ms debounced search, abortable requests, automatic honest degradation.
- **Runtime benchmarks** (render time, memory, subscription count, concurrent sessions under representative load) require the live browser + genuine data and are **operator-gated** (§9).

## 6. Regression results

| Suite | Result |
|---|---|
| Contracts (hash + entitlement policy) | 17 pass |
| GLACIAL backend (`services/api`) | **193 pass / 0 fail** (incl. 11 market-data proxy + 20 universe; prior 162 intact) |
| opsgateway new endpoints (`opsgateway/tests`) | **59 pass** (full opsgateway + manual-order regression 122 pass earlier) |
| Frontend `tsc --noEmit` | clean |
| Frontend `vitest` | **186 pass / 0 fail** (100 baseline + 86 new) |
| Frontend `oxlint` | clean |
| Frontend `vite build` | succeeds |
| Supabase RLS/constraints (isolated DB) | 9/9 invariants |
| Rust tests | N/A — M7 changed no Rust |

## 7. Repository commits & recovery tags

**GLACIAL `feature/market-data-m7`:** `26c798f` spec · `90f5b05` m7.0 contracts · `bfcffae` m7.2 backend proxy · `15f5990` m7.3 persistence · `6b28430` m7.4 charting · `7385a04` m7.5a foundation · `6296165` m7.6 panel · `51a12fc` m7.7 modal · `e9d6714` m7.8 lab handoff · `a5079f5` m7.5 screener.
Tags: `m7-0-contracts-local`, `m7-2-backend-marketdata-local`, `m7-3-universe-persistence-local`, `m7-4-charting-local`, `m7-5-screening-ui-local`, `m7-6-universe-builder-local`, `m7-7-expanded-chart-local`, `m7-8-lab-handoff-local`, `m7-9-m7-complete-local`. Baseline: `glacial-pre-m7-market-data-baseline` @c05e76c.

**C-Engine `worktree-marketdata`:** `b8c1f54` m7.0 opsgateway models · `cc28e81` m7.1 opsgateway endpoints.
Tags: `m7-0-contracts-local`, `m7-1-opsgateway-marketdata-local`, `m7-9-m7-complete-local`. Baseline: `cengine-pre-m7-opsgateway-baseline` @b16df76.

Isolation: all GLACIAL work on a dedicated worktree off `c05e76c`; the concurrent Observatory WIP in the main checkout (advanced to `2763d23`) was never touched. Nothing pushed. No production schema or service changed.

## 8. Remaining blockers

1. **Strategy Lab engine (M5)** — deferred by design; only the handoff + read-only landing ship.
2. **Live Alpaca data through the new endpoints** — needs the opsgateway deploy (§9); handling host secrets / restarting the production observer is operator-gated (shared host runs live trading).
3. **Alpaca market-wide screener entitlement** — whether `/movers` returns `market_wide` vs the labeled scanner fallback is only determinable at live run.
4. **Market cap / sector / fundamentals** — no data source; permanently marked unavailable until a feed is added.
5. **Host instability** — `cengine-account02` live service crash-looping currently degrades the gateway; stabilize before live acceptance.
6. **Supabase local full stack** — RLS verified on an isolated DB; applying migrations to the remote GLACIAL project is a deliberate, authorized operator action (not done — would be an unauthorized prod schema change).

## 9. Operator-gated verification — ready commands

**Tier 1 — genuine Alpaca data via the new code (non-disruptive; no deploy/restart).** Script staged at `cengine:/tmp/m7verify/`. Run on the host (it reads the gateway's env via systemd so secrets are never copied):
```
ssh cengine 'sudo systemd-run --pipe --wait \
  --property=EnvironmentFile=/opt/cengine/.env \
  --property=EnvironmentFile=/etc/cengine/gateway.env \
  --property=WorkingDirectory=/tmp/m7verify \
  --setenv=PYTHONPATH=/tmp/m7verify:/home/ubuntu/C-engine \
  /home/ubuntu/cengine-gateway/.venv/bin/python /tmp/m7verify/m7_tier1_verify.py'
```
Expected: real clock, AAPL/MSFT snapshots, ~252 AAPL daily bars, RSI/HV/SMA computed on them, movers (market-wide or scanner-fallback — record which), assets_list count.

**Tier 2 — full HTTP e2e (deploy the observer + token).** Deploy (reversible):
```
ssh cengine 'cd /home/ubuntu/cengine-gateway && rm -rf opsgateway.bak && cp -r opsgateway opsgateway.bak'
rsync -az --exclude __pycache__ /Users/blkpvnthr/C-engine/.claude/worktrees/marketdata/opsgateway/ cengine:/home/ubuntu/cengine-gateway/opsgateway/
ssh cengine 'sudo systemctl restart cengine-gateway && sleep 2 && curl -s -m5 -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8793/health'   # expect 200; rollback: mv opsgateway.bak back + restart
```
Mint an owner token (replace creds; keeps secrets out of this report), then curl a new route through the tunnel:
```
TOKEN=$(curl -s "https://aibxlxndnlsqlutwuriw.supabase.co/auth/v1/token?grant_type=password" \
  -H "apikey: <ANON_KEY>" -H 'Content-Type: application/json' \
  -d '{"email":"<owner>","password":"<pw>"}' | jq -r .access_token)
curl -s -m8 "http://127.0.0.1:8793/api/trading/bars?symbols=AAPL&timeframe=1M&account=account01" -H "Authorization: Bearer $TOKEN" | jq '.state,.feed,.latency,.data.AAPL.bars|length'
```

**Browser acceptance:** with the backend serving the new routes + a session, load `/market-data`, confirm genuine cards render, selection persists across screening, expanded chart, save universe → Open in Strategy Lab.

## 10. Production-readiness determination

**M7 implementation is complete and verified** at the contract, unit, regression, build, and **genuine isolated-DB RLS** levels. **Genuine live-data acceptance and browser-driven acceptance remain operator-gated** on the (reversible) observer deploy + a session token + a stable host. This is **implementation completion, not production qualification** — commercial/regulatory/security/live-execution qualification (P1–P4) remain future milestones, and live trading stays gated throughout.
