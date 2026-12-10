import { describe, expect, it } from 'vitest'
import {
  algorithmOptions, buildOptimizationRequest, emptyForm, isingToQubo, parseNumberList,
  parseTriples, type OptimizationForm,
} from './optimizeLogic'

const base = (): OptimizationForm => emptyForm()

describe('parseNumberList', () => {
  it('parses comma and whitespace separated numbers', () => {
    expect(parseNumberList('-1, 2  3,4.5')).toEqual([-1, 2, 3, 4.5])
  })
  it('empty string → empty list', () => {
    expect(parseNumberList('   ')).toEqual([])
  })
  it('returns null on a non-numeric token', () => {
    expect(parseNumberList('1, foo, 3')).toBeNull()
  })
})

describe('parseTriples', () => {
  it('parses "i j value" lines', () => {
    expect(parseTriples('0 1 2\n1 2 -3')).toEqual([
      { i: 0, j: 1, value: 2 }, { i: 1, j: 2, value: -3 },
    ])
  })
  it('errors on wrong arity', () => {
    expect(typeof parseTriples('0 1')).toBe('string')
  })
  it('errors on non-integer index', () => {
    expect(typeof parseTriples('0.5 1 2')).toBe('string')
  })
})

describe('isingToQubo', () => {
  it('applies s=1-2x exactly (linear and quadratic)', () => {
    // h=[1], single coupling (0,1,2): linear0 = -2*1 -2*2 = -6; linear1 = -2*0 -2*2 = -4; quad(0,1)=8
    const { linear, quadratic } = isingToQubo([1, 0], [{ i: 0, j: 1, value: 2 }])
    expect(linear).toEqual([-6, -4])
    expect(quadratic).toEqual([[0, 1, 8]])
  })
  it('preserves the Ising argmin (brute-force equivalence)', () => {
    // Random-ish small Ising; verify argmin(QUBO energy) matches argmin(Ising energy).
    const h = [0.5, -1, 0.2]
    const J = [{ i: 0, j: 1, value: 1 }, { i: 1, j: 2, value: -0.5 }]
    const { linear, quadratic } = isingToQubo(h, J)
    const quboE = (x: number[]) => {
      let e = 0
      x.forEach((xi, i) => { e += linear[i] * xi })
      for (const [i, j, v] of quadratic) e += v * x[i] * x[j]
      return e
    }
    const isingE = (x: number[]) => {
      const s = x.map((xi) => 1 - 2 * xi)
      let e = 0
      s.forEach((si, i) => { e += h[i] * si })
      for (const { i, j, value } of J) e += value * s[i] * s[j]
      return e
    }
    let bestQ = Infinity; let argQ = ''
    let bestI = Infinity; let argI = ''
    for (let m = 0; m < 8; m++) {
      const x = [m & 1, (m >> 1) & 1, (m >> 2) & 1]
      const q = quboE(x); const i = isingE(x)
      if (q < bestQ) { bestQ = q; argQ = x.join('') }
      if (i < bestI) { bestI = i; argI = x.join('') }
    }
    expect(argQ).toBe(argI)
  })
})

describe('buildOptimizationRequest — QUBO', () => {
  it('builds a valid QUBO request + formulation', () => {
    const { request, errors, formulation } = buildOptimizationRequest(base())
    expect(errors).toEqual([])
    expect(request).not.toBeNull()
    expect(request!.objective.type).toBe('qubo')
    expect(request!.budgets!.external_spend_usd).toBe(0)
    expect(request!.seed).toBe(7)
    expect(formulation.some((l) => l.includes('QUBO'))).toBe(true)
    expect(formulation.some((l) => l.includes('$0.00'))).toBe(true)
  })
  it('rejects linear length ≠ nVars', () => {
    const f = { ...base(), linearText: '-1, -1' } // nVars=3
    const { request, errors } = buildOptimizationRequest(f)
    expect(request).toBeNull()
    expect(errors.some((e) => e.includes('length'))).toBe(true)
  })
  it('rejects quadratic index out of range', () => {
    const f = { ...base(), quadraticText: '0 9 2' }
    const { errors } = buildOptimizationRequest(f)
    expect(errors.some((e) => e.includes('out of range'))).toBe(true)
  })
  it('rejects diagonal quadratic i==j', () => {
    const f = { ...base(), quadraticText: '1 1 2' }
    const { errors } = buildOptimizationRequest(f)
    expect(errors.some((e) => e.includes('distinct'))).toBe(true)
  })
})

describe('buildOptimizationRequest — Ising / feature_selection / registered / raw', () => {
  it('ising converts to a qubo objective', () => {
    const f = { ...base(), objectiveType: 'ising' as const, linearText: '1, 0', nVars: 2, quadraticText: '0 1 2' }
    const { request, errors } = buildOptimizationRequest(f)
    expect(errors).toEqual([])
    expect(request!.objective.type).toBe('qubo')
    expect(request!.objective.linear).toEqual([-6, -4])
  })
  it('feature_selection requires non-empty relevance', () => {
    const f = { ...base(), objectiveType: 'feature_selection' as const, relevanceText: '' }
    expect(buildOptimizationRequest(f).request).toBeNull()
  })
  it('registered rejects invalid params JSON', () => {
    const f = { ...base(), objectiveType: 'registered' as const, registeredParamsText: '{bad' }
    expect(buildOptimizationRequest(f).errors.some((e) => e.includes('JSON'))).toBe(true)
  })
  it('raw requires a string type', () => {
    const f = { ...base(), objectiveType: 'raw' as const, rawObjectiveText: '{"spec":{}}' }
    expect(buildOptimizationRequest(f).errors.some((e) => e.includes('type'))).toBe(true)
  })
})

describe('buildOptimizationRequest — algorithm discovery + budgets', () => {
  it('rejects an algorithm ATLAS did not advertise', () => {
    const f = { ...base(), algorithm: 'grovers_miracle' }
    const caps = { algorithms: ['exact', 'qaoa'], kinds: [], objectives: [] }
    const { errors } = buildOptimizationRequest(f, caps)
    expect(errors.some((e) => e.includes('not advertised'))).toBe(true)
  })
  it('accepts an advertised algorithm → permitted_algorithms', () => {
    const f = { ...base(), algorithm: 'qaoa' }
    const caps = { algorithms: ['exact', 'qaoa'], kinds: [], objectives: [] }
    const { request } = buildOptimizationRequest(f, caps)
    expect(request!.permitted_algorithms).toEqual(['qaoa'])
  })
  it('always pins external spend to 0 even with a runtime/memory budget', () => {
    const f = { ...base(), runtimeMsText: '5000', memoryMbText: '256' }
    const { request } = buildOptimizationRequest(f)
    expect(request!.budgets!.external_spend_usd).toBe(0)
    expect(request!.budgets!.runtime_ms).toBe(5000)
    expect(request!.budgets!.memory_bytes).toBe(256 * 1024 * 1024)
  })
})

describe('algorithmOptions', () => {
  it('always offers auto first and surfaces qaoa_gradient when qaoa exists', () => {
    const opts = algorithmOptions({ algorithms: ['exact', 'qaoa'], kinds: [], objectives: [] })
    expect(opts[0]).toBe('auto')
    expect(opts).toContain('qaoa_gradient')
  })
  it('degrades gracefully with no capabilities', () => {
    expect(algorithmOptions(null)).toEqual(['auto'])
  })
})
