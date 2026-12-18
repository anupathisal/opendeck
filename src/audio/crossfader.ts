export type CrossfaderCurve = 'smooth' | 'linear' | 'sharp'

/**
 * Gains for deck A and B at crossfader position x (0 = full A, 1 = full B).
 * smooth: constant power (no dip in loudness in the middle).
 * linear: straight lines (a 3 dB dip in the middle).
 * sharp:  both decks at full level until near the ends, for cutting and scratching.
 */
export function crossfaderGains(x: number, curve: CrossfaderCurve = 'smooth'): { a: number; b: number } {
  const p = Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0.5))
  switch (curve) {
    case 'linear':
      return { a: 1 - p, b: p }
    case 'sharp': {
      const edge = 0.06
      const a = p >= 1 ? 0 : p > 1 - edge ? (1 - p) / edge : 1
      const b = p <= 0 ? 0 : p < edge ? p / edge : 1
      return { a, b }
    }
    case 'smooth':
    default: {
      const a = p >= 1 ? 0 : Math.cos((p * Math.PI) / 2)
      const b = p <= 0 ? 0 : Math.sin((p * Math.PI) / 2)
      return { a, b }
    }
  }
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20)
}

export function gainToDb(gain: number): number {
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain)
}
