import { fft, hann } from './fft'

export const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

// Krumhansl-Kessler key profiles (probe-tone ratings).
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

export interface KeyResult {
  tonic: number // 0 = C
  mode: 'major' | 'minor'
  name: string // e.g. "A minor"
  camelot: string // e.g. "8A"
  confidence: number // 0..1; below MIN_KEY_CONFIDENCE the track has no clear key (drums, noise)
}

export const MIN_KEY_CONFIDENCE = 0.3

/** Camelot wheel code: major keys are "B", minor keys are "A". */
export function camelot(tonic: number, mode: 'major' | 'minor'): string {
  // C major = 8B, A minor = 8A; each fifth up adds 1.
  const base = mode === 'major' ? 0 : 9 // tonic of the 8-position key
  const fifths = ((((tonic - base) * 7) % 12) + 12) % 12
  const num = ((8 - 1 + fifths) % 12) + 1
  return `${num}${mode === 'major' ? 'B' : 'A'}`
}

/** Short display name, e.g. "Am", "F#". */
export function shortKeyName(tonic: number, mode: 'major' | 'minor'): string {
  return PITCH_NAMES[tonic] + (mode === 'minor' ? 'm' : '')
}

/** Camelot neighbours that usually mix well: same, +/-1, and relative major/minor. */
export function compatibleCamelot(code: string): string[] {
  const m = code.match(/^(\d{1,2})([AB])$/)
  if (!m) return []
  const n = Number(m[1]), l = m[2]
  const wrap = (x: number) => ((x - 1 + 12) % 12) + 1
  return [code, `${wrap(n + 1)}${l}`, `${wrap(n - 1)}${l}`, `${n}${l === 'A' ? 'B' : 'A'}`]
}

function pearson(a: number[], b: number[]): number {
  const n = a.length
  const ma = a.reduce((x, y) => x + y, 0) / n
  const mb = b.reduce((x, y) => x + y, 0) / n
  let num = 0, da = 0, db = 0
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb)
    da += (a[i] - ma) ** 2
    db += (b[i] - mb) ** 2
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0
}

/** Average chroma (12 pitch classes) over the track, from 65 Hz to 2.1 kHz. */
export function chromagram(mono: Float32Array, sampleRate: number): number[] {
  const N = 8192
  const hop = 4096
  const win = hann(N)
  const re = new Float32Array(N)
  const im = new Float32Array(N)
  const chroma = new Array(12).fill(0)
  const binHz = sampleRate / N
  const kMin = Math.ceil(65 / binHz)
  const kMax = Math.floor(2100 / binHz)
  const pc = new Int8Array(kMax + 1)
  for (let k = kMin; k <= kMax; k++) {
    const midi = 69 + 12 * Math.log2((k * binHz) / 440)
    pc[k] = ((Math.round(midi) % 12) + 12) % 12
  }
  const frameChroma = new Array(12)
  for (let off = 0; off + N <= mono.length; off += hop) {
    for (let i = 0; i < N; i++) { re[i] = mono[off + i] * win[i]; im[i] = 0 }
    fft(re, im)
    frameChroma.fill(0)
    for (let k = kMin; k <= kMax; k++) {
      // Keep only local spectral peaks, which are the tonal partials.
      const m = re[k] * re[k] + im[k] * im[k]
      const ml = re[k - 1] * re[k - 1] + im[k - 1] * im[k - 1]
      const mr = re[k + 1] * re[k + 1] + im[k + 1] * im[k + 1]
      if (m > ml && m >= mr) frameChroma[pc[k]] += Math.sqrt(m)
    }
    const sum = frameChroma.reduce((a: number, b: number) => a + b, 0)
    if (sum > 0) for (let c = 0; c < 12; c++) chroma[c] += frameChroma[c] / sum
  }
  return chroma
}

export function estimateKey(mono: Float32Array, sampleRate: number): KeyResult | null {
  const chroma = chromagram(mono, sampleRate)
  if (chroma.every((v) => v === 0)) return null
  const scores: { tonic: number; mode: 'major' | 'minor'; r: number }[] = []
  for (let t = 0; t < 12; t++) {
    const rot = (p: number[]) => p.map((_, i) => p[(i - t + 12) % 12])
    scores.push({ tonic: t, mode: 'major', r: pearson(chroma, rot(MAJOR)) })
    scores.push({ tonic: t, mode: 'minor', r: pearson(chroma, rot(MINOR)) })
  }
  // How uneven the pitch classes are: near 0 for noise and drums, high for tonal music.
  const mean = chroma.reduce((a, b) => a + b, 0) / 12
  const sd = Math.sqrt(chroma.reduce((a, b) => a + (b - mean) ** 2, 0) / 12)
  const tonality = mean > 0 ? sd / mean : 0
  scores.sort((a, b) => b.r - a.r)
  const best = scores[0]
  const margin = best.r - scores[1].r
  return {
    tonic: best.tonic,
    mode: best.mode,
    name: `${PITCH_NAMES[best.tonic]} ${best.mode}`,
    camelot: camelot(best.tonic, best.mode),
    confidence: Math.max(0, Math.min(1, best.r)) * Math.min(1, margin * 10) * Math.min(1, Math.max(0, (tonality - 0.15) / 0.35)),
  }
}
