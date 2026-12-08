# GLACIAL Design System

Institutional trading-workstation aesthetic: terminal-style monospace, compact
information-dense layouts, collapsible sidebar, heather/light-grey surfaces, restrained cyan
accent, thin component borders, minimal shadows, tabular numeric alignment.

## Tokens (initial)
| Token | Value |
|---|---|
| Primary accent | `#03E3FC` |
| Positive | `#1CFC03` (AA-legible green substituted where contrast requires) |
| Negative | `#E80F00` |
| Primary dark slate | `#203746` |
| Heather grey | `#9CA3AF` |
| Main background | `#EEF0F4` |
| Secondary background | `#E6EBF1` |
| Card background | `#F8F9FB` |
| Typography | JetBrains Mono (terminal-style monospace) |

The trading surface's scoped system (`apps/web/src/features/trading/theme.css`, `.cengine`)
already implements the light-grey + turquoise palette and metric-card border semantics
(equity=turquoise, P&L dynamic, BP/cash grey). Financial meaning is never color-only — explicit
+/- signs + accessible text accompany color.

## Logo
The approved iceberg wordmark asset was **not supplied** (the `glacial-ip*.png` in Downloads is
an IP-strategy pyramid, retained as a brand asset at `apps/web/public/glacial-ip-pyramid.png`).
A typographic wordmark placeholder is used; `apps/web/public/glacial-logo.svg` is reserved for the
real asset. No replacement emblem was generated (per directive).
