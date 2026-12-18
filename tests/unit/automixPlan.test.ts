import { describe, expect, it } from 'vitest'
import { planTransition, type MixTrack } from '../../src/automix/plan'
import { BAND_RATE, type BandWaveform } from '../../src/analysis/bands'

/** Bands with a given loudness per second of audio. */
function bands(levels: (t: number) => number, seconds: number): BandWaveform {
  const n = Math.round(seconds * BAND_RATE)
  const low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n)
  for (let i = 0; i < n; i++) { const v = levels(i / BAND_RATE); low[i] = v; mid[i] = v; high[i] = v }
  return { rate: BAND_RATE, low, mid, high }
}

const beat = 60 / 128

describe('planTransition', () => {
  const out: MixTrack = { duration: 240, bpm: 128, firstBeat: 0.2, bands: bands((t) => (t < 236 ? 0.8 : 0), 240) }
  const inc: MixTrack = { duration: 200, bpm: 126, firstBeat: 0.35, bands: bands(() => 0.8, 200) }

  it('basic: crossfade of N seconds ending where the outgoing track goes quiet', () => {
    const p = planTransition(out, inc, 1, { mode: 'basic', seconds: 8, bars: 16 })
    expect(p.mode).toBe('basic')
    expect(p.outEnd).toBeCloseTo(236, 1)
    expect(p.outEnd - p.outStart).toBeCloseTo(8, 6)
    expect(p.bassSwap).toBe(false)
  })

  it('beatmatched: starts on a bar and lasts the chosen number of bars', () => {
    const p = planTransition(out, inc, 1, { mode: 'beatmatched', seconds: 8, bars: 16 })
    expect(p.beats).toBe(64)
    const beatsFromGrid = (p.outStart - 0.2) / beat
    expect(beatsFromGrid % 4).toBeCloseTo(0, 6)
    expect(p.outEnd).toBeLessThanOrEqual(236 + 1e-6)
    expect(p.outEnd - p.outStart).toBeCloseTo(64 * beat, 6)
    expect(p.inStart).toBeCloseTo(0.35, 6) // the incoming track's first beat
    expect(p.bassSwap).toBe(true)
    expect(p.matchTempo).toBe(true)
  })

  it('shortens the mix for short tracks', () => {
    const short: MixTrack = { ...inc, duration: 30, bands: bands(() => 0.8, 30) }
    const p = planTransition(out, short, 1, { mode: 'beatmatched', seconds: 8, bars: 32 })
    expect(p.beats * beat).toBeLessThanOrEqual(10 + 1e-6)
  })

  it('falls back to a crossfade without a BPM', () => {
    const p = planTransition(out, { ...inc, bpm: 0 }, 1, { mode: 'intelligent', seconds: 6, bars: 16 })
    expect(p.mode).toBe('basic')
    expect(p.note).toMatch(/No BPM/)
  })

  it('intelligent: mixes out where the energy drops into the outro', () => {
    // Loud until 200 s, then a quiet outro until 236 s.
    const withOutro: MixTrack = { ...out, bands: bands((t) => (t < 200 ? 0.8 : t < 236 ? 0.3 : 0), 240) }
    // Incoming: quiet 16-beat intro, then loud.
    const intro: MixTrack = { ...inc, bands: bands((t) => (t < 0.35 + 16 * (60 / 126) ? 0.3 : 0.8), 200) }
    const p = planTransition(withOutro, intro, 1, { mode: 'intelligent', seconds: 8, bars: 16 })
    const phrase = 16 * beat
    expect(Math.abs(p.outStart - 200)).toBeLessThan(phrase) // at the phrase where the outro begins
    expect(((p.outStart - 0.2) / beat) % 16).toBeCloseTo(0, 6)
    expect(p.glideBeats).toBe(32)
    expect(p.note).toMatch(/outro/)
  })
})
