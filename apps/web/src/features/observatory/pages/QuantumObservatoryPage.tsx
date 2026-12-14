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
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSavedExport, observatoryApi } from '../api/client'
import { isTerminal } from '../api/types'
import type {
  ExperimentRequest, LayerView, ObservatoryMode, OptimizationRequest, RunRecord, RunStatus,
  SavedExperimentSummary, StateView,
} from '../api/types'
import { savedSummaryTitle } from '../savedLogic'
import { useObservatory } from '../store'
import { useObservatoryStream } from '../api/useObservatoryStream'
import { isLiveResolved } from '../api/streamLogic'
import { usePolling } from '../../trading/api/hooks'
import {
  highlightedGateIndices, layerStateView, gatesAppliedAtLayer, runtimeMs, isStateTruncated,
  isClassicalOptimization,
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
import { OptimizationEditor } from '../components/OptimizationEditor'
import { OptimizationVisualization } from '../components/OptimizationVisualization'
import { ComparativeBenchmark } from '../components/ComparativeBenchmark'
import {
  ObservatoryIntro, WhatAmILookingAt, WhatIsAtlasDoing, WhyDoesThisMatter, UnderstandTheScience,
} from '../components/InterpretationPanels'
import { useAutonomousObservation } from '../api/useAutonomousObservation'
import { observedAlgorithm, observationModeInfo, type ObservationModeKey } from '../observationLogic'
import { getAlgorithmExplanation } from '../education'
import { narrate } from '../narration'
import {
  benchmarkRequests, outcomeFromRecord, senseOfRequest, summarizeComparison,
  type BenchmarkOutcome, type ComparisonSummary,
} from '../compareLogic'
import '../observatory.css'

type Source = 'fixture' | 'live'
type SubmitMode = 'experiment' | 'optimization'
type LiveKind = 'experiment' | 'optimization'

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

interface HistoryProps {
  activeId: string | null
  onLoad: (r: RunRecord, src: Source) => void
  // currently-loaded run (for the "Save" action)
  currentRecord: RunRecord | null
  currentSource: Source
  currentMode: ObservatoryMode
  // saved-row actions
  onReplaySaved: (r: RunRecord) => void
  onEnterLive: (runId: string, req: ExperimentRequest | null, status?: RunStatus, kind?: LiveKind) => void
}

/**
 * Owner-scoped SAVED experiments: GLACIAL persists the authoritative RunRecord a user kept, so
 * Replay works after a browser reload AND after an ATLAS restart (the record comes from GLACIAL's
 * store, not ATLAS). Export reads the same stored record; Rerun re-submits the STORED request to
 * ATLAS as a NEW live run; Delete removes it. Nothing here is fabricated.
 */
function SavedExperiments({ currentRecord, currentSource, currentMode, onReplaySaved, onEnterLive }: {
  currentRecord: RunRecord | null
  currentSource: Source
  currentMode: ObservatoryMode
  onReplaySaved: (r: RunRecord) => void
  onEnterLive: (runId: string, req: ExperimentRequest | null, status?: RunStatus, kind?: LiveKind) => void
}) {
  const [saved, setSaved] = useState<SavedExperimentSummary[]>([])
  const [savedErr, setSavedErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null) // run_id being mutated, or 'save'
  const [notice, setNotice] = useState<string | null>(null)

  const reloadSaved = useCallback(async (query: string) => {
    try {
      const list = await observatoryApi.listSaved(query.trim() || undefined)
      setSaved(Array.isArray(list) ? list : []) // defensive: honest envelope ⇒ not an array
      setSavedErr(Array.isArray(list) ? null : 'saved history unavailable')
    } catch (e) {
      setSaved([])
      setSavedErr(e instanceof Error ? e.message : 'saved history unavailable')
    }
  }, [])

  // Initial load + debounced reload as the search query changes (server does the q filter).
  useEffect(() => {
    const t = window.setTimeout(() => void reloadSaved(q), 250)
    return () => window.clearTimeout(t)
  }, [q, reloadSaved])

  // Save is only meaningful for an ATLAS-sourced run (the backend fetches it from ATLAS by id);
  // bundled fixtures are not known to ATLAS, so Save is disabled for them (no misleading failure).
  const runId = currentRecord?.run_id ?? null
  const canSave = !!runId && currentSource !== 'fixture' && currentMode !== 'live_execution'

  const saveCurrent = async () => {
    if (!runId) return
    setBusy('save'); setNotice(null)
    try {
      const s = await observatoryApi.saveExperiment(runId)
      setNotice(s?.run_id ? `Saved ${s.run_id}` : 'Saved')
      await reloadSaved(q)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'save failed')
    } finally { setBusy(null) }
  }
  const replay = async (id: string) => {
    setBusy(id); setNotice(null)
    try { onReplaySaved(await observatoryApi.getSaved(id)) }
    catch (e) { setNotice(e instanceof Error ? e.message : 'replay load failed') }
    finally { setBusy(null) }
  }
  const rerun = async (s: SavedExperimentSummary) => {
    setBusy(s.run_id); setNotice(null)
    try {
      const rec = await observatoryApi.rerunSaved(s.run_id)
      const kind: LiveKind = s.kind === 'optimization' ? 'optimization' : 'experiment'
      onEnterLive(rec.run_id, { algorithm: s.algorithm ?? (kind === 'optimization' ? 'optimization' : ''), qubits: s.qubits ?? 0 },
        rec.status, kind)
    } catch (e) { setNotice(e instanceof Error ? e.message : 'rerun failed') }
    finally { setBusy(null) }
  }
  const remove = async (id: string) => {
    setBusy(id); setNotice(null)
    try { await observatoryApi.deleteSaved(id); await reloadSaved(q) }
    catch (e) { setNotice(e instanceof Error ? e.message : 'delete failed') }
    finally { setBusy(null) }
  }
  const exportOne = async (id: string) => {
    setBusy(id); setNotice(null)
    try {
      const { filename, text } = await fetchSavedExport(id)
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url; a.download = filename
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
    } catch (e) { setNotice(e instanceof Error ? e.message : 'export failed') }
    finally { setBusy(null) }
  }

  return (
    <>
      <div className="obs-saved__head">
        <span className="obs-saved__head-title">Saved experiments (yours · persisted)</span>
        <DataStateBadge state={savedErr ? 'unavailable' : saved.length ? 'ok' : 'stale'}
          detail={savedErr ?? 'persisted in GLACIAL — survives an ATLAS restart'} />
        <button className="cengine-btn obs-btn--mini" style={{ marginLeft: 'auto' }}
          onClick={saveCurrent} disabled={!canSave || busy === 'save'}
          title={canSave ? `Save ${runId} for replay` : 'Load a live/historical ATLAS run to save it'}>
          {busy === 'save' ? 'Saving…' : 'Save current run'}
        </button>
      </div>
      <input className="cengine-input obs-saved__search" placeholder="Filter saved by algorithm or run id…"
        value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter saved experiments" />
      {notice && <div className="obs-saved__notice">{notice}</div>}
      {savedErr && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '4px 0' }}>
          Saved history unavailable (not fabricated).
        </div>
      )}
      {!savedErr && saved.length === 0 && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '4px 0' }}>
          {q.trim() ? 'No saved experiments match.' : 'No saved experiments yet — load a live or historical run and press “Save current run”.'}
        </div>
      )}
      {saved.map((s) => (
        <div key={s.run_id} className="obs-history__row obs-saved__row">
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 160px' }}>
            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {savedSummaryTitle(s)}
            </span>
            <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {s.run_id}{s.evidence_hash ? ' · evidence ✓' : ''}
            </span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {s.status && (
              <Pill tone={s.status === 'completed' ? 'ok' : isTerminal(s.status as RunStatus) ? 'down' : 'stale'}>{s.status}</Pill>
            )}
            <span className="obs-saved__actions">
              <button className="cengine-btn obs-btn--mini" disabled={busy === s.run_id}
                onClick={() => void replay(s.run_id)} title="Replay the stored record (no ATLAS)">Replay</button>
              <button className="cengine-btn obs-btn--mini" disabled={busy === s.run_id}
                onClick={() => void exportOne(s.run_id)} title="Download the stored record as JSON">Export</button>
              <button className="cengine-btn obs-btn--mini" disabled={busy === s.run_id}
                onClick={() => void rerun(s)} title="Re-submit the stored request to ATLAS as a new run">Rerun</button>
              <button className="cengine-btn obs-btn--mini obs-btn--danger" disabled={busy === s.run_id}
                onClick={() => void remove(s.run_id)} title="Delete this saved experiment">Delete</button>
            </span>
          </span>
        </div>
      ))}
    </>
  )
}

function ExperimentHistory({ activeId, onLoad, currentRecord, currentSource, currentMode,
                             onReplaySaved, onEnterLive }: HistoryProps) {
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
      <SavedExperiments currentRecord={currentRecord} currentSource={currentSource}
        currentMode={currentMode} onReplaySaved={onReplaySaved} onEnterLive={onEnterLive} />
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
  const setLoop = useObservatory((s) => s.setLoop)

  const [source, setSource] = useState<Source>('fixture')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitMode, setSubmitMode] = useState<SubmitMode>('experiment')
  // The currently-streaming run (live_execution). Null → the live stream is idle.
  const [liveRunId, setLiveRunId] = useState<string | null>(null)
  const [liveReq, setLiveReq] = useState<ExperimentRequest | null>(null)
  const [liveKind, setLiveKind] = useState<LiveKind>('experiment')
  const [benchmarking, setBenchmarking] = useState(false)
  const [benchSummary, setBenchSummary] = useState<ComparisonSummary | null>(null)
  const [benchLabel, setBenchLabel] = useState('')
  // Client-side pause of the LIVE optimization view. Pausing freezes the DISPLAYED trajectory at a
  // snapshot length; the ATLAS stream (and the backend event counter) keep advancing regardless —
  // this is what proves computation is independent of visualization (directive Test D).
  const [optVizPaused, setOptVizPaused] = useState(false)
  const optFrozenLenRef = useRef(0)
  const finalizingRef = useRef(false)

  // CP7.1 observation-first: the Observatory OPENS in autonomous observation (the controller drives
  // a continuously-animated view of genuine ATLAS computation). Any manual interaction (submit /
  // history / replay / benchmark) switches to 'manual'; a control resumes autonomous observation.
  const [observing, setObserving] = useState<'autonomous' | 'manual'>('autonomous')
  // Background scientific workloads are OFF by default (opt-in; ATLAS must enable them service-side).
  const backgroundEnabled = import.meta.env.VITE_OBS_BACKGROUND === '1'
  const auto = useAutonomousObservation(observing === 'autonomous', backgroundEnabled)
  // Leaving autonomous observation turns OFF continuous looping so manual playback behaves normally
  // (a loaded run shows its final state, paused, for the user to drive).
  const goManual = () => { setObserving('manual'); setLoop(false) }

  // Subscribe to the backend WS proxy the moment there is a live run (buffer-replay → no missed
  // events). The hook resumes via after_seq + dedups by seq, and tears down on runId change.
  const stream = useObservatoryStream({
    runId: liveRunId,
    enabled: mode === 'live_execution' && !!liveRunId,
  })

  // Load a RunRecord into the viewer under an explicit mode (recorded vs historical).
  const loadRecord = (r: RunRecord, src: Source, m: ObservatoryMode) => {
    setRecord(r)
    setSource(src)
    setMode(m)
    setSubmitError(null)
  }

  // History click → historical_replay (same recorded rendering, labelled historical).
  const loadFromHistory = (r: RunRecord, src: Source) => {
    goManual()         // explicit user navigation leaves autonomous observation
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

  // Enter live_execution for a run and OPEN THE STREAM IMMEDIATELY (before any event is missed).
  // Shared by fresh submits AND by "Rerun" of a saved experiment (which already re-submitted the
  // stored request to ATLAS and hands us the NEW run_id).
  const enterLive = (runId: string, req: ExperimentRequest | null, status?: RunStatus, kind: LiveKind = 'experiment') => {
    goManual()               // a user-submitted / rerun workload leaves autonomous observation
    setSubmitError(null)
    finalizingRef.current = false
    setOptVizPaused(false)   // a fresh run starts un-paused
    optFrozenLenRef.current = 0
    setRecord(null)          // the live view supersedes any prior recorded run
    setSource('live')
    setLiveReq(req)
    setLiveKind(kind)
    setMode('live_execution')
    setLiveRunId(runId)
    setSubmitting(true)
    // Rare: ATLAS returned a terminal status synchronously → go straight to recorded fetch.
    if (status && isTerminal(status)) void finalizeLive(runId)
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
      enterLive(rec.run_id, req, rec.status, 'experiment')
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'experiment submission failed')
      setSubmitting(false)
    }
  }

  // Submit a user-formulated mathematical optimization. It flows through the SAME live→recorded
  // machinery as an experiment (same run_id/WS/persistence) — only the submit endpoint differs.
  const submitOptimization = async (req: OptimizationRequest) => {
    setSubmitting(true)
    setSubmitError(null)
    finalizingRef.current = false
    try {
      const rec = await observatoryApi.submitOptimization(req)
      const label = req.permitted_algorithms?.[0] ?? 'optimization'
      enterLive(rec.run_id, { algorithm: label, qubits: 0 }, rec.status, 'optimization')
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'optimization submission failed')
      setSubmitting(false)
    }
  }

  // Comparative benchmarking: run the SAME problem through several algorithms and compare genuine
  // results. Each submission reuses the identical objective/seed/budgets (only the permitted
  // algorithm differs), so the comparison is meaningful. Results fill in progressively.
  const pollToTerminal = async (runId: string): Promise<RunRecord> => {
    let rec = await observatoryApi.getRun(runId)
    const deadline = Date.now() + 20_000
    while ((!isTerminal(rec.status) || rec.result == null) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500))
      rec = await observatoryApi.getRun(runId)
    }
    return rec
  }

  const runBenchmark = async (req: OptimizationRequest, algorithms: string[]) => {
    goManual()               // benchmarking is an explicit advanced action
    setBenchmarking(true)
    setBenchSummary(null)
    const objType = (req.objective as { type?: string })?.type ?? 'objective'
    setBenchLabel(`${objType} · seed ${req.seed ?? 'none'}`)
    const sense = senseOfRequest(req)
    const requests = benchmarkRequests(req, algorithms)
    const outcomes: BenchmarkOutcome[] = []
    for (let i = 0; i < requests.length; i++) {
      try {
        const rec = await observatoryApi.submitOptimization(requests[i])
        const terminal = await pollToTerminal(rec.run_id)
        outcomes.push(outcomeFromRecord(algorithms[i], terminal, req.seed ?? null))
      } catch (e) {
        const stub = outcomeFromRecord(algorithms[i], null, req.seed ?? null)
        outcomes.push({ ...stub, error: e instanceof Error ? e.message : 'submission failed' })
      }
      setBenchSummary(summarizeComparison([...outcomes], sense)) // progressive fill
    }
    setBenchmarking(false)
  }

  const liveMode = mode === 'live_execution'
  const result = record?.result ?? null
  const nQubits = result?.n_qubits ?? 0
  // The center visualization is the classical optimization workspace (no Q-sphere) when the run is
  // an optimization — known live from the submit kind, and from the normalized result once recorded.
  const optView = liveMode ? liveKind === 'optimization' : isClassicalOptimization(result)
  const recordedIters = result?.optimization?.trajectory.length ?? 0
  // When the live optimization view is paused, display only the frozen prefix of the trajectory;
  // the underlying stream keeps growing (backend counter advances) — proving independence.
  const toggleOptVizPause = () => {
    setOptVizPaused((p) => {
      if (!p) optFrozenLenRef.current = stream.trajectory.length // snapshot at pause
      return !p
    })
  }
  const optLiveTrajectory = optVizPaused
    ? stream.trajectory.slice(0, optFrozenLenRef.current)
    : stream.trajectory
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

  // ── CP7.2 scientific-interpretation derivations (genuine metadata only) ──
  const autonomous = observing === 'autonomous'
  const obsAlgo = observedAlgorithm(record)
  const explanation = getAlgorithmExplanation(obsAlgo.id, { id: obsAlgo.id, isQuantum: obsAlgo.isQuantum })
  const optimizationView = result?.optimization ?? null
  // Honest mode for the badge + narration: the autonomous controller's §7 label when autonomous,
  // else the manual flow's derived mode.
  const manualLiveActive = liveMode && !!liveRunId && !isTerminal(stream.lifecycle ?? 'submitted')
  const modeInfo = autonomous
    ? auto.modeInfo
    : observationModeInfo({ record, atlasAvailable: true, liveActive: manualLiveActive,
                            manualHistorical: mode === 'historical_replay' })
  const narrationKey: ObservationModeKey = autonomous
    ? auto.modeInfo.key
    : optView ? 'CLASSICAL_OPTIMIZATION'
    : manualLiveActive ? 'LIVE_COMPUTATION'
    : mode === 'historical_replay' ? 'HISTORICAL_REPLAY' : 'AUTOMATIC_REPLAY'
  const narrationText = narrate({
    modeKey: narrationKey,
    isQuantum: !optView,
    status: manualLiveActive ? stream.lifecycle : null,
    layerIndex, layerCount: sel.total,
    converged: optimizationView?.convergence === 'converged' || optimizationView?.convergence === 'optimal',
  })

  return (
    <>
      {/* ───────────────── A. Observatory introduction ───────────────── */}
      <ObservatoryIntro modeInfo={modeInfo} atlasAvailable={autonomous ? auto.atlasAvailable : true} />

      {/* Observation/manual toggle — resume the passive autonomous experience from manual mode. */}
      {!autonomous && (
        <div className="obs-manualbar" style={{ alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 11.5 }}>Manual mode — you are driving the Observatory.</span>
          <button className="cengine-btn obs-resume" style={{ marginLeft: 'auto' }}
            onClick={() => setObserving('autonomous')} aria-label="Resume autonomous observation">
            ▶ Resume autonomous observation
          </button>
        </div>
      )}

      {/* ───────────────── B. Autonomous computational preview (status strip) ───────────────── */}
      <div className="obs-strip">
        <StripItem label="Algorithm" value={stripAlgorithm} accent />
        <StripItem label="Backend" value={result?.executing_backend ?? result?.selected_backend ?? '—'} />
        <StripItem label="Qubits" value={stripQubits} />
        <StripItem label="Status" value={stripStatus} />
        <StripItem
          label="Iteration"
          value={liveMode
            ? (stream.trajectory.length ? `iter ${stream.trajectory[stream.trajectory.length - 1].iter}` : '—')
            : optView
              ? (recordedIters ? `${recordedIters} iters` : '—')
              : (sel.total ? `${sel.position + 1} / ${sel.total}  ·  ${appliedGates} gates` : '—')}
        />
        <StripItem label="Runtime" value={!liveMode && rtMs != null ? `${rtMs} ms` : '—'} />
        <div className="obs-strip__item" style={{ marginLeft: 'auto' }}>
          {autonomous
            ? <Pill tone={modeInfo.tone}>{modeInfo.label}{auto.liveRunId ? ' · live' : ''}</Pill>
            : <ModeBadge mode={mode} connected={stream.connected} lifecycle={stream.lifecycle} />}
        </div>
      </div>

      {/* ───────────────── B (viz) + C (what am I looking at) ───────────────── */}
      <div className="obs-observation-grid">
        <div className="obs-col obs-col--center">
          {optView ? (
            <OptimizationVisualization
              result={result}
              liveTrajectory={liveMode ? optLiveTrajectory : undefined}
              live={liveMode}
              paused={optVizPaused}
              onTogglePause={toggleOptVizPause}
              backendEvents={stream.events.length}
              backendSeq={stream.lastSeq}
              lifecycle={stream.lifecycle}
            />
          ) : (
            <>
              <QSphere state={sel.state} nQubits={nQubits} label={sel.label} selectedBasis={selectedBasis} onSelect={selectBasis} />
              <PlaybackControls />
            </>
          )}
        </div>
        <div className="obs-col">
          <WhatAmILookingAt narration={narrationText} explanation={explanation} isQuantum={!optView} />
          <StateInspector state={sel.state} nQubits={nQubits} label={sel.label} selectedBasis={selectedBasis} />
          <MeasurementPanel result={result} selectedBasis={selectedBasis} onSelect={selectBasis} />
        </div>
      </div>

      {/* ───────────────── D (what is ATLAS doing) + E (why it matters) ───────────────── */}
      <div className="obs-split">
        <WhatIsAtlasDoing explanation={explanation} optimization={optimizationView} />
        <WhyDoesThisMatter explanation={explanation} />
      </div>

      {/* ───────────────── F (telemetry) + G (understand the science) ───────────────── */}
      <div className="obs-split">
        <TelemetryPanel />
        <UnderstandTheScience />
      </div>

      {/* Circuit (part of understanding the observed quantum workload). */}
      <CircuitExplorer circuit={result?.circuit ?? null} highlighted={highlighted} />

      {/* ───────────────── H. Advanced scientific workspace (secondary; collapsed by default) ───────────────── */}
      {/* Opening the workspace pauses autonomous observation so the view doesn't shift while the user
          works; "Resume autonomous observation" (above) returns to the passive experience. */}
      <details className="obs-advanced" onToggle={(e) => { if (e.currentTarget.open && autonomous) goManual() }}>
        <summary>⚙ Advanced scientific workspace — build experiments, formulate optimization, benchmark, replay, and inspect evidence</summary>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', margin: '4px 0 10px' }}>
          Submitting here switches to manual mode (the passive observation pauses); use “Resume autonomous observation” above to return.
        </div>
        <div className="obs-grid">
          <div className="obs-col">
            <Card title="Problem Formulation"
              right={<DataStateBadge
                state={liveMode ? (stream.connected ? 'ok' : 'stale') : source === 'live' ? 'ok' : 'stale'}
                detail={liveMode ? 'live ATLAS stream' : source === 'live' ? 'live ATLAS run' : 'captured fixture'} />}>
              {record ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 10px', fontSize: 11.5 }}>
                  <span className="muted">run</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveMode ? (liveRunId ?? '—') : record.run_id}</span>
                  <span className="muted">kind</span><span>{record.kind}</span>
                  <span className="muted">algorithm</span><span>{stripAlgorithm}</span>
                  <span className="muted">status</span><span>{stripStatus}</span>
                  {liveMode && <><span className="muted">events</span><span className="num">{stream.events.length}{stream.lastSeq != null ? ` · seq ${stream.lastSeq}` : ''}</span></>}
                </div>
              ) : <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No run loaded.</div>}
            </Card>
            <div className="obs-submit-toggle" role="tablist" aria-label="Submission mode">
              <button role="tab" aria-selected={submitMode === 'experiment'}
                className={`obs-submit-toggle__btn ${submitMode === 'experiment' ? 'obs-submit-toggle__btn--active' : ''}`}
                onClick={() => setSubmitMode('experiment')}>Quantum experiment</button>
              <button role="tab" aria-selected={submitMode === 'optimization'}
                className={`obs-submit-toggle__btn ${submitMode === 'optimization' ? 'obs-submit-toggle__btn--active' : ''}`}
                onClick={() => setSubmitMode('optimization')}>Optimization</button>
            </div>
            {submitMode === 'experiment'
              ? <AlgorithmSelector onSubmit={submit} submitting={submitting} error={submitError} />
              : <OptimizationEditor onSubmit={submitOptimization} onBenchmark={runBenchmark}
                  submitting={submitting} benchmarking={benchmarking} error={submitError} />}
          </div>
          <div className="obs-col">
            <ConvergencePanel result={result} liveTrajectory={liveMode ? stream.trajectory : undefined} />
            <VerificationPanel result={result} />
          </div>
        </div>
        <ComparativeBenchmark summary={benchSummary} problemLabel={benchLabel} running={benchmarking}
          onClear={() => { setBenchSummary(null); setBenchLabel('') }} />
        <ExperimentHistory
          activeId={(liveMode ? liveRunId : record?.run_id) ?? null}
          onLoad={loadFromHistory}
          currentRecord={record}
          currentSource={source}
          currentMode={mode}
          onReplaySaved={(r) => loadFromHistory(r, 'live')}
          onEnterLive={enterLive}
        />
      </details>
    </>
  )
}
