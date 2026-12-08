// oxlint-disable react/only-export-components
import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import GlacialLayout from './GlacialLayout'
import { GatedPage } from './GatedPage'

const OverviewPage = lazy(() => import('../features/trading/pages/OverviewPage'))
const PositionsPage = lazy(() => import('../features/trading/pages/PositionsPage'))
const OrdersPage = lazy(() => import('../features/trading/pages/OrdersPage'))
const TerminalPage = lazy(() => import('../features/trading/pages/TerminalPage'))
const StrategiesPage = lazy(() => import('../features/trading/pages/StrategiesPage'))
const RiskPage = lazy(() => import('../features/trading/pages/RiskPage'))
const MarketDataPage = lazy(() => import('../features/trading/pages/MarketDataPage'))

function page(node: React.ReactNode) {
  return <Suspense fallback={<div style={{ padding: 24, color: 'var(--text-muted)' }}>loading…</div>}>{node}</Suspense>
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <GlacialLayout />,
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      // Trading — operational (read-only against the C-Engine gateway via the backend).
      { path: 'overview', element: page(<OverviewPage />) },
      { path: 'positions', element: page(<PositionsPage />) },
      { path: 'orders', element: page(<OrdersPage />) },
      { path: 'terminal', element: page(<TerminalPage />) },
      // Strategy Development — Strategies/Risk/Market Data are observe-only (gateway reads).
      { path: 'strategies', element: page(<StrategiesPage />) },
      { path: 'risk', element: page(<RiskPage />) },
      { path: 'market-data', element: page(<MarketDataPage />) },
      { path: 'strategy-lab', element: <GatedPage title="Strategy Lab" track="A — Commercial product" milestone="M5" summary="Conversational AI strategy development with a declarative strategy specification, safe compilation, and spec-driven backtesting. Requires the strategy-spec architecture (next critical milestone) and the AI agent." /> },
      // Scientific & Computational.
      { path: 'observatory/strix', element: <GatedPage title="STRIX Scientific Observatory" track="B — STRIX verification" milestone="S4" summary="Transparent scientific & financial evidence verification over real STRIX events. Requires STRIX's verification event plane and (for scientific scope) scholarly ingestion to be wired — currently an implementation gap, not fabricated here." /> },
      { path: 'observatory/atlas', element: <GatedPage title="ATLAS Quantum Observatory" track="C — ATLAS computation" milestone="A7" summary="Observable Rust-native computation: workloads, Q-sphere, circuits, measurements, optimization convergence — driven by real ATLAS telemetry. Gated OFF until ATLAS M10 lands compiling and a persistent-worker IPC + telemetry relay exist." /> },
      // Knowledge & Memory.
      { path: 'knowledge-base', element: <GatedPage title="Knowledge Base" track="Integrated intelligence" milestone="I1" summary="Scientific & educational research library with a governed Bronze ingestion pipeline and provenance. Requires the research ingestion pipeline and Bronze lakehouse." /> },
      { path: 'memory', element: <GatedPage title="Memory" track="A — Commercial product" milestone="M6" summary="Your private, persistent strategy repository — saved strategies, conversations, versions, backtests, and verification/optimization results. Requires strategy persistence (M6)." /> },
      // Platform.
      { path: 'integrations', element: <GatedPage title="Integrations" track="A — Commercial product" milestone="M2+" summary="Brokerage and data integrations (per-tenant, encrypted, server-side). Requires the tenant-aware account architecture." /> },
      { path: 'subscription', element: <GatedPage title="Subscription" track="Commercial production" milestone="P1" summary="Plans, entitlements, and billing. Entitlements are enforced server-side; payment never bypasses deployment safeguards." /> },
      { path: 'settings', element: <GatedPage title="Settings" track="A — Commercial product" milestone="M1+" summary="Account, tenant, and preference settings. The tenant & preference foundation lands in M1; the settings surface is built on top in a later milestone." /> },
      { path: '*', element: <Navigate to="/overview" replace /> },
    ],
  },
])
