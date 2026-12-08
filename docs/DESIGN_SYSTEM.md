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
The official GLACIAL iceberg wordmark was **supplied by the owner (2026-12-08)** and is integrated:
- `apps/web/public/glacial-logo.png` — full horizontal lockup (faceted cyan iceberg + reflection +
  "GLACIAL" in slate `#203746`), 2000×667 RGBA, transparent background. Used in the expanded sidebar
  brand at 30px height; reads cleanly on the light `#EEF0F4` surface.
- `apps/web/public/glacial-mark.png` — iceberg emblem only (600×600, cropped from the lockup), used in
  the collapsed sidebar rail. `favicon-16/32.png` + `apple-touch-icon.png` (180) are downscales of the
  emblem; wired in `index.html`.

The earlier typographic placeholder and the mis-supplied IP-pyramid image were removed. The emblem was
cropped from the owner's supplied asset — no replacement emblem was invented.
