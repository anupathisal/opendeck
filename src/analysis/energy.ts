import type { BandWaveform } from './bands'

/**
 * Loudness envelope from the three-band waveform (0..1 per bucket). The
 * bands are scaled per track, so this measures how busy a track is relative
 * to its own peaks, not its absolute volume.
 */
export function envelope(b: BandWaveform): Float32Array {
  const n = Math.min(b.low.length, b.mid.length, b.high.length)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = 0.5 * b.low[i] + 0.3 * b.mid[i] + 0.2 * b.high[i]
  return out
}

/** Overall energy 0..1: the mean envelope over the middle 80 % of the track. */
export function trackEnergy(b: BandWaveform): number {
  const env = envelope(b)
  const from = Math.floor(env.length * 0.1)
  const to = Math.max(from + 1, Math.floor(env.length * 0.9))
  let s = 0
  for (let i = from; i < to && i < env.length; i++) s += env[i]
  return Math.min(1, Math.max(0, s / Math.max(1, to - from)))
}

const SILENT = 0.04

/** First time (s) the track is audible. */
export function audibleStart(b: BandWaveform | null): number {
  if (!b) return 0
  const env = envelope(b)
  for (let i = 0; i < env.length; i++) if (env[i] > SILENT) return i / b.rate
  return 0
}

/** Last time (s) the track is audible. */
export function audibleEnd(b: BandWaveform | null, duration: number): number {
  if (!b) return duration
  const env = envelope(b)
  for (let i = env.length - 1; i >= 0; i--) if (env[i] > SILENT) return Math.min(duration, (i + 1) / b.rate)
  return duration
}

/** Mean envelope for each span of `seconds` starting at `from` (e.g. one value per bar). */
export function spanEnergy(b: BandWaveform, from: number, seconds: number, count: number): number[] {
  const env = envelope(b)
  const out: number[] = []
  for (let k = 0; k < count; k++) {
    const a = Math.max(0, Math.floor((from + k * seconds) * b.rate))
    const z = Math.min(env.length, Math.floor((from + (k + 1) * seconds) * b.rate))
    let s = 0
    for (let i = a; i < z; i++) s += env[i]
    out.push(z > a ? s / (z - a) : 0)
  }
  return out
}
