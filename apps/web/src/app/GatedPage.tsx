import { Card } from '../features/trading/components/ui'

/**
 * Explicit "not yet available" surface for navigation destinations whose backend does
 * not exist yet. It never renders fabricated scientific/computational telemetry or
 * backtest results (directive §M1.3) — it states the capability, the owning track, and
 * the milestone that delivers it.
 */
export function GatedPage({ title, track, milestone, summary }: {
  title: string
  track: string
  milestone: string
  summary: string
}) {
  return (
    <Card title={title}>
      <div style={{ maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span className="cengine-pill cengine-pill--stale" style={{ alignSelf: 'flex-start' }}>
          NOT YET AVAILABLE
        </span>
        <p style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0 }}>{summary}</p>
        <div style={{ display: 'flex', gap: 24, fontSize: 11.5, color: 'var(--text-muted)', borderTop: '1px solid var(--divider)', paddingTop: 10 }}>
          <span>Track: <span className="accent">{track}</span></span>
          <span>Delivered in: <span className="accent">{milestone}</span></span>
        </div>
        <p style={{ fontSize: 10.5, color: 'var(--text-muted)', margin: 0 }}>
          This foundation (M1) deliberately presents only operational features as available.
          No scientific, computational, or performance data is shown until the backing engine
          is integrated and verified.
        </p>
      </div>
    </Card>
  )
}
