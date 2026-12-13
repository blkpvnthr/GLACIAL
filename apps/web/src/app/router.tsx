// oxlint-disable react/only-export-components
import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import GlacialLayout from './GlacialLayout'
import { GatedPage } from './GatedPage'
import { RequireAuth } from './auth/RequireAuth'

const OverviewPage = lazy(() => import('../features/trading/pages/OverviewPage'))
const PositionsPage = lazy(() => import('../features/trading/pages/PositionsPage'))
const OrdersPage = lazy(() => import('../features/trading/pages/OrdersPage'))
const TerminalPage = lazy(() => import('../features/trading/pages/TerminalPage'))
const StrategiesPage = lazy(() => import('../features/trading/pages/StrategiesPage'))
const RiskPage = lazy(() => import('../features/trading/pages/RiskPage'))
const MarketDataPage = lazy(() => import('../features/trading/pages/MarketDataPage'))
const QuantumObservatoryPage = lazy(() => import('../features/observatory/pages/QuantumObservatoryPage'))
const StrategyLabLandingPage = lazy(() => import('../features/strategy-lab/pages/StrategyLabLandingPage'))

// Auth "front door" — public and step-up flows (own full-screen branded layout).
const LoginPage = lazy(() => import('../features/auth/pages/LoginPage'))
const RegisterPage = lazy(() => import('../features/auth/pages/RegisterPage'))
const VerifyEmailPage = lazy(() => import('../features/auth/pages/VerifyEmailPage'))
const ForgotPasswordPage = lazy(() => import('../features/auth/pages/ForgotPasswordPage'))
const ResetPasswordPage = lazy(() => import('../features/auth/pages/ResetPasswordPage'))
const AuthCallbackPage = lazy(() => import('../features/auth/pages/AuthCallbackPage'))
const MfaEnrollPage = lazy(() => import('../features/auth/pages/MfaEnrollPage'))
const MfaChallengePage = lazy(() => import('../features/auth/pages/MfaChallengePage'))
const LegalPage = lazy(() => import('../features/auth/pages/LegalPage'))
const AccountSecurityPage = lazy(() => import('../features/settings/pages/AccountSecurityPage'))

function page(node: React.ReactNode) {
  return <Suspense fallback={<div style={{ padding: 24, color: 'var(--text-muted)' }}>loading…</div>}>{node}</Suspense>
}

// Full-screen fallback for auth routes so the chunk-load flash fills the viewport.
const authFallback = (
  <div style={{
    minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#eef2f7',
    color: '#203746', fontFamily: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace", fontSize: 13,
  }}>loading…</div>
)
function authPage(node: React.ReactNode) {
  return <Suspense fallback={authFallback}>{node}</Suspense>
}

export const router = createBrowserRouter([
  // ---- Public auth routes (no app shell, no session required) ----
  { path: '/login', element: authPage(<LoginPage />) },
  { path: '/register', element: authPage(<RegisterPage />) },
  { path: '/verify-email', element: authPage(<VerifyEmailPage />) },
  { path: '/forgot-password', element: authPage(<ForgotPasswordPage />) },
  { path: '/reset-password', element: authPage(<ResetPasswordPage />) },
  { path: '/auth/callback', element: authPage(<AuthCallbackPage />) },
  { path: '/legal/terms', element: authPage(<LegalPage kind="terms" />) },
  { path: '/legal/privacy', element: authPage(<LegalPage kind="privacy" />) },

  // ---- Protected full-screen auth flows (session required, no app shell) ----
  { path: '/mfa-enroll', element: <RequireAuth>{authPage(<MfaEnrollPage />)}</RequireAuth> },
  { path: '/mfa-challenge', element: <RequireAuth>{authPage(<MfaChallengePage />)}</RequireAuth> },

  // ---- Protected application shell — every route below requires a session ----
  {
    path: '/',
    element: (
      <RequireAuth>
        <GlacialLayout />
      </RequireAuth>
    ),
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
      // Documented brief URL `/engines/trading/market-data` is an alias to the same page.
      { path: 'engines/trading/market-data', element: page(<MarketDataPage />) },
      // M7.8 — read-only Strategy Lab landing that consumes an immutable universe snapshot.
      // Downstream strategy/backtest/optimize/verify/promote are a declared roadmap (M5+), not built here.
      { path: 'strategy-lab', element: page(<StrategyLabLandingPage />) },
      // Scientific & Computational.
      { path: 'quantum-observatory', element: page(<QuantumObservatoryPage />) },
      { path: 'observatory/strix', element: <GatedPage title="STRIX Scientific Observatory" track="B — STRIX verification" milestone="S4" summary="Transparent scientific & financial evidence verification over real STRIX events. Requires STRIX's verification event plane and (for scientific scope) scholarly ingestion to be wired — currently an implementation gap, not fabricated here." /> },
      { path: 'observatory/atlas', element: <GatedPage title="ATLAS Quantum Observatory" track="C — ATLAS computation" milestone="A7" summary="Observable Rust-native computation: workloads, Q-sphere, circuits, measurements, optimization convergence — driven by real ATLAS telemetry. Gated OFF until ATLAS M10 lands compiling and a persistent-worker IPC + telemetry relay exist." /> },
      // Knowledge & Memory.
      { path: 'knowledge-base', element: <GatedPage title="Knowledge Base" track="Integrated intelligence" milestone="I1" summary="Scientific & educational research library with a governed Bronze ingestion pipeline and provenance. Requires the research ingestion pipeline and Bronze lakehouse." /> },
      { path: 'memory', element: <GatedPage title="Memory" track="A — Commercial product" milestone="M6" summary="Your private, persistent strategy repository — saved strategies, conversations, versions, backtests, and verification/optimization results. Requires strategy persistence (M6)." /> },
      // Platform.
      { path: 'integrations', element: <GatedPage title="Integrations" track="A — Commercial product" milestone="M2+" summary="Brokerage and data integrations (per-tenant, encrypted, server-side). Requires the tenant-aware account architecture." /> },
      { path: 'subscription', element: <GatedPage title="Subscription" track="Commercial production" milestone="P1" summary="Plans, entitlements, and billing. Entitlements are enforced server-side; payment never bypasses deployment safeguards." /> },
      { path: 'settings', element: <GatedPage title="Settings" track="A — Commercial product" milestone="M1+" summary="Account, tenant, and preference settings. The tenant & preference foundation lands in M1; the settings surface is built on top in a later milestone." /> },
      // Account security — real, operational auth controls (M0).
      { path: 'settings/security', element: page(<AccountSecurityPage />) },
      { path: '*', element: <Navigate to="/overview" replace /> },
    ],
  },
])
