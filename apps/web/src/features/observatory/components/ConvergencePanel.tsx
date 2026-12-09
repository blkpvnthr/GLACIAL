/**
 * Optimization convergence. Plots `result.optimization.trajectory` {iter, objective} when the
 * workload produced one (QAOA/VQE etc.); otherwise states plainly that there is none — it never
 * invents a curve for circuit workloads that do not optimize.
 *
 * During a LIVE run the recorded result is not yet available, so an optional `liveTrajectory`
 * (genuine `trajectory` events relayed from ATLAS, accumulated by useObservatoryStream) is plotted
 * instead and labelled LIVE. These are real relayed points — never fabricated.
 */
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { RunResult } from '../api/types'
import { Card, Pill } from '../../trading/components/ui'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ChartTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload as { iter: number; objective: number }
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '6px 10px', fontSize: 11, fontFamily: 'var(--font-family)' }}>
      <div className="muted">iter {d.iter}</div>
      <div style={{ fontWeight: 600 }}>{d.objective.toFixed(6)}</div>
    </div>
  )
}

export function ConvergencePanel(
  { result, liveTrajectory }: {
    result: RunResult | null
    liveTrajectory?: { iter: number; objective: number }[]
  },
) {
  const opt = result?.optimization ?? null
  const live = !!liveTrajectory && liveTrajectory.length > 0
  const trajectory = live ? liveTrajectory : (opt?.trajectory ?? [])

  const right = live
    ? <Pill tone="ok">LIVE</Pill>
    : (opt?.convergence ? <Pill tone="accent">{opt.convergence}</Pill> : undefined)

  return (
    <Card title="Convergence" right={right}>
      {trajectory.length === 0 ? (
        <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
          No optimization trajectory for this workload.
        </div>
      ) : (
        <>
          {!live && opt?.objective_value != null && (
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
              objective = <span className="num">{opt.objective_value.toFixed(6)}</span>
              {opt.optimality_gap != null && <> · gap <span className="num">{opt.optimality_gap.toFixed(4)}</span></>}
              {opt.selected_algorithm && <> · {opt.selected_algorithm}</>}
            </div>
          )}
          <div style={{ height: 200, width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trajectory} margin={{ top: 6, right: 10, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="var(--divider)" vertical={false} />
                <XAxis dataKey="iter" stroke="var(--text-muted)" tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
                <YAxis stroke="var(--text-muted)" width={56} domain={['auto', 'auto']}
                  tick={{ fontSize: 9, fontFamily: 'var(--font-family)' }} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--accent)', strokeDasharray: '3 3' }} />
                <Line type="monotone" dataKey="objective" stroke="#03e3fc" strokeWidth={1.6} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Card>
  )
}
