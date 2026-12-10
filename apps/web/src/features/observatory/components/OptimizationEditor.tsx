/**
 * Interactive mathematical-optimization editor (CP6). Users formulate their OWN problem — a QUBO,
 * an Ising model (converted to the equivalent QUBO ATLAS accepts), a feature-selection objective,
 * a registered synthetic benchmark, or a raw ATLAS Objective (advanced). Algorithm / workload
 * choices are DISCOVERED from ATLAS `optimizeCapabilities()` — never hardcoded. Inputs are
 * validated (via the pure `buildOptimizationRequest`) BEFORE submission; the actual submitted
 * formulation is rendered so the user sees exactly what ATLAS will compute. Zero external cost is
 * enforced (spend pinned to $0 server-side). Predefined examples assist but are not the only path.
 */
import { useMemo, useState } from 'react'
import { usePolling } from '../../trading/api/hooks'
import { observatoryApi } from '../api/client'
import type { OptimizationRequest } from '../api/types'
import {
  algorithmOptions, buildOptimizationRequest, emptyForm, type EditorObjectiveType,
  type OptimizationForm,
} from '../optimizeLogic'
import { Card, Pill } from '../../trading/components/ui'

const OBJECTIVE_TYPES: { id: EditorObjectiveType; label: string }[] = [
  { id: 'qubo', label: 'QUBO (binary quadratic)' },
  { id: 'ising', label: 'Ising (spins → QUBO)' },
  { id: 'feature_selection', label: 'Feature selection' },
  { id: 'registered', label: 'Registered benchmark' },
  { id: 'raw', label: 'Raw ATLAS objective (advanced)' },
]

/** Predefined problems — a convenience, never the only path. Each sets an EXACT, submittable form. */
const EXAMPLES: { label: string; patch: Partial<OptimizationForm> }[] = [
  {
    label: 'QUBO: 3-var min',
    patch: { objectiveType: 'qubo', nVars: 3, sense: 'minimize', linearText: '-1, -1, -1', quadraticText: '0 1 2\n1 2 2', algorithm: '' },
  },
  {
    label: 'Ising: 4-spin chain',
    patch: { objectiveType: 'ising', nVars: 4, linearText: '0, 0, 0, 0', quadraticText: '0 1 1\n1 2 1\n2 3 1', algorithm: '' },
  },
  {
    label: 'MaxCut ring (n=6)',
    patch: { objectiveType: 'registered', workload: 'multi_objective', registeredHandler: 'max_cut_ring', registeredParamsText: '{ "n": 6 }', algorithm: 'qaoa' },
  },
  {
    label: 'Feature selection',
    patch: { objectiveType: 'feature_selection', relevanceText: '0.9, 0.5, 0.2, 0.7, 0.4', cardinalityText: '2', lambdaRedundancyText: '0', algorithm: '' },
  },
]

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="cengine-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  )
}

export function OptimizationEditor({ onSubmit, onBenchmark, submitting, benchmarking, error }: {
  onSubmit: (req: OptimizationRequest) => void
  onBenchmark?: (req: OptimizationRequest, algorithms: string[]) => void
  submitting: boolean
  benchmarking?: boolean
  error: string | null
}) {
  const capsRes = usePolling((s) => observatoryApi.optimizeCapabilities(s), [], 60000)
  const caps = capsRes.data
  const live = caps != null

  const [form, setForm] = useState<OptimizationForm>(emptyForm())
  const [benchSel, setBenchSel] = useState<Set<string>>(() => new Set(['exact', 'qaoa_gradient']))
  const set = <K extends keyof OptimizationForm>(k: K, v: OptimizationForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }))
  const applyExample = (patch: Partial<OptimizationForm>) => setForm((f) => ({ ...f, ...patch }))
  const toggleBench = (a: string) =>
    setBenchSel((s) => { const n = new Set(s); n.has(a) ? n.delete(a) : n.add(a); return n })

  const algos = useMemo(() => algorithmOptions(caps), [caps])
  const kinds = useMemo(() => caps?.kinds ?? ['feature_selection', 'multi_objective', 'constrained_allocation'], [caps])

  // Live validation — the request is rebuilt (and re-validated) on every edit; submission is
  // blocked until it is valid. This is the SAME pure builder the submit handler uses.
  const build = useMemo(() => buildOptimizationRequest(form, caps), [form, caps])
  const canSubmit = build.request != null && !submitting

  const submit = () => { if (build.request) onSubmit(build.request) }

  const t = form.objectiveType

  return (
    <Card
      title="Formulate Optimization"
      right={<Pill tone={live ? 'ok' : 'stale'}>{live ? 'LIVE CAPABILITIES' : 'CAPABILITIES OFFLINE'}</Pill>}
    >
      {!live && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8 }}>
          ATLAS optimization-capability discovery unreachable — showing contract defaults. Submission still
          targets the live backend, which validates the problem.
        </div>
      )}

      {/* examples */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        <span style={{ fontSize: 10, color: 'var(--text-muted)', alignSelf: 'center' }}>examples:</span>
        {EXAMPLES.map((ex) => (
          <button key={ex.label} className="cengine-btn obs-btn--mini" onClick={() => applyExample(ex.patch)}
            title="Populate the editor with this example (you can still edit it)">{ex.label}</button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field id="opt-objtype" label="Objective type">
            <select id="opt-objtype" className="cengine-select" value={t}
              onChange={(e) => set('objectiveType', e.target.value as EditorObjectiveType)}>
              {OBJECTIVE_TYPES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </Field>
          <Field id="opt-workload" label="Workload (kind)">
            <select id="opt-workload" className="cengine-select" value={form.workload}
              onChange={(e) => set('workload', e.target.value)}>
              {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </Field>
        </div>

        {(t === 'qubo' || t === 'ising') && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Field id="opt-nvars" label="Variables (n)">
                <input id="opt-nvars" className="cengine-input" type="number" min={1} max={12} value={form.nVars}
                  onChange={(e) => set('nVars', Number(e.target.value))} />
              </Field>
              {t === 'qubo' && (
                <Field id="opt-sense" label="Direction">
                  <select id="opt-sense" className="cengine-select" value={form.sense}
                    onChange={(e) => set('sense', e.target.value as 'minimize' | 'maximize')}>
                    <option value="minimize">minimize</option>
                    <option value="maximize">maximize</option>
                  </select>
                </Field>
              )}
            </div>
            <Field id="opt-linear" label={t === 'ising' ? 'Fields h (per spin)' : 'Linear coefficients (per variable)'}>
              <input id="opt-linear" className="cengine-input" value={form.linearText}
                placeholder="-1, -1, -1" onChange={(e) => set('linearText', e.target.value)} />
            </Field>
            <Field id="opt-quad" label={t === 'ising' ? 'Couplings J — one "i j value" per line' : 'Quadratic terms — one "i j value" per line'}>
              <textarea id="opt-quad" className="cengine-input" rows={3} style={{ fontFamily: 'var(--font-mono, monospace)', resize: 'vertical' }}
                value={form.quadraticText} placeholder={'0 1 2\n1 2 2'} onChange={(e) => set('quadraticText', e.target.value)} />
            </Field>
          </>
        )}

        {t === 'feature_selection' && (
          <>
            <Field id="opt-relevance" label="Relevance (per feature)">
              <input id="opt-relevance" className="cengine-input" value={form.relevanceText}
                placeholder="0.9, 0.5, 0.2, 0.7" onChange={(e) => set('relevanceText', e.target.value)} />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Field id="opt-card" label="Target cardinality (optional)">
                <input id="opt-card" className="cengine-input" value={form.cardinalityText}
                  placeholder="e.g. 2" onChange={(e) => set('cardinalityText', e.target.value)} />
              </Field>
              <Field id="opt-lr" label="λ redundancy (optional)">
                <input id="opt-lr" className="cengine-input" value={form.lambdaRedundancyText}
                  placeholder="0" onChange={(e) => set('lambdaRedundancyText', e.target.value)} />
              </Field>
            </div>
          </>
        )}

        {t === 'registered' && (
          <>
            <Field id="opt-handler" label="Handler">
              <select id="opt-handler" className="cengine-select" value={form.registeredHandler}
                onChange={(e) => set('registeredHandler', e.target.value)}>
                <option value="max_cut_ring">max_cut_ring</option>
                <option value="sphere">sphere</option>
              </select>
            </Field>
            <Field id="opt-rparams" label="Params (JSON)">
              <input id="opt-rparams" className="cengine-input" value={form.registeredParamsText}
                placeholder='{ "n": 6 }' onChange={(e) => set('registeredParamsText', e.target.value)} />
            </Field>
          </>
        )}

        {t === 'raw' && (
          <Field id="opt-raw" label="Raw ATLAS objective (type-tagged JSON)">
            <textarea id="opt-raw" className="cengine-input" rows={5} style={{ fontFamily: 'var(--font-mono, monospace)', resize: 'vertical' }}
              value={form.rawObjectiveText} onChange={(e) => set('rawObjectiveText', e.target.value)} />
          </Field>
        )}

        {/* solver + controls */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field id="opt-algo" label="Algorithm">
            <select id="opt-algo" className="cengine-select" value={form.algorithm || 'auto'}
              onChange={(e) => set('algorithm', e.target.value === 'auto' ? '' : e.target.value)}>
              {algos.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
          <Field id="opt-seed" label="Seed (optional)">
            <input id="opt-seed" className="cengine-input" value={form.seedText}
              placeholder="none" onChange={(e) => set('seedText', e.target.value)} />
          </Field>
        </div>
        <details>
          <summary style={{ fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            Hyperparameters &amp; resource limits
          </summary>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
            <Field id="opt-maxit" label="Max iterations">
              <input id="opt-maxit" className="cengine-input" value={form.maxIterationsText}
                placeholder="algorithm default" onChange={(e) => set('maxIterationsText', e.target.value)} />
            </Field>
            <Field id="opt-tol" label="Convergence tol">
              <input id="opt-tol" className="cengine-input" value={form.convergenceTolText}
                placeholder="algorithm default" onChange={(e) => set('convergenceTolText', e.target.value)} />
            </Field>
            <Field id="opt-rt" label="Runtime budget (ms)">
              <input id="opt-rt" className="cengine-input" value={form.runtimeMsText}
                placeholder="unbounded" onChange={(e) => set('runtimeMsText', e.target.value)} />
            </Field>
            <Field id="opt-mem" label="Memory budget (MiB)">
              <input id="opt-mem" className="cengine-input" value={form.memoryMbText}
                placeholder="unbounded" onChange={(e) => set('memoryMbText', e.target.value)} />
            </Field>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)', marginTop: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={form.streamPaced} onChange={(e) => set('streamPaced', e.target.checked)} />
            Stream iterations live (paced) — genuine values emitted point-by-point for a long-running,
            pausable live view
          </label>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
            External spend is always $0.00 — enforced by the backend proxy (not editable).
          </div>
        </details>

        {/* validation + formulation preview */}
        {build.errors.length > 0 ? (
          <div className="obs-opt__errors" style={{ fontSize: 11, color: 'var(--negative)' }}>
            {build.errors.map((e, i) => <div key={i}>• {e}</div>)}
          </div>
        ) : (
          <div className="obs-opt__formulation" style={{ fontSize: 10.5, color: 'var(--text-secondary)',
            background: 'var(--surface)', border: '1px solid var(--divider)', borderRadius: 6, padding: '6px 8px' }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>Submitted formulation</div>
            {build.formulation.map((l, i) => <div key={i} style={{ whiteSpace: 'pre-wrap' }}>{l}</div>)}
          </div>
        )}

        {error && <div style={{ fontSize: 11, color: 'var(--negative)' }}>{error}</div>}
        <button className="cengine-btn cengine-btn--accent" onClick={submit} disabled={!canSubmit}
          title={canSubmit ? 'Submit this problem to ATLAS' : 'Fix the validation errors first'}>
          {submitting ? 'Submitting…' : 'Submit to ATLAS'}
        </button>

        {/* comparative benchmarking: run the SAME problem through several algorithms */}
        {onBenchmark && (
          <details className="obs-opt__bench">
            <summary style={{ fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              Compare algorithms (same problem)
            </summary>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
              {algos.filter((a) => a !== 'auto').map((a) => (
                <label key={a} className="obs-bench__chip">
                  <input type="checkbox" checked={benchSel.has(a)} onChange={() => toggleBench(a)} />
                  {a}
                </label>
              ))}
            </div>
            <button className="cengine-btn" style={{ width: '100%' }}
              disabled={!build.request || benchSel.size < 2 || !!benchmarking}
              onClick={() => { if (build.request) onBenchmark(build.request, [...benchSel]) }}
              title={benchSel.size < 2 ? 'Select at least two algorithms' : 'Benchmark the selected algorithms on this problem'}>
              {benchmarking ? 'Benchmarking…' : `Benchmark ${benchSel.size} algorithms`}
            </button>
          </details>
        )}
      </div>
    </Card>
  )
}
