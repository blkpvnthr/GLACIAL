import { describe, expect, it } from 'vitest'
import { narrate, type NarrationContext } from './narration'

const base: NarrationContext = {
  modeKey: 'AUTOMATIC_REPLAY', isQuantum: true, status: null, layerIndex: 0, layerCount: 4,
}

describe('narrate (deterministic, metadata-driven)', () => {
  it('UNAVAILABLE / OFFLINE have honest fixed lines', () => {
    expect(narrate({ ...base, modeKey: 'UNAVAILABLE' })).toMatch(/No authorized computation/)
    expect(narrate({ ...base, modeKey: 'OFFLINE' })).toMatch(/ATLAS is currently unavailable/)
  })
  it('replay stages follow the playback cursor, never claiming active computation', () => {
    expect(narrate({ ...base, layerIndex: 0 })).toMatch(/initial quantum state/)
    expect(narrate({ ...base, layerIndex: 2 })).toMatch(/amplitudes and phases|interference/)
    expect(narrate({ ...base, layerIndex: 3 })).toMatch(/replay of its recorded state evolution/)
  })
  it('LIVE_COMPUTATION reflects the genuine lifecycle status', () => {
    expect(narrate({ ...base, modeKey: 'LIVE_COMPUTATION', status: 'queued' })).toMatch(/preparing the computation/)
    expect(narrate({ ...base, modeKey: 'LIVE_COMPUTATION', status: 'running' })).toMatch(/applying operations/)
    expect(narrate({ ...base, modeKey: 'LIVE_COMPUTATION', status: 'completed' })).toMatch(/completed.*replay/)
  })
  it('classical optimization never mentions a quantum state', () => {
    const c = narrate({ ...base, modeKey: 'CLASSICAL_OPTIMIZATION', isQuantum: false, status: 'running' })
    expect(c).toMatch(/optimizer is evaluating/)
    expect(narrate({ ...base, modeKey: 'CLASSICAL_OPTIMIZATION', isQuantum: false, status: null, converged: true })).toMatch(/identified a candidate/)
    expect(narrate({ ...base, modeKey: 'CLASSICAL_OPTIMIZATION', isQuantum: false, status: null })).toMatch(/No quantum state/)
  })
  it('background replay is explicitly identified as a demonstration', () => {
    expect(narrate({ ...base, modeKey: 'BACKGROUND_COMPUTATION', layerIndex: 1 })).toMatch(/background scientific demonstration/)
  })
})
