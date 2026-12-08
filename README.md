# GLACIAL Financial Intelligence

An independent commercial financial-intelligence platform. GLACIAL lets users describe,
scientifically verify, computationally optimize, backtest, and deploy algorithmic
trading strategies through natural language.

**Describe. Verify. Optimize. Deploy.**

GLACIAL orchestrates four independently maintained engines through versioned contracts
(it does not fork them):

- **C-Engine** — financial application, quantitative research, risk enforcement, execution.
- **STRIX** — independent scientific & evidence verification.
- **ATLAS** — Rust-native quantum scientific computing infrastructure.
- **GLACIAL AI** — conversational orchestration (later milestone).

## Status — M1 (Independent Foundation)

This repository is the standalone GLACIAL foundation. It is operationally independent of
BLKPVNTHR.OS. M1 scope: extracted trading dashboard, GLACIAL branding, independent
Supabase + tenant foundation, FastAPI backend security, **read-only** C-Engine
integration, tenant-isolation tests, engine integration contracts, CI. No live/paper
order submission; engine integrations feature-gated OFF until qualified.

## Layout

```
apps/web/            Standalone Vite + React + TS web app (extracted dashboard)
services/api/        FastAPI backend (auth, tenant context, read-only C-Engine adapter)
supabase/migrations/ Tenant-scoped operational schema (own project)
packages/schemas/    Versioned engine integration contracts
engines/adapters/    C-Engine / STRIX / ATLAS adapter boundaries (+ contracts)
infrastructure/      CI, Vercel, deploy config
docs/                Product spec, architecture, integration, security, ADRs
```

## Development

```
cd apps/web && npm install && npm run dev      # web
cd services/api && pip install -e . && pytest  # backend
```

Requires GLACIAL's **own** Supabase project (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`).
Never reuse the BLKPVNTHR.OS Supabase project.

## Guardrails (M1)

No order submission/modification/cancellation, strategy deployment, position
liquidation, brokerage-credential changes, or live-trading activation. Customer sessions
are never connected to the owner's account01/account02. Secrets never reach the frontend
or AI agent. The canonical C-Engine / STRIX / ATLAS / BLKPVNTHR.OS repositories are
preserved and unmodified.
