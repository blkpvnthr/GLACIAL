// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { computeRSI, computeSMA, findBarAtTime, lastValue } from './indicators'
import type { Bar } from '../api/types'
import type { UTCTimestamp } from 'lightweight-charts'

const SEC = (iso: string) => Math.floor(Date.parse(iso) / 1000) as UTCTimestamp

const bar = (iso: string, c: number): Bar => ({ t: iso, o: c, h: c + 1, l: c - 1, c, v: 100 })

const CLOSES = [10, 12, 14]
const BARS: Bar[] = [
  bar('2021-01-01T00:00:00Z', 10),
  bar('2021-01-02T00:00:00Z', 12),
  bar('2021-01-03T00:00:00Z', 14),
]

describe('computeSMA', () => {
  it('averages close over the window, aligned to genuine bar times', () => {
    expect(computeSMA(BARS, 2)).toEqual([
      { time: SEC('2021-01-02T00:00:00Z'), value: 11 },
      { time: SEC('2021-01-03T00:00:00Z'), value: 13 },
    ])
  })

  it('omits (never fabricates) points before a full window exists', () => {
    expect(computeSMA(BARS, 3)).toEqual([{ time: SEC('2021-01-03T00:00:00Z'), value: (10 + 12 + 14) / 3 }])
  })

  it('returns an empty series when there are fewer bars than the period', () => {
    expect(computeSMA(BARS, 5)).toEqual([])
    expect(computeSMA([], 2)).toEqual([])
    expect(computeSMA(BARS, 0)).toEqual([])
  })
})

const mkBars = (closes: number[]): Bar[] =>
  closes.map((c, i) => bar(new Date(Date.parse('2021-01-01T00:00:00Z') + i * 86400000).toISOString(), c))

describe('computeRSI', () => {
  it('is 100 for a strictly rising series (no down moves)', () => {
    const pts = computeRSI(mkBars([1, 2, 3, 4, 5]), 2)
    expect(pts).toHaveLength(3) // first value lands at index = period
    for (const p of pts) expect(p.value).toBe(100)
  })

  it('is 0 for a strictly falling series (no up moves)', () => {
    const pts = computeRSI(mkBars([5, 4, 3, 2, 1]), 2)
    expect(pts.every((p) => p.value === 0)).toBe(true)
  })

  it('stays within [0,100] on mixed data and needs more than `period` bars', () => {
    expect(computeRSI(mkBars([1, 2]), 14)).toEqual([])
    const pts = computeRSI(mkBars([1, 2, 1, 3, 2, 4, 3, 5]), 3)
    expect(pts.length).toBeGreaterThan(0)
    for (const p of pts) {
      expect(p.value).toBeGreaterThanOrEqual(0)
      expect(p.value).toBeLessThanOrEqual(100)
    }
  })
})

describe('findBarAtTime / lastValue', () => {
  it('finds the genuine bar whose timestamp matches, else null', () => {
    expect(findBarAtTime(BARS, SEC('2021-01-02T00:00:00Z'))).toBe(BARS[1])
    expect(findBarAtTime(BARS, SEC('2099-01-01T00:00:00Z'))).toBeNull()
    expect(findBarAtTime(BARS, null)).toBeNull()
  })

  it('returns the last indicator value, or null when empty', () => {
    expect(lastValue(computeSMA(BARS, 2))).toBe(13)
    expect(lastValue([])).toBeNull()
  })
})

// Guard: CLOSES is referenced so the fixture intent (rising closes) is documented, not dead.
it('fixture closes are strictly rising', () => {
  expect(CLOSES).toEqual([...CLOSES].sort((a, b) => a - b))
})
