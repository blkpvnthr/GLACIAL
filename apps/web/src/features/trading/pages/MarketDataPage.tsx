/**
 * M7.5 — the Market Data route now renders the full Screening Engine, which lives in the
 * self-contained `market-data` feature. This module is kept only so the router's existing
 * lazy import path (`../features/trading/pages/MarketDataPage`) stays stable; it re-exports the
 * real page (default export preserved) without the router needing to change.
 */
export { default } from '../../market-data/pages/MarketDataPage'
