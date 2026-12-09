/**
 * ATLAS Quantum Observatory — a scientific workstation for observing genuine Rust-native quantum
 * computation. A dominant interactive Q-sphere sits at the center; problem setup/submit on the
 * left; telemetry, state inspection, and measurements on the right; circuit, playback, convergence,
 * and history below.
 *
 * Data discipline: computation stays in ATLAS and is consumed only through the versioned contract.
 * On submit we POST, then poll `getRun` until terminal, then load the record into the store and
 * drive the Q-sphere from the current layer. Playback is purely client-side. Bundled sample runs
 * are GENUINE captured ATLAS records, always labelled as recorded fixtures — never fabricated.
 */
import { useEffect, useRef, useState } from 'react'
import { observatoryApi } from '../api/client'
import { isTerminal } from '../api/types'
import type { ExperimentRequest, LayerView, RunRecord, StateView } from '../api/types'
import { useObservatory } from '../store'
import { usePolling } from '../../trading/api/hooks'
import {
  highlightedGateIndices, layerStateView, gatesAppliedAtLayer, runtimeMs, isStateTruncated,
} from '../logic'
import { ket, magnitude, phaseOf, probabilityOf } from '../api/quantum'
import { SAMPLE_RUNS } from '../fixtures'
import { Card, DataStateBadge, Pill } from '../../trading/components/ui'
import { QSphere } from '../components/QSphere'
import { CircuitExplorer } from '../components/CircuitExplorer'
import { MeasurementPanel } from '../components/MeasurementPanel'
import { ConvergencePanel } from '../components/ConvergencePanel'
import { VerificationPanel } from '../components/VerificationPanel'
import { TelemetryPanel } from '../components/TelemetryPanel'
import { PlaybackControls } from '../components/PlaybackControls'
import { AlgorithmSelector } from '../components/AlgorithmSelector'
import '../observatory.css'

type Source = 'fixture' | 'live'

function reqField(record: RunRecord | null, key: string): string | null {
  const r = record?.request as Record<string, unknown> | undefined
  const v = r?.[key]
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  return null
}

function StripItem({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`obs-strip__item ${accent ? 'obs-strip__item--accent' : ''}`}>
      <span className="obs-strip__label">{label}</span>
      <span className="obs-strip__value" title={value}>{value}</span>
    </div>
  )
}

function StateInspector({ state, nQubits, label, selectedBasis }: {
  state: StateView | null
  nQubits: number
  label: string
  selectedBasis: number | null
}) {
  if (!state || isStateTruncated(state)) {
    return (
      <Card title="State Inspector">
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '6px 0' }}>
          {state ? 'Statevector truncated by ATLAS — no per-amplitude data to inspect.' : 'No state loaded.'}
        </div>
      </Card>
    )
  }
  const ee = (state as Partial<LayerView>).entanglement_entropy
  const norm = state.probabilities.reduce((a, p) => a + p, 0)

  let detail: React.ReactNode
  if (selectedBasis != null && selectedBasis < state.amplitudes.length) {
    const amp = state.amplitudes[selectedBasis]
    detail = (
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)' }}>{ket(selectedBasis, nQubits)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px', marginTop: 4 }}>
          <span className="muted">amplitude</span><span className="num">{amp[0].toFixed(4)} {amp[1] >= 0 ? '+' : '−'} {Math.abs(amp[1]).toFixed(4)} i</span>
          <span className="muted">magnitude</span><span className="num">{magnitude(amp).toFixed(4)}</span>
          <span className="muted">probability</span><span className="num">{probabilityOf(amp).toFixed(6)}</span>
          <span className="muted">phase</span><span className="num">{phaseOf(amp).toFixed(4)} rad</span>
        </div>
      </div>
    )
  } else {
    detail = (
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
        Click a node on the Q-sphere (or a measurement bar) to inspect a basis state.
      </div>
    )
  }

  return (
    <Card title="State Inspector" right={<Pill>{label}</Pill>}>
      {detail}
      <div style={{ borderTop: '1px solid var(--divider)', paddingTop: 6, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px' }}>
        <span className="muted">dimension</span><span className="num">{state.amplitudes.length} ({nQubits}q)</span>
        <span className="muted">norm Σp</span><span className="num">{norm.toFixed(6)}</span>
        {typeof ee === 'number' && (<><span className="muted">entropy S(q0)</span><span className="num">{Math.max(0, ee).toFixed(4)} bits</span></>)}
      </div>
    </Card>
  )
}

function ExperimentHistory({ activeId, onLoad }: { activeId: string | null; onLoad: (r: RunRecord, src: Source) => void }) {
  const runsRes = usePolling((s) => observatoryApi.listRuns(20, s), [], 20000)
  // Defensive: the contract is a flat RunRecord[]; never crash the page on a shape surprise.
  const live = Array.isArray(runsRes.data) ? runsRes.data : []
  return (
    <Card
      title="Experiment History"
      right={<DataStateBadge state={runsRes.error ? 'unavailable' : live.length ? 'ok' : 'stale'} detail={runsRes.error ?? 'recent ATLAS runs'} />}
    >
      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 6 }}>Bundled captured fixtures</div>
      {SAMPLE_RUNS.map((s) => (
        <button key={s.record.run_id} className={`obs-history__row ${activeId === s.record.run_id ? 'obs-history__row--active' : ''}`}
          onClick={() => onLoad(s.record, 'fixture')}>
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontWeight: 600 }}>{s.label}</span>
            <span className="muted" style={{ fontSize: 10 }}>{s.note}</span>
          </span>
          <Pill tone="stale">FIXTURE</Pill>
        </button>
      ))}
      <div style={{ fontSize: 10, color: 'var(--text-muted)', margin: '10px 0 6px' }}>
        {runsRes.error ? 'Live run history unreachable (not fabricated).' : 'Recent live runs'}
      </div>
      {live.length === 0 && !runsRes.error && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '4px 0' }}>No live runs yet.</div>
      )}
      {live.map((r) => (
        <button key={r.run_id} className={`obs-history__row ${activeId === r.run_id ? 'obs-history__row--active' : ''}`}
          onClick={() => onLoad(r, 'live')}>
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {reqField(r, 'algorithm') ?? r.kind} · {r.result?.n_qubits ?? reqField(r, 'qubits') ?? '?'}q
            </span>
            <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.run_id}</span>
          </span>
          <Pill tone={r.status === 'completed' ? 'ok' : isTerminal(r.status) ? 'down' : 'stale'}>{r.status}</Pill>
        </button>
      ))}
    </Card>
  )
}

export default function QuantumObservatoryPage() {
  const record = useObservatory((s) => s.record)
  const layerIndex = useObservatory((s) => s.layerIndex)
  const selectedBasis = useObservatory((s) => s.selectedBasis)
  const setRecord = useObservatory((s) => s.setRecord)
  const selectBasis = useObservatory((s) => s.selectBasis)
  const setMode = useObservatory((s) => s.setMode)

  const [source, setSource] = useState<Source>('fixture')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const pollToken = useRef<{ cancelled: boolean } | null>(null)

  // Populate the workstation with a genuine captured run on first load (explicitly a fixture).
  useEffect(() => {
    if (!useObservatory.getState().record) {
      setRecord(SAMPLE_RUNS[0].record)
      setSource('fixture')
      setMode('recorded_playback')
    }
    return () => { if (pollToken.current) pollToken.current.cancelled = true }
  }, [setRecord, setMode])

  const loadRecord = (r: RunRecord, src: Source) => {
    setRecord(r)
    setSource(src)
    setMode('recorded_playback')
    setSubmitError(null)
  }

  const submit = async (req: ExperimentRequest) => {
    setSubmitting(true)
    setSubmitError(null)
    if (pollToken.current) pollToken.current.cancelled = true
    const token = { cancelled: false }
    pollToken.current = token
    try {
      let rec = await observatoryApi.submitExperiment(req)
      const deadline = Date.now() + 90_000
      while (!isTerminal(rec.status)) {
        if (token.cancelled) return
        if (Date.now() > deadline) throw new Error('timed out waiting for ATLAS to finish the run')
        await new Promise((r) => setTimeout(r, 1200))
        rec = await observatoryApi.getRun(rec.run_id)
      }
      if (token.cancelled) return
      loadRecord(rec, 'live')
      if (rec.status !== 'completed') setSubmitError(rec.error?.message ?? `run ${rec.status}`)
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'experiment submission failed')
    } finally {
      if (!token.cancelled) setSubmitting(false)
    }
  }

  const result = record?.result ?? null
  const nQubits = result?.n_qubits ?? 0
  const sel = layerStateView(record, layerIndex)
  const highlighted = highlightedGateIndices(result?.layers ?? [], sel.position)
  const appliedGates = gatesAppliedAtLayer(result?.layers ?? [], sel.position)
  const rtMs = runtimeMs(record)

  return (
    <>
      {/* ---- top status strip ---- */}
      <div className="obs-strip">
        <StripItem label="Algorithm" value={reqField(record, 'algorithm') ?? record?.kind ?? '—'} accent />
        <StripItem label="Backend" value={result?.executing_backend ?? result?.selected_backend ?? '—'} />
        <StripItem label="Qubits" value={nQubits ? String(nQubits) : '—'} />
        <StripItem label="Iteration" value={sel.total ? `${sel.position + 1} / ${sel.total}  ·  ${appliedGates} gates` : '—'} />
        <StripItem label="Runtime" value={rtMs != null ? `${rtMs} ms` : '—'} />
      </div>

      {/* ---- 3-column workstation ---- */}
      <div className="obs-grid">
        {/* left: problem + submit */}
        <div className="obs-col">
          <Card
            title="Problem Formulation"
            right={<DataStateBadge state={source === 'live' ? 'ok' : 'stale'} detail={source === 'live' ? 'live ATLAS run' : 'captured fixture'} />}
          >
            {record ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', fontSize: 11.5 }}>
                <span className="muted">run</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.run_id}</span>
                <span className="muted">kind</span><span>{record.kind}</span>
                <span className="muted">algorithm</span><span>{reqField(record, 'algorithm') ?? '—'}</span>
                <span className="muted">representation</span><span>{result?.actual_representation ?? reqField(record, 'representation') ?? '—'}</span>
                <span className="muted">precision</span><span>{result?.precision ?? '—'}</span>
                <span className="muted">status</span><span>{record.status}</span>
                <span className="muted">source</span><span>{source === 'live' ? 'live ATLAS execution' : 'captured fixture (recorded)'}</span>
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No experiment loaded.</div>
            )}
          </Card>
          <AlgorithmSelector onSubmit={submit} submitting={submitting} error={submitError} />
        </div>

        {/* center: the dominant Q-sphere */}
        <div className="obs-col obs-col--center">
          <QSphere state={sel.state} nQubits={nQubits} label={sel.label} selectedBasis={selectedBasis} onSelect={selectBasis} />
          <PlaybackControls />
        </div>

        {/* right: telemetry + inspector + measurements */}
        <div className="obs-col">
          <TelemetryPanel />
          <StateInspector state={sel.state} nQubits={nQubits} label={sel.label} selectedBasis={selectedBasis} />
          <MeasurementPanel result={result} selectedBasis={selectedBasis} onSelect={selectBasis} />
        </div>
      </div>

      {/* ---- bottom: circuit, convergence + verification, history ---- */}
      <CircuitExplorer circuit={result?.circuit ?? null} highlighted={highlighted} />
      <div className="obs-split">
        <ConvergencePanel result={result} />
        <VerificationPanel result={result} />
      </div>
      <ExperimentHistory activeId={record?.run_id ?? null} onLoad={loadRecord} />
    </>
  )
}
