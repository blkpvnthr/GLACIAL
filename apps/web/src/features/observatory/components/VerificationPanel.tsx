/**
 * Verification + provenance. Surfaces ATLAS's own verification verdict, the zero-cost attestation
 * ($0.00, fail-closed), the evidence hash, and the provenance string. It states explicitly that the
 * evaluator is the ATLAS local harness — NOT an independent STRIX verification — so the verdict is
 * never over-claimed.
 */
import type { RunResult } from '../api/types'
import { Card, Pill } from '../../trading/components/ui'

function Row({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 8, padding: '3px 0', alignItems: 'baseline' }}>
      <span style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontSize: 11.5, wordBreak: mono ? 'break-all' : 'normal', fontVariantNumeric: 'tabular-nums' }}>{children}</span>
    </div>
  )
}

function verdictTone(verdict: string): 'ok' | 'down' | 'stale' | 'default' {
  const v = verdict.toLowerCase()
  if (v.includes('verif') || v.includes('pass') || v.includes('ok')) return 'ok'
  if (v.includes('fail') || v.includes('reject')) return 'down'
  if (v) return 'stale'
  return 'default'
}

export function VerificationPanel({ result }: { result: RunResult | null }) {
  if (!result) {
    return (
      <Card title="Verification">
        <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)' }}>No run loaded.</div>
      </Card>
    )
  }
  const v = result.verification

  return (
    <Card
      title="Verification & Provenance"
      right={v ? <Pill tone={verdictTone(v.verdict)}>{v.verdict}</Pill> : <Pill tone="stale">no verification</Pill>}
    >
      {v ? (
        <>
          <Row label="method">{v.method}</Row>
          <Row label="reference">{v.reference}</Row>
          <Row label="error">{v.error != null ? v.error.toExponential(3) : '—'}</Row>
          <Row label="evaluator">
            {v.evaluator} <span className="muted">(ATLAS local harness — not independent STRIX)</span>
          </Row>
          {v.notes && <Row label="notes"><span className="muted">{v.notes}</span></Row>}
        </>
      ) : (
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', paddingBottom: 6 }}>
          ATLAS returned no verification record for this run.
        </div>
      )}
      <div style={{ borderTop: '1px solid var(--divider)', marginTop: 8, paddingTop: 8 }}>
        <Row label="cost"><span className="pos">${result.cost_usd.toFixed(2)}</span> <span className="muted">(zero-cost, fail-closed)</span></Row>
        <Row label="evidence" mono>{result.evidence_hash ?? '—'}</Row>
        <Row label="provenance"><span className="muted">{result.provenance}</span></Row>
      </div>
    </Card>
  )
}
