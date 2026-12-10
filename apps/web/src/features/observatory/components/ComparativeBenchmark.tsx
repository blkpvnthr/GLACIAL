/**
 * Comparative optimization benchmark (CP6 §4): the SAME mathematical problem solved by several
 * algorithms, shown side by side. All numbers are genuine ATLAS results; the optimality gap is
 * computed only against a genuine exact reference when one is present. This panel does NOT imply
 * quantum advantage — it ranks the genuine objective in the problem's own sense and labels the
 * reference honestly. Identical objective / constraints / seed across all runs (stated in the UI).
 */
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { ComparisonSummary } from '../compareLogic'
import { Card, Pill } from '../../trading/components/ui'

const SERIES_COLORS = ['#03e3fc', '#f5a623', '#7ed321', '#bd10e0', '#ff6b6b', '#4a90e2']

function fmt(n: number | null | undefined, d = 6): string {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(d) : '—'
}

/** Merge the per-algorithm trajectories into a single {iter, <algo>:objective} row set for overlay. */
function mergedTrajectory(summary: ComparisonSummary): Record<string, number>[] {
  const maxIter = Math.max(0, ...summary.outcomes.map((o) => o.trajectory.length))
  const rows: Record<string, number>[] = []
  for (let i = 0; i < maxIter; i++) {
    const row: Record<string, number> = { iter: i }
    for (const o of summary.outcomes) {
      const p = o.trajectory[i]
      if (p) row[o.requestedAlgorithm] = p.objective
    }
    rows.push(row)
  }
  return rows
}

export function ComparativeBenchmark({ summary, problemLabel, running, onClear }: {
  summary: ComparisonSummary | null
  problemLabel: string
  running: boolean
  onClear: () => void
}) {
  if (!summary && !running) return null
  const merged = summary ? mergedTrajectory(summary) : []
  const anyTrajectory = merged.length > 0

  return (
    <Card
      title="Comparative Benchmark"
      right={
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {running && <Pill tone="stale">RUNNING…</Pill>}
          {summary?.reference != null && <Pill tone="accent">exact reference {fmt(summary.reference, 4)}</Pill>}
          <button className="cengine-btn obs-btn--mini" onClick={onClear} disabled={running}>Clear</button>
        </span>
      }
    >
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 8 }}>
        Identical objective, constraints &amp; seed across all runs ({problemLabel}). Numbers are genuine
        ATLAS results; the optimality gap is vs the exact reference where one ran. This does not assert
        quantum advantage — it ranks the genuine objective ({summary?.sense ?? 'minimize'}).
      </div>

      {summary && (
        <div style={{ overflowX: 'auto' }}>
          <table className="obs-bench__table">
            <thead>
              <tr>
                <th>algorithm</th><th>selected</th><th>objective</th><th>gap vs exact</th>
                <th>feasible</th><th>iters</th><th>runtime</th><th>convergence</th><th>termination</th>
              </tr>
            </thead>
            <tbody>
              {summary.outcomes.map((o) => {
                const isBest = o.requestedAlgorithm === summary.bestAlgorithm && o.error == null
                return (
                  <tr key={o.requestedAlgorithm} className={isBest ? 'obs-bench__row--best' : ''}>
                    <td>{o.requestedAlgorithm}{isBest && <span className="obs-bench__best"> ★ best</span>}</td>
                    <td>{o.error ? '—' : (o.selectedAlgorithm ?? '—')}</td>
                    <td className="num">{o.error ? <span style={{ color: 'var(--negative)' }}>error</span> : fmt(o.objective)}</td>
                    <td className="num">{o.gapVsReference == null ? '—' : fmt(o.gapVsReference, 4)}</td>
                    <td>{o.feasible == null ? '—' : o.feasible ? 'yes' : 'no'}</td>
                    <td className="num">{o.iterations}</td>
                    <td className="num">{o.runtimeMs == null ? '—' : `${o.runtimeMs} ms`}</td>
                    <td>{o.convergence ?? '—'}</td>
                    <td style={{ fontSize: 10 }}>{o.error ?? o.termination ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {anyTrajectory && (
        <div style={{ height: 240, width: '100%', marginTop: 10 }} data-testid="bench-convergence">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={merged} margin={{ top: 8, right: 12, bottom: 6, left: 6 }}>
              <CartesianGrid stroke="var(--divider)" vertical={false} />
              <XAxis dataKey="iter" stroke="var(--text-muted)" tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
              <YAxis stroke="var(--text-muted)" width={58} domain={['auto', 'auto']} tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
              <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--card-border)', borderRadius: 6, fontSize: 11 }} labelFormatter={(v) => `iter ${v}`} />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              {summary!.outcomes.map((o, i) => (
                <Line key={o.requestedAlgorithm} type="monotone" dataKey={o.requestedAlgorithm}
                  stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={1.6} dot={false}
                  isAnimationActive={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {summary && !anyTrajectory && !running && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '8px 0' }}>
          No iterative trajectories to overlay (e.g. exact enumeration reports a proven optimum without iterations).
        </div>
      )}
    </Card>
  )
}
