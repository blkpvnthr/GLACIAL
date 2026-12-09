/**
 * Experiment setup. Algorithm / backend / representation choices are populated from the live
 * ATLAS `capabilities()` discovery; when the backend is unreachable it falls back to the known
 * contract catalog (clearly flagged), so the form is still usable offline but never pretends a
 * capability exists that ATLAS did not advertise. Submitting hands a typed ExperimentRequest to the
 * page, which runs the submit→poll→load flow.
 */
import { useMemo, useState } from 'react'
import { usePolling } from '../../trading/api/hooks'
import { observatoryApi } from '../api/client'
import type { ExperimentRequest } from '../api/types'
import { Card, Pill } from '../../trading/components/ui'

const FALLBACK_ALGOS = ['ghz', 'bell', 'qft', 'qaoa', 'vqe', 'grover', 'custom']
const FALLBACK_BACKENDS = ['native', 'rust.statevector']
const FALLBACK_REPS = ['auto', 'exact_statevector', 'complex32', 'metal_gpu', 'density_matrix', 'mps']
const MAX_QUBITS = 20

export function AlgorithmSelector({ onSubmit, submitting, error }: {
  onSubmit: (req: ExperimentRequest) => void
  submitting: boolean
  error: string | null
}) {
  const capsRes = usePolling((s) => observatoryApi.capabilities(s), [], 60000)
  const caps = capsRes.data
  const live = caps != null

  const algos = useMemo(() => (caps?.algorithms?.map((a) => a.id) ?? FALLBACK_ALGOS), [caps])
  // Only ever offer enabled, LOCAL-FREE simulators — never a physical/billable backend
  // (zero-paid-providers, defense in depth: the backend adapter + ATLAS also fail closed on cost).
  const backends = useMemo(() =>
    (caps?.backends?.filter((b) => b.enabled !== false && b.cost_class === 'local_free').map((b) => b.id)
      ?? FALLBACK_BACKENDS), [caps])
  const reps = useMemo(() => (caps?.representations?.map((r) => r.id) ?? FALLBACK_REPS), [caps])

  const [algorithm, setAlgorithm] = useState('ghz')
  const [qubits, setQubits] = useState(3)
  const [backend, setBackend] = useState('')
  const [representation, setRepresentation] = useState('auto')
  const [shots, setShots] = useState<string>('')
  const [seed, setSeed] = useState<string>('')

  const algoInfo = caps?.algorithms?.find((a) => a.id === algorithm)

  const submit = () => {
    const req: ExperimentRequest = {
      algorithm,
      qubits: Math.max(1, Math.min(MAX_QUBITS, Math.trunc(qubits) || 1)),
      record_layers: true,
    }
    if (backend) req.backend = backend
    if (representation && representation !== 'auto') req.representation = representation
    const shotsN = Number(shots)
    if (shots.trim() && Number.isFinite(shotsN) && shotsN > 0) req.shots = Math.trunc(shotsN)
    const seedN = Number(seed)
    if (seed.trim() && Number.isFinite(seedN)) req.seed = Math.trunc(seedN)
    onSubmit(req)
  }

  return (
    <Card
      title="Submit Experiment"
      right={<Pill tone={live ? 'ok' : 'stale'}>{live ? 'LIVE CATALOG' : 'CATALOG OFFLINE'}</Pill>}
    >
      {!live && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8 }}>
          ATLAS capability discovery unreachable — showing the known contract catalog. Submission still
          targets the live backend.
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="cengine-field">
          <label htmlFor="obs-algo">Algorithm</label>
          <select id="obs-algo" className="cengine-select" value={algorithm} onChange={(e) => setAlgorithm(e.target.value)}>
            {algos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        {algoInfo?.description && (
          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{algoInfo.description}</div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div className="cengine-field">
            <label htmlFor="obs-qubits">Qubits (1–{MAX_QUBITS})</label>
            <input id="obs-qubits" className="cengine-input" type="number" min={1} max={MAX_QUBITS} value={qubits}
              onChange={(e) => setQubits(Number(e.target.value))} />
          </div>
          <div className="cengine-field">
            <label htmlFor="obs-rep">Representation</label>
            <select id="obs-rep" className="cengine-select" value={representation} onChange={(e) => setRepresentation(e.target.value)}>
              {reps.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
        <div className="cengine-field">
          <label htmlFor="obs-backend">Backend</label>
          <select id="obs-backend" className="cengine-select" value={backend} onChange={(e) => setBackend(e.target.value)}>
            <option value="">auto (native)</option>
            {backends.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div className="cengine-field">
            <label htmlFor="obs-shots">Shots (optional)</label>
            <input id="obs-shots" className="cengine-input" type="number" min={0} placeholder="exact only" value={shots}
              onChange={(e) => setShots(e.target.value)} />
          </div>
          <div className="cengine-field">
            <label htmlFor="obs-seed">Seed (optional)</label>
            <input id="obs-seed" className="cengine-input" type="number" placeholder="none" value={seed}
              onChange={(e) => setSeed(e.target.value)} />
          </div>
        </div>
        {error && <div style={{ fontSize: 11, color: 'var(--negative)' }}>{error}</div>}
        <button className="cengine-btn cengine-btn--accent" onClick={submit} disabled={submitting}>
          {submitting ? 'Submitting…' : 'Submit to ATLAS'}
        </button>
      </div>
    </Card>
  )
}
