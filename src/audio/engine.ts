import { ChannelStrip } from './channelStrip'
import { watchAudioContext } from './lifecycle'
import { crossfaderGains, type CrossfaderCurve } from './crossfader'
import { DeckPlayer } from './deck'

export type DeckId = 'A' | 'B'
export const DECK_IDS: DeckId[] = ['A', 'B']

/**
 * The Full DJ Mode audio graph. Two decks, two channel strips, crossfader,
 * master gain and a meter. It takes any BaseAudioContext, so the same graph
 * renders offline in tests.
 */
export class AudioEngine {
  readonly ctx: BaseAudioContext
  readonly decks: Record<DeckId, DeckPlayer>
  readonly channels: Record<DeckId, ChannelStrip>
  readonly master: GainNode
  readonly meter: AnalyserNode
  readonly cueBus: GainNode
  private xfadePos = 0.5
  private xfadeCurve: CrossfaderCurve = 'smooth'

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.master = ctx.createGain()
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 2048
    this.cueBus = ctx.createGain()
    this.master.connect(this.meter)
    this.master.connect(ctx.destination)

    const mk = (): [DeckPlayer, ChannelStrip] => {
      const deck = new DeckPlayer(ctx)
      const strip = new ChannelStrip(ctx)
      deck.output.connect(strip.input)
      strip.output.connect(this.master)
      strip.cueSend.connect(this.cueBus)
      return [deck, strip]
    }
    const [da, ca] = mk()
    const [db, cb] = mk()
    this.decks = { A: da, B: db }
    this.channels = { A: ca, B: cb }
    this.applyCrossfader(true)
  }

  get crossfader(): number {
    return this.xfadePos
  }

  setCrossfader(pos: number, immediate = false): void {
    this.xfadePos = Math.min(1, Math.max(0, pos))
    this.applyCrossfader(immediate)
  }

  setCrossfaderCurve(curve: CrossfaderCurve): void {
    this.xfadeCurve = curve
    this.applyCrossfader()
  }

  setMasterVolume(gain: number, immediate = false): void {
    const v = Math.min(1.5, Math.max(0, gain))
    if (immediate) {
      this.master.gain.cancelScheduledValues(0)
      this.master.gain.value = v
    } else {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.008)
    }
  }

  /** RMS level of the master output in dBFS (real-time contexts only). */
  readMasterDb(): number {
    const buf = new Float32Array(this.meter.fftSize)
    this.meter.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    const rms = Math.sqrt(sum / buf.length)
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity
  }

  /**
   * Moves the crossfader from `from` to `to` between context times `start`
   * and `start + duration`, sample-accurately, along the current curve.
   */
  automateCrossfader(from: number, to: number, start: number, duration: number, points = 129): void {
    const a = new Float32Array(points)
    const b = new Float32Array(points)
    for (let i = 0; i < points; i++) {
      const g = crossfaderGains(from + ((to - from) * i) / (points - 1), this.xfadeCurve)
      a[i] = g.a
      b[i] = g.b
    }
    this.channels.A.automateCrossfadeGain(a, start, duration)
    this.channels.B.automateCrossfadeGain(b, start, duration)
    this.xfadePos = Math.min(1, Math.max(0, to))
  }

  private applyCrossfader(immediate = false): void {
    const g = crossfaderGains(this.xfadePos, this.xfadeCurve)
    this.channels.A.setCrossfadeGain(g.a, immediate)
    this.channels.B.setCrossfadeGain(g.b, immediate)
  }
}

let shared: { engine: AudioEngine; ctx: AudioContext } | null = null

/** The app's single real-time engine. Must first be called from a user gesture (iOS). */
export async function getEngine(): Promise<AudioEngine> {
  if (!shared) {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    // iOS 17+: play through the silent switch like a music app.
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback'
      } catch {
        /* not supported */
      }
    }
    shared = { ctx, engine: new AudioEngine(ctx) }
    watchAudioContext(ctx)
    ;(window as unknown as { __opendeck?: unknown }).__opendeck = { engine: shared.engine }
  }
  if (shared.ctx.state !== 'running') await shared.ctx.resume()
  return shared.engine
}

export function peekEngine(): AudioEngine | null {
  return shared?.engine ?? null
}
