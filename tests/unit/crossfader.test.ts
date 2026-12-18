import { describe, expect, it } from 'vitest'
import { crossfaderGains, dbToGain, gainToDb } from '../../src/audio/crossfader'

describe('crossfaderGains', () => {
  it.each(['smooth', 'linear', 'sharp'] as const)('%s: ends fully silence the other deck', (curve) => {
    expect(crossfaderGains(0, curve)).toEqual({ a: 1, b: 0 })
    expect(crossfaderGains(1, curve)).toEqual({ a: 0, b: 1 })
  })
  it('smooth curve keeps constant power across the whole travel', () => {
    for (let x = 0; x <= 1; x += 0.05) {
      const { a, b } = crossfaderGains(x, 'smooth')
      expect(a * a + b * b).toBeCloseTo(1, 6)
    }
  })
  it('smooth curve is -3 dB per deck in the centre', () => {
    const { a, b } = crossfaderGains(0.5, 'smooth')
    expect(gainToDb(a)).toBeCloseTo(-3.01, 1)
    expect(gainToDb(b)).toBeCloseTo(-3.01, 1)
  })
  it('linear curve is 0.5 per deck in the centre', () => {
    expect(crossfaderGains(0.5, 'linear')).toEqual({ a: 0.5, b: 0.5 })
  })
  it('sharp curve keeps both decks at full level through the middle', () => {
    expect(crossfaderGains(0.5, 'sharp')).toEqual({ a: 1, b: 1 })
    expect(crossfaderGains(0.03, 'sharp').b).toBeCloseTo(0.5)
  })
  it('gains are monotonic: A falls and B rises', () => {
    let prev = crossfaderGains(0)
    for (let x = 0.01; x <= 1; x += 0.01) {
      const g = crossfaderGains(x)
      expect(g.a).toBeLessThanOrEqual(prev.a + 1e-12)
      expect(g.b).toBeGreaterThanOrEqual(prev.b - 1e-12)
      prev = g
    }
  })
  it('clamps out-of-range and invalid positions', () => {
    expect(crossfaderGains(-3)).toEqual({ a: 1, b: 0 })
    expect(crossfaderGains(7)).toEqual({ a: 0, b: 1 })
    expect(crossfaderGains(NaN).a).toBeCloseTo(Math.SQRT1_2)
  })
})

describe('dB conversions', () => {
  it('round-trips', () => {
    expect(dbToGain(0)).toBe(1)
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3)
    expect(gainToDb(dbToGain(-20))).toBeCloseTo(-20)
    expect(gainToDb(0)).toBe(-Infinity)
  })
})
