/**
 * Per-deck effect unit: echo (tempo-synced delay with feedback), reverb
 * (convolution with a generated impulse) and a filter effect (resonant
 * low-pass swept by a tempo-synced LFO). One effect is selected at a time.
 */
export type FxType = 'echo' | 'reverb' | 'filter'

export interface FxSettings {
  type: FxType
  on: boolean
  /** Wet amount 0..1. */
  mix: number
  /** Effect-specific 0..1: echo feedback, reverb size, filter resonance. */
  param: number
  /** Echo time or filter LFO period, in beats. */
  beats: number
}

export const DEFAULT_FX: FxSettings = { type: 'echo', on: false, mix: 0.5, param: 0.45, beats: 0.75 }
export const FX_BEAT_CHOICES = [0.25, 0.5, 0.75, 1, 2, 4]
const FALLBACK_BPM = 120

/** Deterministic pseudo-random noise so renders are repeatable in tests. */
function noise(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return (s / 4294967296) * 2 - 1
  }
}

export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.round(seconds * ctx.sampleRate))
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    const r = noise(7 + c)
    for (let i = 0; i < len; i++) d[i] = r() * Math.pow(1 - i / len, 2.5) * 0.5
  }
  return buf
}

export class FxUnit {
  readonly input: GainNode
  readonly output: GainNode
  private readonly ctx: BaseAudioContext
  private readonly dry: GainNode
  private readonly echoSend: GainNode
  private readonly delay: DelayNode
  private readonly feedback: GainNode
  private readonly echoWet: GainNode
  private readonly revSend: GainNode
  private readonly convolver: ConvolverNode
  private readonly revWet: GainNode
  private readonly sweep: BiquadFilterNode
  private readonly lfo: OscillatorNode
  private readonly lfoDepth: GainNode
  private readonly sweepWet: GainNode
  private settings: FxSettings = { ...DEFAULT_FX }
  private bpm = FALLBACK_BPM
  private impulseSeconds = 0

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.dry = ctx.createGain()
    this.input.connect(this.dry).connect(this.output)

    this.echoSend = ctx.createGain()
    this.delay = ctx.createDelay(8)
    this.feedback = ctx.createGain()
    this.echoWet = ctx.createGain()
    this.input.connect(this.echoSend).connect(this.delay)
    this.delay.connect(this.feedback).connect(this.delay)
    this.delay.connect(this.echoWet).connect(this.output)

    this.revSend = ctx.createGain()
    this.convolver = ctx.createConvolver()
    this.revWet = ctx.createGain()
    this.input.connect(this.revSend).connect(this.convolver).connect(this.revWet).connect(this.output)

    this.sweep = ctx.createBiquadFilter()
    this.sweep.type = 'lowpass'
    this.sweep.frequency.value = 900
    this.lfo = ctx.createOscillator()
    this.lfo.type = 'sine'
    this.lfoDepth = ctx.createGain()
    this.lfoDepth.gain.value = 750
    this.lfo.connect(this.lfoDepth).connect(this.sweep.frequency)
    this.lfo.start()
    this.sweepWet = ctx.createGain()
    this.input.connect(this.sweep).connect(this.sweepWet).connect(this.output)

    for (const g of [this.echoSend, this.echoWet, this.revSend, this.revWet, this.sweepWet]) g.gain.value = 0
    this.apply()
  }

  get current(): FxSettings {
    return { ...this.settings }
  }

  /** Tempo the echo and LFO follow: the deck's track BPM times its playback rate. */
  setTempo(bpm: number): void {
    this.bpm = bpm > 0 ? bpm : FALLBACK_BPM
    this.applyTiming()
  }

  set(patch: Partial<FxSettings>): void {
    this.settings = { ...this.settings, ...patch }
    this.apply()
  }

  private applyTiming(): void {
    const beat = 60 / this.bpm
    this.delay.delayTime.value = Math.min(8, Math.max(0.01, this.settings.beats * beat))
    this.lfo.frequency.value = 1 / Math.max(0.05, this.settings.beats * beat)
  }

  private apply(): void {
    const s = this.settings
    const mix = Math.min(1, Math.max(0, s.mix))
    const p = Math.min(1, Math.max(0, s.param))
    this.applyTiming()

    // Echo: cutting only the send lets the repeats ring out naturally.
    this.feedback.gain.value = p * 0.9
    this.echoSend.gain.value = s.on && s.type === 'echo' ? 1 : 0
    this.echoWet.gain.value = s.type === 'echo' ? mix : 0

    // Reverb: size sets the impulse length (0.4 to 4.4 s).
    if (s.type === 'reverb') {
      const seconds = Math.round((0.4 + p * 4) * 10) / 10
      if (seconds !== this.impulseSeconds) {
        this.convolver.buffer = makeImpulse(this.ctx, seconds)
        this.impulseSeconds = seconds
      }
    }
    this.revSend.gain.value = s.on && s.type === 'reverb' ? 1 : 0
    this.revWet.gain.value = s.type === 'reverb' ? mix : 0

    // Filter: an insert effect, so it crossfades dry and wet.
    const filterOn = s.on && s.type === 'filter'
    this.sweep.Q.value = 0.7 + p * 14
    this.sweepWet.gain.value = filterOn ? mix : 0
    this.dry.gain.value = filterOn ? 1 - mix : 1
  }
}
