/**
 * Strategy Lab — read-only landing (M7.8).
 *
 * Consumes an IMMUTABLE universe snapshot via the versioned `UniverseHandoffV1` contract
 * (§3.6 / §5G of the M7 spec). This surface deliberately implements NOTHING downstream of
 * the handoff: strategy selection, risk config, backtesting, ATLAS optimization, STRIX
 * verification, and paper/live promotion are declared as a forward roadmap only — never
 * fabricated. Opening a universe here never modifies a live trading universe and never
 * places an order (spec §1 non-negotiables).
 */
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { universeApi } from '../../market-data/api/client'
import { TradingApiError } from '../../trading/api/client'
import type { UniverseHandoffV1 } from '../../market-data/api/types'
import { Card, Pill } from '../../trading/components/ui'

// Forward-contract slots (UniverseHandoffV1 reserves these; they are ABSENT in M7). The Lab
// renders them as an explicit, non-interactive roadmap so the product boundary is honest.
const ROADMAP: { step: string; detail: string }[] = [
  { step: 'Strategy selection', detail: 'Declarative, compiled strategy specification applied to this universe.' },
  { step: 'Risk configuration', detail: 'Position sizing, exposure limits, and drawdown controls.' },
  { step: 'Historical backtesting', detail: 'Net-of-cost simulation over the snapshot symbols.' },
  { step: 'ATLAS optimization', detail: 'Rust-native parameter / portfolio optimization.' },
  { step: 'STRIX verification', detail: 'Transparent falsification and out-of-sample / holdout evidence.' },
  { step: 'Paper-trading promotion', detail: 'Forward paper validation before any capital is at risk.' },
  { step: 'Authorized live execution', detail: 'Gated, explicitly-authorized promotion to the C-Engine runtime.' },
]

const AVAIL_TONE: Record<string, 'ok' | 'stale' | 'down'> = {
  available: 'ok',
  delayed: 'stale',
  unavailable: 'down',
}

function fmtTimestamp(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-US', { hour12: false })
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '6px 0', borderBottom: '1px solid var(--divider)' }}>
      <span className="muted" style={{ fontSize: 11.5 }}>{label}</span>
      <span style={{ fontSize: 12, textAlign: 'right', wordBreak: 'break-word' }}>{children}</span>
    </div>
  )
}

function EmptyInvitation() {
  return (
    <Card title="Strategy Lab">
      <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span className="cengine-pill cengine-pill--accent" style={{ alignSelf: 'flex-start' }}>READ-ONLY</span>
        <p style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0 }}>
          Open a universe from Market Data to start a strategy. The Lab loads an immutable,
          versioned snapshot of your selected symbols — it never changes your selection and
          never places an order.
        </p>
        <Link to="/market-data" className="cengine-btn cengine-btn--accent" style={{ alignSelf: 'flex-start', textDecoration: 'none' }}>
          Go to Market Data
        </Link>
      </div>
    </Card>
  )
}

function Roadmap() {
  return (
    <Card title="Workflow roadmap">
      <div aria-label="Downstream workflow steps" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <p style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--text-muted)', margin: '0 0 2px' }}>
          M7 delivers discovery → universe → handoff. Everything below is the forward contract —
          declared, not yet built. No step here is interactive, and none of its data is fabricated.
        </p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {ROADMAP.map(({ step, detail }, i) => (
            <li key={step} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '8px 0', borderBottom: i < ROADMAP.length - 1 ? '1px solid var(--divider)' : 'none' }}>
              <span className="muted" style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', minWidth: 18 }}>{i + 1}.</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600 }}>{step}</span>
                <span className="muted" style={{ display: 'block', fontSize: 11, lineHeight: 1.5 }}>{detail}</span>
              </span>
              <span className="cengine-pill cengine-pill--stale" style={{ flex: '0 0 auto', whiteSpace: 'nowrap' }}>
                Available in a later milestone
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

function HandoffView({ handoff }: { handoff: UniverseHandoffV1 }) {
  const distribution = Object.entries(handoff.asset_class_distribution)
  const availability = Object.entries(handoff.data_availability)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card
        title={handoff.name}
        right={<Pill tone="accent">snapshot v{handoff.snapshot_version}</Pill>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Field label="Snapshot version">v{handoff.snapshot_version}</Field>
          <Field label="Content hash">
            <code style={{ fontSize: 11 }} title={handoff.content_hash}>{handoff.content_hash.slice(0, 12)}…</code>
          </Field>
          <Field label="Snapshot created">{fmtTimestamp(handoff.snapshot_created_at)}</Field>
          <Field label="Symbols">{handoff.symbols.length}</Field>
        </div>
        <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6, margin: '12px 0 0' }}>
          Immutable handoff (contract v{handoff.contract_version}). Opening a universe here never
          modifies a live trading universe and never places an order.
        </p>
      </Card>

      <div className="cengine-split">
        <Card title="Symbols">
          <table className="cengine-table">
            <thead><tr><th>Symbol</th><th>Asset class</th></tr></thead>
            <tbody>
              {handoff.symbols.length === 0 && (
                <tr><td colSpan={2} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 14 }}>no symbols in snapshot</td></tr>
              )}
              {handoff.symbols.map((s) => (
                <tr key={s.canonical_id ?? s.symbol}>
                  <td style={{ fontWeight: 600 }}>{s.symbol}</td>
                  <td className="muted">{s.asset_class}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card title="Asset-class distribution">
            {distribution.length === 0 ? (
              <span className="muted" style={{ fontSize: 12 }}>—</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {distribution.map(([cls, count]) => (
                  <Pill key={cls} tone="default">{cls}: {count}</Pill>
                ))}
              </div>
            )}
          </Card>

          <Card title="Data availability">
            {availability.length === 0 ? (
              <span className="muted" style={{ fontSize: 12 }}>—</span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {availability.map(([metric, status]) => (
                  <Field key={metric} label={metric}>
                    <Pill tone={AVAIL_TONE[status] ?? 'down'}>{status}</Pill>
                  </Field>
                ))}
              </div>
            )}
            <p className="muted" style={{ fontSize: 10.5, lineHeight: 1.6, margin: '10px 0 0' }}>
              Fundamentals such as market cap and sector have no source and are reported
              unavailable — never estimated.
            </p>
          </Card>
        </div>
      </div>

      <Roadmap />
    </div>
  )
}

export default function StrategyLabLandingPage() {
  const [params] = useSearchParams()
  const universeId = params.get('universe')
  const versionParam = params.get('version')
  const version = versionParam != null && versionParam !== '' ? Number(versionParam) : undefined

  const [handoff, setHandoff] = useState<UniverseHandoffV1 | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!universeId) {
      setHandoff(null)
      setError(null)
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setHandoff(null)
    setError(null)
    universeApi.handoff(universeId, Number.isFinite(version as number) ? version : undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        setHandoff(res)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || (err as Error)?.name === 'AbortError') return
        setError(err instanceof TradingApiError ? err.message : 'request failed')
        setLoading(false)
      })
    return () => controller.abort()
  }, [universeId, version])

  if (!universeId) return <EmptyInvitation />

  if (loading) {
    return (
      <Card title="Strategy Lab">
        <span className="muted" style={{ fontSize: 12 }}>Loading universe snapshot…</span>
      </Card>
    )
  }

  if (error || !handoff) {
    return (
      <Card title="Strategy Lab">
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span className="cengine-pill cengine-pill--down" style={{ alignSelf: 'flex-start' }}>UNAVAILABLE</span>
          <p style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0 }}>
            Couldn't load that universe. It may not exist, the requested version may be missing,
            or you may not have access to it.
          </p>
          {error && <code className="muted" style={{ fontSize: 11 }}>{error}</code>}
          <Link to="/market-data" className="cengine-btn" style={{ alignSelf: 'flex-start', textDecoration: 'none' }}>
            Back to Market Data
          </Link>
        </div>
      </Card>
    )
  }

  return <HandoffView handoff={handoff} />
}
