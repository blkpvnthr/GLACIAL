import { describe, it, expect } from 'vitest'
import {
  toUtcSeconds,
  mapAreaData,
  mapCandleData,
  mapVolumeData,
  barToAreaPoint,
  barToCandlePoint,
  barToVolumePoint,
  isEmptyBars,
} from './mapping'
import type { Bar } from '../../api/types'

function bar(p: Partial<Bar> & { t: string }): Bar {
  return { o: 10, h: 12, l: 9, c: 11, v: 1000, ...p }
}

describe('toUtcSeconds', () => {
  it('converts ISO-8601 to SECONDS (not ms)', () => {
    expect(toUtcSeconds('1970-01-01T00:00:10Z')).toBe(10)
    expect(toUtcSeconds('2021-01-01T00:00:00Z')).toBe(1609459200)
  })
  it('returns null for unparseable input (never fabricated)', () => {
    expect(toUtcSeconds('not-a-date')).toBeNull()
  })
})

describe('mapAreaData', () => {
  it('maps close → value with second-resolution time', () => {
    const out = mapAreaData([bar({ t: '2021-01-01T00:00:00Z', c: 11 })])
    expect(out).toEqual([{ time: 1609459200, value: 11 }])
  })
  it('sorts strictly ascending and de-dupes equal timestamps (last wins)', () => {
    const out = mapAreaData([
      bar({ t: '2021-01-03T00:00:00Z', c: 3 }),
      bar({ t: '2021-01-01T00:00:00Z', c: 1 }),
      bar({ t: '2021-01-01T00:00:00Z', c: 99 }), // dup → overrides
    ])
    expect(out.map((d) => d.value)).toEqual([99, 3])
    expect(out[0].time).toBeLessThan(out[1].time)
  })
  it('drops rows with non-finite values / bad timestamps', () => {
    const out = mapAreaData([
      bar({ t: 'bad', c: 5 }),
      bar({ t: '2021-01-01T00:00:00Z', c: NaN as unknown as number }),
      bar({ t: '2021-01-02T00:00:00Z', c: 7 }),
    ])
    expect(out).toEqual([{ time: 1609545600, value: 7 }])
  })
})

describe('mapCandleData', () => {
  it('maps OHLC', () => {
    const out = mapCandleData([bar({ t: '2021-01-01T00:00:00Z', o: 1, h: 4, l: 0.5, c: 2 })])
    expect(out).toEqual([{ time: 1609459200, open: 1, high: 4, low: 0.5, close: 2 }])
  })
  it('drops bars missing any OHLC component', () => {
    const out = mapCandleData([bar({ t: '2021-01-01T00:00:00Z', h: NaN as unknown as number })])
    expect(out).toEqual([])
  })
})

describe('mapVolumeData', () => {
  it('colors up bars (c>=o) up, down bars down', () => {
    const out = mapVolumeData(
      [
        bar({ t: '2021-01-01T00:00:00Z', o: 10, c: 11, v: 500 }),
        bar({ t: '2021-01-02T00:00:00Z', o: 10, c: 9, v: 600 }),
      ],
      '#UP',
      '#DOWN',
    )
    expect(out).toEqual([
      { time: 1609459200, value: 500, color: '#UP' },
      { time: 1609545600, value: 600, color: '#DOWN' },
    ])
  })
})

describe('incremental point builders', () => {
  it('barToAreaPoint / barToCandlePoint / barToVolumePoint produce single points', () => {
    const b = bar({ t: '2021-01-01T00:00:00Z', o: 10, h: 12, l: 9, c: 11, v: 700 })
    expect(barToAreaPoint(b)).toEqual({ time: 1609459200, value: 11 })
    expect(barToCandlePoint(b)).toEqual({ time: 1609459200, open: 10, high: 12, low: 9, close: 11 })
    expect(barToVolumePoint(b, '#U', '#D')).toEqual({ time: 1609459200, value: 700, color: '#U' })
  })
  it('return null on bad input (no fabrication)', () => {
    expect(barToAreaPoint(bar({ t: 'bad' }))).toBeNull()
    expect(barToCandlePoint(bar({ t: '2021-01-01T00:00:00Z', l: NaN as unknown as number }))).toBeNull()
  })
})

describe('isEmptyBars', () => {
  it('true for null/undefined/empty', () => {
    expect(isEmptyBars(null)).toBe(true)
    expect(isEmptyBars(undefined)).toBe(true)
    expect(isEmptyBars([])).toBe(true)
  })
  it('false when bars present', () => {
    expect(isEmptyBars([bar({ t: '2021-01-01T00:00:00Z' })])).toBe(false)
  })
})
