/**
 * Observatory view state. Holds the currently-loaded RunRecord plus the purely client-side
 * playback/inspection cursor. PLAYBACK NEVER AFFECTS COMPUTATION — advancing `layerIndex` only
 * changes which already-captured ATLAS snapshot is visualized; it never re-runs or mutates data.
 *
 * Reconciliation is keyed by `run_id`: re-loading the same run keeps the viewer's cursor and
 * selection (clamped to the new layer count); loading a different run resets the cursor to the
 * final layer (show the result first) and clears the selection.
 */
import { create } from 'zustand'
import type { ObservatoryMode, RunRecord } from './api/types'
import { clampLayerIndex, normalizeRecord } from './logic'

export interface ObservatoryState {
  record: RunRecord | null
  layerIndex: number
  selectedBasis: number | null
  playing: boolean
  loop: boolean   // autonomous observation: wrap playback at the end instead of stopping
  speed: number // layer transitions per second
  mode: ObservatoryMode

  setRecord: (record: RunRecord | null) => void
  setLayerIndex: (index: number) => void
  stepLayer: (delta: number) => void
  selectBasis: (basis: number | null) => void
  setPlaying: (playing: boolean) => void
  togglePlaying: () => void
  setLoop: (loop: boolean) => void
  setSpeed: (speed: number) => void
  setMode: (mode: ObservatoryMode) => void
  reset: () => void
}

function layerCountOf(record: RunRecord | null): number {
  return record?.result?.layers?.length ?? 0
}

export const useObservatory = create<ObservatoryState>()((set, get) => ({
  record: null,
  layerIndex: 0,
  selectedBasis: null,
  playing: false,
  loop: false,
  speed: 1.5,
  mode: 'recorded_playback',

  setRecord: (incoming) => {
    // Normalize optimization runs (observables → result.optimization) at the single entry point,
    // so every consumer (Q-sphere swap, convergence panel, classify) sees a populated view.
    const record = normalizeRecord(incoming)
    const prev = get().record
    const count = layerCountOf(record)
    if (record && prev && record.run_id === prev.run_id) {
      // Same run re-fetched (e.g. a poll tick): preserve the viewer cursor, just re-clamp it.
      set({ record, layerIndex: clampLayerIndex(get().layerIndex, Math.max(count, 1)) })
      return
    }
    // New run (or cleared). In autonomous loop mode, start at the first layer and auto-play (the
    // continuous animated window). In manual mode, show the final evolved state first, paused.
    const looping = get().loop
    set({
      record,
      layerIndex: looping && count > 0 ? 0 : (count > 0 ? count - 1 : 0),
      selectedBasis: null,
      playing: looping && count > 0,
    })
  },

  setLayerIndex: (index) =>
    set((s) => ({ layerIndex: clampLayerIndex(index, Math.max(layerCountOf(s.record), 1)) })),

  stepLayer: (delta) =>
    set((s) => ({ layerIndex: clampLayerIndex(s.layerIndex + delta, Math.max(layerCountOf(s.record), 1)) })),

  selectBasis: (basis) => set({ selectedBasis: basis }),
  setPlaying: (playing) => set({ playing }),
  togglePlaying: () => set((s) => ({ playing: !s.playing })),
  setLoop: (loop) => set({ loop }),
  setSpeed: (speed) => set({ speed }),
  setMode: (mode) => set({ mode }),

  reset: () =>
    set({ record: null, layerIndex: 0, selectedBasis: null, playing: false, loop: false, mode: 'recorded_playback' }),
}))
