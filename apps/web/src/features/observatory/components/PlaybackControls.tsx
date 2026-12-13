/**
 * Client-side playback over the recorded per-step snapshots (`result.layers`). Play/pause, step
 * back/forward, a scrub slider, and a speed selector all drive the store's `layerIndex` — and
 * NOTHING ELSE. Playback is pure visualization of data ATLAS already computed; it never re-runs,
 * re-requests, or mutates the run. The mode badge makes this explicit: RECORDED PLAYBACK.
 */
import { useEffect } from 'react'
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react'
import { useObservatory } from '../store'
import { layerStateView } from '../logic'
import { Pill } from '../../trading/components/ui'

const SPEEDS = [0.5, 1, 1.5, 2, 4] as const

export function PlaybackControls() {
  const record = useObservatory((s) => s.record)
  const layerIndex = useObservatory((s) => s.layerIndex)
  const playing = useObservatory((s) => s.playing)
  const speed = useObservatory((s) => s.speed)
  const mode = useObservatory((s) => s.mode)
  const setLayerIndex = useObservatory((s) => s.setLayerIndex)
  const stepLayer = useObservatory((s) => s.stepLayer)
  const setPlaying = useObservatory((s) => s.setPlaying)
  const setSpeed = useObservatory((s) => s.setSpeed)

  const layers = record?.result?.layers ?? []
  const count = layers.length
  const last = Math.max(count - 1, 0)
  const { label } = layerStateView(record, layerIndex)

  useEffect(() => {
    if (!playing || count === 0) return
    const id = window.setInterval(() => {
      const s = useObservatory.getState()
      const n = s.record?.result?.layers?.length ?? 0
      if (s.layerIndex >= n - 1) {
        // At the end: loop back to the start (autonomous continuous animation) or stop (manual).
        if (s.loop && n > 0) { s.setLayerIndex(0); return }
        s.setPlaying(false)
        return
      }
      s.stepLayer(1)
    }, Math.max(90, 1000 / speed))
    return () => window.clearInterval(id)
  }, [playing, speed, count])

  const disabled = count === 0
  const onPlay = () => {
    if (disabled) return
    if (layerIndex >= last) setLayerIndex(0)
    setPlaying(!playing)
  }

  const playbackLabel = mode === 'live_execution'
    ? 'LIVE (NO PLAYBACK)'
    : mode === 'historical_replay' ? 'HISTORICAL REPLAY' : 'RECORDED PLAYBACK'

  return (
    <div className="obs-playback">
      <Pill tone={mode === 'live_execution' ? 'ok' : 'accent'}>{playbackLabel}</Pill>
      <button className="cengine-btn" onClick={onPlay} disabled={disabled} aria-label={playing ? 'Pause' : 'Play'}
        style={{ padding: '6px 8px' }}>
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </button>
      <button className="cengine-btn" onClick={() => { setPlaying(false); stepLayer(-1) }} disabled={disabled} aria-label="Step back" style={{ padding: '6px 8px' }}>
        <SkipBack size={15} />
      </button>
      <button className="cengine-btn" onClick={() => { setPlaying(false); stepLayer(1) }} disabled={disabled} aria-label="Step forward" style={{ padding: '6px 8px' }}>
        <SkipForward size={15} />
      </button>
      <button className="cengine-btn" onClick={() => { setPlaying(false); setLayerIndex(0) }} disabled={disabled} aria-label="Restart" style={{ padding: '6px 8px' }}>
        <RotateCcw size={15} />
      </button>

      <input className="obs-playback__slider" type="range" min={0} max={last} step={1} value={Math.min(layerIndex, last)}
        disabled={disabled} onChange={(e) => { setPlaying(false); setLayerIndex(Number(e.target.value)) }}
        aria-label="Scrub layer" />

      <span className="num muted" style={{ minWidth: 68, textAlign: 'right' }}>
        {disabled ? '— / —' : `${layerIndex + 1} / ${count}`}
      </span>
      <span className="muted" style={{ flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        title={label}>{disabled ? 'no recorded layers' : label}</span>

      <div className="cengine-seg" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>
        ))}
      </div>
    </div>
  )
}
