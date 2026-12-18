import { fft, hann } from './fft'

export interface TempoOptions {
  minBpm?: number
  maxBpm?: number
}

export interface TempoResult {
  bpm: number
  /** Time in seconds of the first beat of the grid (0 <= firstBeat < 60/bpm). */
  firstBeat: number
  /** 0..1, how strongly the track's onsets line up with the grid. */
  confidence: number
}

const FRAME = 1024
const HOP = 256

/**
 * Onset-strength envelope: positive spectral flux on a log-magnitude
 * spectrum, summed over bins. One value per HOP samples.
 */
export function onsetEnvelope(mono: Float32Array, sampleRate: number): { env: Float32Array; low: Float32Array; hopSeconds: number } {
  const frames = Math.max(0, Math.floor((mono.length - FRAME) / HOP) + 1)
  const env = new Float32Array(frames)
  const lowEnv = new Float32Array(frames)
  const lowBin = Math.max(2, Math.floor((200 / sampleRate) * FRAME))
  const win = hann(FRAME)
  const re = new Float32Array(FRAME)
  const im = new Float32Array(FRAME)
  const half = FRAME / 2
  // Ignore content above ~11 kHz: mostly noise for beat purposes.
  const maxBin = Math.min(half, Math.floor((11000 / sampleRate) * FRAME))
  let prev = new Float32Array(half)
  let cur = new Float32Array(half)
  for (let f = 0; f < frames; f++) {
    const off = f * HOP
    for (let i = 0; i < FRAME; i++) { re[i] = mono[off + i] * win[i]; im[i] = 0 }
    fft(re, im)
    let flux = 0, lowFlux = 0
    for (let k = 1; k < maxBin; k++) {
      const mag = Math.log1p(100 * Math.hypot(re[k], im[k]))
      cur[k] = mag
      const d = mag - prev[k]
      if (d > 0) {
        flux += d
        if (k <= lowBin) lowFlux += d
      }
    }
    // Frame 0 has no previous frame to compare with, so its flux is meaningless.
    env[f] = f === 0 ? 0 : flux
    lowEnv[f] = f === 0 ? 0 : lowFlux
    const t = prev; prev = cur; cur = t
  }
  return { env: detrend(env), low: detrend(lowEnv), hopSeconds: HOP / sampleRate }
}

/** Removes the slowly-varying part so loudness changes don't count as onsets. */
function detrend(env: Float32Array): Float32Array {
  const frames = env.length
  const out = new Float32Array(frames)
  const w = 16
  let acc = 0
  for (let i = 0; i < frames; i++) {
    acc += env[i]
    if (i >= 2 * w + 1) acc -= env[i - 2 * w - 1]
    const lo = Math.max(0, i - 2 * w), cnt = i - lo + 1
    const centre = i - w
    if (centre >= 0) out[centre] = Math.max(0, env[centre] - acc / cnt)
  }
  return out
}

/** Weighted circular mean of onset phases near `phase`, for sub-bin precision. */
function refinePhase(env: Float32Array, hopSeconds: number, period: number, phase: number, width = 0.08): number {
  let sw = 0, sd = 0
  for (let i = 0; i < env.length; i++) {
    const e = env[i]
    if (e <= 0) continue
    let d = ((i * hopSeconds) / period - phase) % 1
    if (d < -0.5) d += 1
    if (d > 0.5) d -= 1
    if (Math.abs(d) < width) {
      const w = e * e // emphasise the sharp attack frames
      sw += w
      sd += w * d
    }
  }
  return sw > 0 ? (((phase + sd / sw) % 1) + 1) % 1 : phase
}

/** Onset energy within +/- `width` of a phase (0..1) of the period. */
function energyAtPhase(env: Float32Array, hopSeconds: number, period: number, phase: number, width = 0.06): number {
  let s = 0
  for (let i = 0; i < env.length; i++) {
    const e = env[i]
    if (e <= 0) continue
    let d = ((i * hopSeconds) / period - phase) % 1
    if (d < 0) d += 1
    if (d < width || d > 1 - width) s += e
  }
  return s
}

/** Score of a candidate period: how peaked the onset phase histogram is. */
function phaseScore(env: Float32Array, hopSeconds: number, period: number, bins: number, hist: Float64Array): { score: number; phase: number } {
  hist.fill(0)
  for (let i = 0; i < env.length; i++) {
    const e = env[i]
    if (e <= 0) continue
    const t = i * hopSeconds
    const ph = (t / period) % 1
    const x = ph * bins
    const b0 = Math.floor(x) % bins
    const frac = x - Math.floor(x)
    hist[b0] += e * (1 - frac)
    hist[(b0 + 1) % bins] += e * frac
  }
  let best = 0, bi = 0, total = 0
  for (let b = 0; b < bins; b++) {
    total += hist[b]
    if (hist[b] > best) { best = hist[b]; bi = b }
  }
  // Refine the peak position with a parabola through its neighbours.
  const l = hist[(bi - 1 + bins) % bins], r = hist[(bi + 1) % bins]
  const denom = l - 2 * best + r
  const delta = denom !== 0 ? (0.5 * (l - r)) / denom : 0
  const phase = (((bi + delta) / bins) % 1 + 1) % 1
  return { score: total > 0 ? (best * bins) / total : 0, phase }
}

/** Estimates tempo and beat phase from mono audio. */
export function detectTempo(mono: Float32Array, sampleRate: number, opts: TempoOptions = {}): TempoResult {
  const minBpm = opts.minBpm ?? 70
  const maxBpm = opts.maxBpm ?? 180
  const { env, low, hopSeconds } = onsetEnvelope(mono, sampleRate)
  if (env.length < 64) return { bpm: 0, firstBeat: 0, confidence: 0 }

  // 1. Coarse: autocorrelation of the envelope over the allowed lag range.
  const minLag = Math.floor(60 / maxBpm / hopSeconds)
  const maxLag = Math.ceil(60 / minBpm / hopSeconds) * 2
  const ac = new Float64Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag]
    ac[lag] = s / (env.length - lag)
  }
  const candidates: { bpm: number; score: number }[] = []
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    if (ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1]) {
      const bpm = 60 / (lag * hopSeconds)
      // Fold into range; sub-harmonics count towards the same tempo.
      let b = bpm
      while (b < minBpm) b *= 2
      while (b >= maxBpm) b /= 2
      candidates.push({ bpm: b, score: ac[lag] })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const top = candidates.slice(0, 6).map((c) => c.bpm)
  if (top.length === 0) return { bpm: 0, firstBeat: 0, confidence: 0 }

  // 2. Fine: phase-histogram sharpness over the whole track, which smears for wrong periods.
  const bins = 48
  const hist = new Float64Array(bins)
  let best = { bpm: top[0], score: -1, phase: 0 }
  const search = (centre: number, span: number, step: number) => {
    for (let bpm = centre - span; bpm <= centre + span + 1e-9; bpm += step) {
      if (bpm < minBpm || bpm >= maxBpm) continue
      const r = phaseScore(env, hopSeconds, 60 / bpm, bins, hist)
      if (r.score > best.score) best = { bpm, score: r.score, phase: r.phase }
    }
  }
  for (const c of top) search(c, c * 0.025, 0.05)
  const coarse = best.bpm
  search(coarse, 0.06, 0.005)

  const period = 60 / best.bpm
  // Beats usually carry the low end (kick, bass). If the strongest phase is the
  // off-beat (hats), the low-band onsets sit half a beat away: move the grid there.
  let phase = best.phase
  const onBeat = energyAtPhase(low, hopSeconds, period, phase)
  const offBeat = energyAtPhase(low, hopSeconds, period, (phase + 0.5) % 1)
  if (offBeat > onBeat * 1.5) phase = (phase + 0.5) % 1
  phase = refinePhase(env, hopSeconds, period, phase)
  // An onset shows up in the flux once it is well inside the analysis window.
  // Measured on click tracks: about 0.9 of a frame after the frame starts.
  const latency = (0.9 * FRAME) / sampleRate - hopSeconds / 2 + 0.0035
  let firstBeat = phase * period + latency
  firstBeat = ((firstBeat % period) + period) % period
  // Calibrated on synthetic audio: white noise scores ~1.6, a clean drum loop 9+.
  const confidence = Math.max(0, Math.min(1, (best.score - 1.6) / 4))
  return { bpm: Math.round(best.bpm * 100) / 100, firstBeat, confidence }
}

/** Mixes channels to mono. */
export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const n = channels[0].length
  const out = new Float32Array(n)
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i]
  for (let i = 0; i < n; i++) out[i] /= channels.length
  return out
}
