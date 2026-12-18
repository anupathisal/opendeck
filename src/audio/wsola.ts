/**
 * WSOLA (waveform-similarity overlap-add) time stretcher used for key lock:
 * the playback speed changes while the pitch stays the same.
 *
 * Grains of FRAME samples are taken from the input around a nominal position
 * that the caller advances exactly by the playback rate. Each grain may shift
 * up to SEEK samples to the place where it best continues the previous grain,
 * then is Hann-windowed and overlap-added every HOP samples. Because the
 * nominal position is supplied fresh for each grain, the shifts never add up:
 * the track position does not drift, so beat-synced decks stay in time.
 */
export const FRAME = 2048
export const HOP = 512
export const SEEK = 384
const OVERLAP = FRAME - HOP

/** Reads input sample `i` (an integer index) of a channel; out of range reads 0. */
export type ChannelReader = (ch: number, i: number) => number
/** Reads the mono mix used for similarity matching. */
export type MonoReader = (i: number) => number

const WINDOW = (() => {
  const w = new Float32Array(FRAME)
  // Periodic Hann at 75 % overlap sums to exactly 2.
  for (let n = 0; n < FRAME; n++) w[n] = 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / FRAME))
  return w
})()

export class Wsola {
  readonly channels: number
  /** Output samples ready to emit (HOP per grain). */
  readonly out: Float32Array[]
  private readonly acc: Float32Array[]
  private prevStart: number | null = null

  constructor(channels: number) {
    this.channels = channels
    this.acc = Array.from({ length: channels }, () => new Float32Array(FRAME))
    this.out = Array.from({ length: channels }, () => new Float32Array(HOP))
  }

  reset(): void {
    for (const a of this.acc) a.fill(0)
    this.prevStart = null
  }

  /**
   * Adds the grain whose centre should sit at input position `center` (in
   * samples, may be fractional) and fills `out` with the next HOP samples.
   * Returns the input start index that was used.
   */
  grain(center: number, rate: number, read: ChannelReader, mono: MonoReader): number {
    const nominal = Math.round(center - FRAME / 2)
    let start = nominal
    if (this.prevStart !== null && Math.abs(rate - 1) > 1e-6) start = this.bestStart(nominal, this.prevStart + HOP, mono)
    this.prevStart = start

    for (let c = 0; c < this.channels; c++) {
      const a = this.acc[c]
      for (let n = 0; n < FRAME; n++) a[n] += WINDOW[n] * read(c, start + n)
      const o = this.out[c]
      o.set(a.subarray(0, HOP))
      a.copyWithin(0, HOP)
      a.fill(0, OVERLAP)
    }
    return start
  }

  /** Finds the start near `nominal` whose opening best matches the natural continuation. */
  private bestStart(nominal: number, natural: number, mono: MonoReader): number {
    const score = (start: number, step: number): number => {
      let xy = 0
      let yy = 1e-9
      for (let j = 0; j < OVERLAP; j += step) {
        const y = mono(start + j)
        xy += mono(natural + j) * y
        yy += y * y
      }
      return xy / Math.sqrt(yy)
    }
    let best = nominal
    let bestScore = -Infinity
    for (let d = -SEEK; d <= SEEK; d += 8) {
      const s = score(nominal + d, 8)
      if (s > bestScore) { bestScore = s; best = nominal + d }
    }
    const coarse = best
    bestScore = -Infinity
    for (let d = -7; d <= 7; d++) {
      const s = score(coarse + d, 2)
      if (s > bestScore) { bestScore = s; best = coarse + d }
    }
    return best
  }
}
