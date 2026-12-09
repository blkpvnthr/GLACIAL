/**
 * ATLAS Quantum Observatory — a scientific workstation for observing genuine Rust-native quantum
 * computation. A dominant interactive Q-sphere sits at the center; problem setup/submit on the
 * left; telemetry, state inspection, and measurements on the right; circuit, playback, convergence,
 * and history below.
 *
 * Data discipline: computation stays in ATLAS and is consumed only through the versioned contract.
 * Three explicit modes (badge in the UI):
 *   • live_execution   — on submit we POST, get a run_id, and OPEN THE LIVE STREAM IMMEDIATELY
 *                        (the backend WS proxy; ATLAS replays its per-run buffer so ms-fast events
 *                        are never missed). The status strip + convergence update live.
 *   • recorded_playback — when the stream/status reaches terminal we REST-fetch the full RunRecord
 *                        (for amplitudes/layers) and play its captured snapshots back client-side.
 *   • historical_replay — a run picked from the History panel (same recorded rendering, labelled).
 * Playback is purely client-side and NEVER affects computation. Bundled sample runs are GENUINE
 * captured ATLAS records, always labelled — never fabricated.
 */
import { useEffect, useRef, useState } from 'react'
import { observatoryApi } from '../api/client'
import { isTerminal } from '../api/types'
import type {
  ExperimentRequest, LayerView, ObservatoryMode, RunRecord, RunStatus, StateView,
} from '../api/types'
import { useObservatory } from '../store'
import { useObservatoryStream } from '../api/useObservatoryStream'
import { isLiveResolved } from '../api/streamLogic'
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

/** Honest, always-visible badge for the three explicit Observatory modes. */
function ModeBadge({ mode, connected, lifecycle }: {
  mode: ObservatoryMode
  connected: boolean
  lifecycle: RunStatus | null
}) {
  if (mode === 'live_execution') {
    return (
      <Pill tone={connected ? 'ok' : 'stale'}>
        LIVE EXECUTION{lifecycle ? ` · ${lifecycle}` : connected ? '' : ' · connecting'}
      </Pill>
    )
  }
  if (mode === 'historical_replay') return <Pill tone="accent">HISTORICAL REPLAY</Pill>
  return <Pill tone="accent">RECORDED PLAYBACK</Pill>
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
  const mode = useObservatory((s) => s.mode)
  const setRecord = useObservatory((s) => s.setRecord)
  const selectBasis = useObservatory((s) => s.selectBasis)
  const setMode = useObservatory((s) => s.setMode)

  const [source, setSource] = useState<Source>('fixture')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  // The currently-streaming run (live_execution). Null → the live stream is idle.
  const [liveRunId, setLiveRunId] = useState<string | null>(null)
  const [liveReq, setLiveReq] = useState<ExperimentRequest | null>(null)
  const finalizingRef = useRef(false)

  // Subscribe to the backend WS proxy the moment there is a live run (buffer-replay → no missed
  // events). The hook resumes via after_seq + dedups by seq, and tears down on runId change.
  const stream = useObservatoryStream({
    runId: liveRunId,
    enabled: mode === 'live_execution' && !!liveRunId,
  })

  // Populate the workstation with a genuine captured run on first load (explicitly a fixture).
  useEffect(() => {
    if (!useObservatory.getState().record) {
      setRecord(SAMPLE_RUNS[0].record)
      setSource('fixture')
      setMode('recorded_playback')
    }
  }, [setRecord, setMode])

  // Load a RunRecord into the viewer under an explicit mode (recorded vs historical).
  const loadRecord = (r: RunRecord, src: Source, m: ObservatoryMode) => {
    setRecord(r)
    setSource(src)
    setMode(m)
    setSubmitError(null)
  }

  // History click → historical_replay (same recorded rendering, labelled historical).
  const loadFromHistory = (r: RunRecord, src: Source) => {
    setLiveRunId(null) // leaving any live stream
    loadRecord(r, src, 'historical_replay')
  }

  // Terminal reached on the live stream → REST-fetch the full record (amplitudes/layers) and
  // transition live_execution → recorded_playback. Reconciled by run_id (+ WS seq ↔ REST record).
  const finalizeLive = async (runId: string) => {
    if (finalizingRef.current) return
    finalizingRef.current = true
    try {
      let rec = await observatoryApi.getRun(runId)
      // The run is terminal server-side; briefly retry if the full result isn't attached yet.
      const deadline = Date.now() + 10_000
      while ((!isTerminal(rec.status) || rec.result == null) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 800))
        rec = await observatoryApi.getRun(runId)
      }
      loadRecord(rec, 'live', 'recorded_playback')
      if (rec.status !== 'completed') setSubmitError(rec.error?.message ?? `run ${rec.status}`)
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'failed to load the completed run')
      setMode('recorded_playback')
    } finally {
      setLiveRunId(null)
      setSubmitting(false)
      finalizingRef.current = false
    }
  }

  // Drive the transition off the live lifecycle (status/completed/error events).
  useEffect(() => {
    if (mode !== 'live_execution' || !liveRunId) return
    if (isLiveResolved(stream.lifecycle)) void finalizeLive(liveRunId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, liveRunId, stream.lifecycle])

  const submit = async (req: ExperimentRequest) => {
    setSubmitting(true)
    setSubmitError(null)
    finalizingRef.current = false
    try {
      const rec = await observatoryApi.submitExperiment(req)
      // Enter live_execution and OPEN THE STREAM IMMEDIATELY (before any event could be missed).
      setRecord(null)          // the live view supersedes any prior recorded run
      setSource('live')
      setLiveReq(req)
      setMode('live_execution')
      setLiveRunId(rec.run_id)
      // Rare: ATLAS returned a terminal status synchronously → go straight to recorded fetch.
      if (isTerminal(rec.status)) void finalizeLive(rec.run_id)
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'experiment submission failed')
      setSubmitting(false)
    }
  }

  const liveMode = mode === 'live_execution'
  const result = record?.result ?? null
  const nQubits = result?.n_qubits ?? 0
  const sel = layerStateView(record, layerIndex)
  const highlighted = highlightedGateIndices(result?.layers ?? [], sel.position)
  const appliedGates = gatesAppliedAtLayer(result?.layers ?? [], sel.position)
  const rtMs = runtimeMs(record)

  // Status-strip values are live during execution (record is not yet fetched), recorded otherwise.
  const stripAlgorithm = liveMode
    ? (typeof liveReq?.algorithm === 'string' ? liveReq.algorithm : '—')
    : (reqField(record, 'algorithm') ?? record?.kind ?? '—')
  const stripQubits = liveMode
    ? (liveReq?.qubits != null ? String(liveReq.qubits) : '—')
    : (nQubits ? String(nQubits) : '—')
  const stripStatus = liveMode ? (stream.lifecycle ?? 'submitted') : (record?.status ?? '—')

  return (
    <>
      {/* ---- top status strip ---- */}
      <div className="obs-strip">
        <StripItem label="Algorithm" value={stripAlgorithm} accent />
        <StripItem label="Backend" value={result?.executing_backend ?? result?.selected_backend ?? '—'} />
        <StripItem label="Qubits" value={stripQubits} />
        <StripItem label="Status" value={stripStatus} />
        <StripItem
          label="Iteration"
          value={liveMode
            ? (stream.trajectory.length ? `iter ${stream.trajectory[stream.trajectory.length - 1].iter}` : '—')
            : (sel.total ? `${sel.position + 1} / ${sel.total}  ·  ${appliedGates} gates` : '—')}
        />
        <StripItem label="Runtime" value={!liveMode && rtMs != null ? `${rtMs} ms` : '—'} />
        <div className="obs-strip__item" style={{ marginLeft: 'auto' }}>
          <ModeBadge mode={mode} connected={stream.connected} lifecycle={stream.lifecycle} />
        </div>
      </div>

      {/* ---- 3-column workstation ---- */}
      <div className="obs-grid">
        {/* left: problem + submit */}
        <div className="obs-col">
          <Card
            title="Problem Formulation"
            right={<DataStateBadge
              state={liveMode ? (stream.connected ? 'ok' : 'stale') : source === 'live' ? 'ok' : 'stale'}
              detail={liveMode ? 'live ATLAS stream' : source === 'live' ? 'live ATLAS run' : 'captured fixture'}
            />}
          >
            {liveMode ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', fontSize: 11.5 }}>
                <span className="muted">run</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveRunId ?? '—'}</span>
                <span className="muted">algorithm</span><span>{stripAlgorithm}</span>
                <span className="muted">qubits</span><span>{stripQubits}</span>
                <span className="muted">status</span><span>{stripStatus}</span>
                <span className="muted">stream</span><span>{stream.connected ? 'connected (live)' : 'connecting…'}</span>
                <span className="muted">events</span><span className="num">{stream.events.length}{stream.lastSeq != null ? ` · seq ${stream.lastSeq}` : ''}</span>
              </div>
            ) : record ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', fontSize: 11.5 }}>
                <span className="muted">run</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.run_id}</span>
                <span className="muted">kind</span><span>{record.kind}</span>
                <span className="muted">algorithm</span><span>{reqField(record, 'algorithm') ?? '—'}</span>
                <span className="muted">representation</span><span>{result?.actual_representation ?? reqField(record, 'representation') ?? '—'}</span>
                <span className="muted">precision</span><span>{result?.precision ?? '—'}</span>
                <span className="muted">status</span><span>{record.status}</span>
                <span className="muted">source</span><span>{mode === 'historical_replay' ? 'historical run (recorded)' : source === 'live' ? 'live ATLAS execution (recorded)' : 'captured fixture (recorded)'}</span>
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
        <ConvergencePanel result={result} liveTrajectory={liveMode ? stream.trajectory : undefined} />
        <VerificationPanel result={result} />
      </div>
      <ExperimentHistory activeId={(liveMode ? liveRunId : record?.run_id) ?? null} onLoad={loadFromHistory} />
    </>
  )
}
