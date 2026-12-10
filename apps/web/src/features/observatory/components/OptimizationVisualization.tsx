/**
 * Classical / variational OPTIMIZATION workspace — the center-column visualization that REPLACES
 * the Q-sphere when a run is a mathematical optimization (directive CP6 §3). It shows ONLY genuine
 * computational data ATLAS returned: the objective convergence curve, the per-iteration gradient
 * norm (when the algorithm genuinely computes one — e.g. the QAOA parameter-shift path), the best
 * parameter vector, the solution, feasibility / constraint reports, the optimality gap, runtime,
 * and the termination reason. It NEVER fabricates a quantum state for a classical algorithm.
 *
 * During a live run the recorded result is not yet attached, so an optional `liveTrajectory` of
 * genuine relayed `trajectory` points is plotted and labelled LIVE.
 */
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { OptimizationView, RunResult } from '../api/types'
import type { TrajectoryPoint } from '../api/streamLogic'
import { Card, Pill } from '../../trading/components/ui'

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'down' | 'muted' }) {
  const color = tone === 'ok' ? 'var(--positive)' : tone === 'down' ? 'var(--negative)' : 'var(--text-primary)'
  return (
    <div className="obs-opt__stat">
      <span className="obs-opt__stat-label">{label}</span>
      <span className="obs-opt__stat-value num" style={{ color }}>{value}</span>
    </div>
  )
}

function fmt(n: number | null | undefined, digits = 6): string {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '—'
}

function solutionText(solution: unknown): string | null {
  if (solution == null) return null
  try {
    const s = JSON.stringify(solution)
    return s.length > 400 ? `${s.slice(0, 400)}…` : s
  } catch { return null }
}

export function OptimizationVisualization({
  result, liveTrajectory, live, paused, onTogglePause, backendEvents, backendSeq, lifecycle,
}: {
  result: RunResult | null
  liveTrajectory?: TrajectoryPoint[]
  live?: boolean
  paused?: boolean
  onTogglePause?: () => void
  backendEvents?: number
  backendSeq?: number | null
  lifecycle?: string | null
}) {
  const opt: OptimizationView | null = result?.optimization ?? null
  const usingLive = !!live && !!liveTrajectory && liveTrajectory.length > 0
  const trajectory: TrajectoryPoint[] = usingLive ? liveTrajectory! : (opt?.trajectory ?? [])
  const hasGradient = trajectory.some((p) => typeof p.gradient_norm === 'number' && Number.isFinite(p.gradient_norm as number))

  const convTone = opt?.convergence === 'optimal' ? 'ok'
    : opt?.convergence === 'failed' ? 'down' : 'accent'
  const feasible = opt?.constraints_satisfied
  const params = opt?.best_params ?? null
  const sol = solutionText(opt?.solution)

  return (
    <Card
      title="Optimization Workspace"
      className="obs-opt__workspace"
      right={
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {live && onTogglePause && (
            <button className="cengine-btn obs-btn--mini" onClick={onTogglePause}
              title={paused ? 'Resume the live view (backend keeps computing regardless)' : 'Pause the live view only — ATLAS keeps computing'}>
              {paused ? 'Resume viz' : 'Pause viz'}
            </button>
          )}
          {usingLive ? <Pill tone={paused ? 'stale' : 'ok'}>{paused ? 'VIZ PAUSED' : 'LIVE'}</Pill>
            : (opt?.convergence && <Pill tone={convTone}>{opt.convergence}</Pill>)}
          <Pill tone="accent">CLASSICAL · NO QUANTUM STATE</Pill>
        </span>
      }
    >
      {live && paused && (
        <div data-testid="opt-viz-paused" style={{ fontSize: 10.5, color: 'var(--text-muted)',
          background: 'var(--surface)', border: '1px solid var(--divider)', borderRadius: 6, padding: '5px 8px', marginBottom: 8 }}>
          Visualization paused (client-side only). ATLAS is still computing — backend has received{' '}
          <span className="num">{backendEvents ?? 0}</span> events
          {backendSeq != null ? <> · seq <span className="num">{backendSeq}</span></> : null}
          {lifecycle ? <> · run {lifecycle}</> : null}. Displayed trajectory is frozen at{' '}
          <span className="num">{trajectory.length}</span> points until you resume.
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 8 }}>
        {opt?.selected_algorithm ? <strong>{opt.selected_algorithm}</strong> : 'optimization'}
        {opt?.backend ? <> · backend {opt.backend}</> : null}
        {opt?.selection_rationale ? <> · {opt.selection_rationale}</> : null}
      </div>

      {/* convergence curve */}
      {trajectory.length === 0 ? (
        <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
          No optimization trajectory for this run.
        </div>
      ) : (
        <div style={{ height: 240, width: '100%' }} data-testid="opt-convergence">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trajectory} margin={{ top: 8, right: 12, bottom: 6, left: 6 }}>
              <CartesianGrid stroke="var(--divider)" vertical={false} />
              <XAxis dataKey="iter" stroke="var(--text-muted)" tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }}
                label={{ value: 'iteration', position: 'insideBottom', offset: -2, fontSize: 9, fill: 'var(--text-muted)' }} />
              <YAxis yAxisId="obj" stroke="var(--text-muted)" width={58} domain={['auto', 'auto']}
                tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
              {hasGradient && (
                <YAxis yAxisId="grad" orientation="right" stroke="var(--text-muted)" width={46} domain={['auto', 'auto']}
                  tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
              )}
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--card-border)', borderRadius: 6, fontSize: 11 }}
                labelFormatter={(v) => `iter ${v}`} />
              <Line yAxisId="obj" type="monotone" dataKey="objective" name="objective" stroke="#03e3fc" strokeWidth={1.8} dot={false} isAnimationActive={false} />
              {hasGradient && (
                <Line yAxisId="grad" type="monotone" dataKey="gradient_norm" name="‖∇‖" stroke="#f5a623" strokeWidth={1.3} dot={false} isAnimationActive={false} connectNulls />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* stat tiles */}
      <div className="obs-opt__stats">
        <Stat label="objective" value={fmt(opt?.objective_value)} />
        <Stat label="optimality gap"
          value={opt?.optimality_gap == null ? '—' : fmt(opt.optimality_gap, 4)}
          tone={opt?.optimality_gap === 0 ? 'ok' : undefined} />
        <Stat label="feasible" value={feasible == null ? '—' : feasible ? 'yes' : 'no'}
          tone={feasible == null ? 'muted' : feasible ? 'ok' : 'down'} />
        <Stat label="iterations" value={String(trajectory.length)} />
        <Stat label="runtime" value={opt?.runtime_ms != null ? `${opt.runtime_ms} ms` : '—'} />
        <Stat label="termination" value={opt?.termination_reason ?? '—'} />
      </div>

      {/* parameter vector (variational algorithms) */}
      {params && params.length > 0 && (
        <div className="obs-opt__block">
          <div className="obs-opt__block-title">best parameter vector (θ)</div>
          <div className="obs-opt__params num">[{params.map((p) => p.toFixed(5)).join(', ')}]</div>
        </div>
      )}

      {/* solution */}
      {sol && (
        <div className="obs-opt__block">
          <div className="obs-opt__block-title">solution</div>
          <div className="obs-opt__solution num">{sol}</div>
        </div>
      )}

      {/* constraints */}
      {opt?.constraint_reports && opt.constraint_reports.length > 0 && (
        <div className="obs-opt__block">
          <div className="obs-opt__block-title">constraints</div>
          {opt.constraint_reports.map((c) => (
            <div key={c.name} className="obs-opt__constraint">
              <Pill tone={c.satisfied ? 'ok' : 'down'}>{c.satisfied ? '✓' : '✗'}</Pill>
              <span style={{ fontWeight: 600 }}>{c.name}</span>
              <span className="muted" style={{ fontSize: 10.5 }}>{c.detail}</span>
            </div>
          ))}
        </div>
      )}

      {opt?.qualification_note && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
          {opt.qualification_note}
        </div>
      )}
    </Card>
  )
}
