/** Per-bucket RMS in three bands, for the colour waveform. Values 0..1. */
export interface BandWaveform {
  /** Buckets per second of audio. */
  rate: number
  low: Float32Array
  mid: Float32Array
  high: Float32Array
}

export const BAND_RATE = 120

function onePoleCoeff(hz: number, sampleRate: number): number {
  return 1 - Math.exp((-2 * Math.PI * hz) / sampleRate)
}

export function bandWaveform(mono: Float32Array, sampleRate: number, rate = BAND_RATE): BandWaveform {
  const per = sampleRate / rate
  const n = Math.ceil(mono.length / per)
  const low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n)
  // Independent 12 dB/octave filters per band (two cascaded one-pole stages each),
  // so a bass note does not leak into the high band and vice versa.
  const lp = (hz: number) => { const a = onePoleCoeff(hz, sampleRate); let y1 = 0, y2 = 0; return (x: number) => { y1 += a * (x - y1); y2 += a * (y1 - y2); return y2 } }
  const hp = (hz: number) => {
    const rc = 1 / (2 * Math.PI * hz), dt = 1 / sampleRate, al = rc / (rc + dt)
    let x1 = 0, y1 = 0, x2 = 0, y2 = 0
    return (x: number) => { const a = al * (y1 + x - x1); x1 = x; y1 = a; const b = al * (y2 + a - x2); x2 = a; y2 = b; return b }
  }
  const lowF = lp(250), highF = hp(2500), midHp = hp(250), midLp = lp(2500)
  let sl = 0, sm = 0, sh = 0, count = 0, b = 0, next = per
  for (let i = 0; i < mono.length; i++) {
    const x = mono[i]
    const lo = lowF(x), hi = highF(x), mi = midLp(midHp(x))
    sl += lo * lo; sm += mi * mi; sh += hi * hi; count++
    if (i + 1 >= next || i === mono.length - 1) {
      low[b] = Math.sqrt(sl / count); mid[b] = Math.sqrt(sm / count); high[b] = Math.sqrt(sh / count)
      sl = sm = sh = 0; count = 0; b++; next += per
    }
  }
  // One shared scale (the loudest band's 99th percentile) keeps the bands in proportion;
  // a square-root curve then lifts quiet detail without flattening the peaks.
  const p99 = (arr: Float32Array) => Float32Array.from(arr).sort()[Math.floor(arr.length * 0.99)] || 0
  const scale = Math.max(p99(low), p99(mid), p99(high)) || 1
  for (const arr of [low, mid, high]) {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.sqrt(Math.min(1, arr[i] / scale))
  }
  return { rate, low, mid, high }
}
