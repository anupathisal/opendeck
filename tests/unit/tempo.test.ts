import { describe, expect, it } from 'vitest'
import { detectTempo } from '../../src/analysis/tempo'
import { clickTrack, drumLoop, rng, SR } from './synth'

// Phase error between a detected first beat and the true one, folded into one period.
function phaseError(detected: number, truth: number, bpm: number): number {
  const p = 60 / bpm
  let d = (detected - truth) % p
  if (d > p / 2) d -= p
  if (d < -p / 2) d += p
  return Math.abs(d)
}

describe('detectTempo on drum loops', () => {
  it.each([90, 120, 128, 140, 174, 100.5, 123.45])('%s BPM: within 0.5 BPM and first beat within 10 ms', (bpm) => {
    for (const offset of [0, 0.137]) {
      const r = detectTempo(drumLoop(bpm, 30, offset, bpm), SR)
      expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.5)
      expect(phaseError(r.firstBeat, offset, bpm)).toBeLessThan(0.01)
      expect(r.confidence).toBeGreaterThan(0.5)
    }
  })

  it('locks to the kick, not the off-beat hi-hat', () => {
    const r = detectTempo(drumLoop(124, 20, 0.05), SR)
    expect(phaseError(r.firstBeat, 0.05, 124)).toBeLessThan(0.01)
  })

  it('still finds the tempo under heavy noise', () => {
    const d = drumLoop(124, 20, 0.2)
    const r0 = rng(9)
    for (let i = 0; i < d.length; i++) d[i] += (r0() * 2 - 1) * 0.3
    const r = detectTempo(d, SR)
    expect(Math.abs(r.bpm - 124)).toBeLessThan(0.5)
    expect(phaseError(r.firstBeat, 0.2, 124)).toBeLessThan(0.01)
  })
})

describe('detectTempo on click tracks', () => {
  it.each([90, 120, 140, 174])('%s BPM', (bpm) => {
    const r = detectTempo(clickTrack(bpm, 30, 0.3), SR)
    expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.5)
    expect(phaseError(r.firstBeat, 0.3, bpm)).toBeLessThan(0.01)
  })
})

describe('detectTempo edge cases', () => {
  it('reports low confidence for noise', () => {
    const r0 = rng(5)
    const noise = new Float32Array(SR * 20).map(() => r0() * 2 - 1)
    expect(detectTempo(noise, SR).confidence).toBeLessThan(0.2)
  })
  it('returns 0 BPM for silence or very short audio', () => {
    expect(detectTempo(new Float32Array(SR * 5), SR).bpm).toBe(0)
    expect(detectTempo(new Float32Array(1000), SR).bpm).toBe(0)
  })
  it('respects a custom BPM range', () => {
    const r = detectTempo(drumLoop(87, 20), SR, { minBpm: 140, maxBpm: 200 })
    expect(Math.abs(r.bpm - 174)).toBeLessThan(0.5)
  })
})
