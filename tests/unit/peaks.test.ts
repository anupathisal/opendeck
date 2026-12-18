import { describe, expect, it } from 'vitest'
import { computePeaks } from '../../src/audio/peaks'

describe('computePeaks', () => {
  it('finds min and max per bucket and mixes channels to mono', () => {
    const l = new Float32Array([0, 1, 0, -1, 0.5, 0.5, 0, 0])
    const r = new Float32Array([0, 1, 0, -1, -0.5, -0.5, 0, 0])
    const p = computePeaks([l, r], 4)
    expect(Array.from(p.max)).toEqual([1, 0, 0, 0])
    expect(Array.from(p.min)).toEqual([0, -1, 0, 0])
  })
  it('handles empty input', () => {
    const p = computePeaks([new Float32Array(0)], 10)
    expect(p.max.length).toBe(10)
    expect(p.max.every((v) => v === 0)).toBe(true)
  })
})
