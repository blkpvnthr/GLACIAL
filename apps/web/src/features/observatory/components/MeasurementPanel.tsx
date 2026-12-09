/**
 * Measurement distribution. By default this is the EXACT analytic statevector probability
 * distribution (|amp|²) — explicitly labelled as analytic, NOT shot-sampled. When ATLAS performed
 * seeded sampling (`result.measurement`), it instead shows the empirical frequencies with the shot
 * count, basis, and seed. Clicking a bar selects that basis state (syncs the Q-sphere + inspector).
 */
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { RunResult } from '../api/types'
import { ket } from '../api/quantum'
import { topNProbabilities, type ProbBar } from '../logic'
import { Card, Pill } from '../../trading/components/ui'

const MAX_BARS = 32

interface BarDatum { ket: string; value: number; basis: number | null; count?: number }

function barBasis(data: unknown): number | null {
  if (data && typeof data === 'object' && 'basis' in data) {
    const b = (data as { basis: unknown }).basis
    return typeof b === 'number' ? b : null
  }
  return null
}

/** Parse an ATLAS basis label (high-qubit-first bit string, optionally ket-wrapped) to an index. */
function basisLabelToIndex(label: string, nQubits: number): number | null {
  const bits = label.replace(/[^01]/g, '')
  if (bits.length !== nQubits || nQubits === 0) return null
  let idx = 0
  for (let k = 0; k < bits.length; k++) {
    // high-qubit-first: leftmost char is qubit n-1
    if (bits[k] === '1') idx |= 1 << (nQubits - 1 - k)
  }
  return idx
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ChartTooltip({ active, payload, empirical }: any) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload as BarDatum
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '6px 10px', fontSize: 11, fontFamily: 'var(--font-family)' }}>
      <div style={{ fontWeight: 700 }}>{d.ket}</div>
      <div className="muted">{empirical ? 'frequency' : 'probability'} = {d.value.toFixed(6)}</div>
      {empirical && d.count != null && <div className="muted">count = {d.count}</div>}
    </div>
  )
}

export function MeasurementPanel({ result, selectedBasis, onSelect }: {
  result: RunResult | null
  selectedBasis: number | null
  onSelect: (basis: number | null) => void
}) {
  if (!result) {
    return (
      <Card title="Measurement">
        <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)' }}>No run loaded.</div>
      </Card>
    )
  }

  const nq = result.n_qubits
  const m = result.measurement ?? null
  let bars: BarDatum[]
  let header: string

  if (m) {
    // Empirical frequencies from seeded sampling.
    const entries = Object.entries(m.frequencies)
      .map(([label, freq]) => ({ label, freq, count: m.counts[label] ?? 0 }))
      .sort((a, b) => b.freq - a.freq)
      .slice(0, MAX_BARS)
    bars = entries.map((e) => ({
      ket: /[⟩]/.test(e.label) ? e.label : `|${e.label}⟩`,
      value: e.freq,
      basis: basisLabelToIndex(e.label, nq),
      count: e.count,
    }))
    header = `Empirical frequencies · ${m.executed_shots.toLocaleString()} shots · basis ${m.basis}${m.seed != null ? ` · seed ${m.seed}` : ''}`
  } else {
    const probs = result.final_state.probabilities
    if (probs.length === 0) {
      return (
        <Card title="Measurement" right={<Pill tone="stale">truncated</Pill>}>
          <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)' }}>
            Statevector truncated by ATLAS — no exact probability distribution was transmitted.
          </div>
        </Card>
      )
    }
    const picked: ProbBar[] = probs.length <= MAX_BARS
      ? probs.map((probability, index) => ({ index, ket: ket(index, nq), probability }))
      : topNProbabilities(probs, nq, MAX_BARS)
    bars = picked.map((b) => ({ ket: b.ket, value: b.probability, basis: b.index }))
    header = 'Exact statevector probabilities (analytic, not shot-sampled)'
  }

  const empirical = m != null

  return (
    <Card
      title="Measurement"
      right={<Pill tone={empirical ? 'accent' : 'ok'}>{empirical ? 'SAMPLED' : 'ANALYTIC'}</Pill>}
    >
      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginBottom: 6 }}>{header}</div>
      <div style={{ height: 210, width: '100%' }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 6, right: 6, bottom: 24, left: 4 }}>
            <CartesianGrid stroke="var(--divider)" vertical={false} />
            <XAxis dataKey="ket" stroke="var(--text-muted)" interval={0} angle={-45} textAnchor="end"
              height={46} tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
            <YAxis stroke="var(--text-muted)" domain={[0, 'auto']} width={44}
              tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
            <Tooltip content={<ChartTooltip empirical={empirical} />} cursor={{ fill: 'var(--hover)' }} />
            <Bar dataKey="value" isAnimationActive={false}
              onClick={(data) => { const b = barBasis(data); if (b != null) onSelect(b) }}>
              {bars.map((b, i) => (
                <Cell key={i} cursor={b.basis != null ? 'pointer' : 'default'}
                  fill={b.basis != null && b.basis === selectedBasis ? 'var(--accent)' : '#79aebf'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}
