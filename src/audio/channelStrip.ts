import { dbToGain } from './crossfader'
import { mapFilterKnob } from './filterMap'
import { FxUnit } from './fx'

export const EQ_MIN_DB = -40 // "kill"
export const EQ_MAX_DB = 6
export const TRIM_MIN_DB = -12
export const TRIM_MAX_DB = 12

/**
 * input -> trim -> low shelf -> mid peak -> high shelf -> fx -> (filter | dry) -> fader -> xfade -> output
 *                                                                  \-> cue send (pre-fader)
 */
export class ChannelStrip {
  readonly input: GainNode
  readonly output: GainNode
  readonly cueSend: GainNode
  private readonly trim: GainNode
  private readonly low: BiquadFilterNode
  private readonly mid: BiquadFilterNode
  private readonly high: BiquadFilterNode
  private readonly filter: BiquadFilterNode
  private readonly filterWet: GainNode
  private readonly filterDry: GainNode
  private readonly fader: GainNode
  private readonly xfade: GainNode
  private readonly ctx: BaseAudioContext
  readonly fx: FxUnit

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.input = ctx.createGain()
    this.trim = ctx.createGain()
    this.low = ctx.createBiquadFilter()
    this.low.type = 'lowshelf'
    this.low.frequency.value = 220
    this.mid = ctx.createBiquadFilter()
    this.mid.type = 'peaking'
    this.mid.frequency.value = 1000
    this.mid.Q.value = 0.7
    this.high = ctx.createBiquadFilter()
    this.high.type = 'highshelf'
    this.high.frequency.value = 4000
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = 20000
    this.filter.Q.value = 0.9
    // When the filter knob is centred the signal takes the dry path, untouched.
    this.filterWet = ctx.createGain()
    this.filterWet.gain.value = 0
    this.filterDry = ctx.createGain()
    this.filterDry.gain.value = 1
    this.fader = ctx.createGain()
    this.xfade = ctx.createGain()
    this.output = ctx.createGain()
    this.cueSend = ctx.createGain()
    this.cueSend.gain.value = 0

    this.input.connect(this.trim)
    this.trim.connect(this.low)
    this.low.connect(this.mid)
    this.mid.connect(this.high)
    this.fx = new FxUnit(ctx)
    this.high.connect(this.fx.input)
    this.fx.output.connect(this.filter)
    this.filter.connect(this.filterWet)
    this.fx.output.connect(this.filterDry)
    this.filterWet.connect(this.fader)
    this.filterDry.connect(this.fader)
    this.fader.connect(this.xfade)
    this.xfade.connect(this.output)
    this.filterWet.connect(this.cueSend)
    this.filterDry.connect(this.cueSend)
  }

  private set(param: AudioParam, value: number): void {
    // Short ramp avoids zipper noise on real-time changes.
    const t = this.ctx.currentTime
    param.cancelScheduledValues(t)
    param.setTargetAtTime(value, t, 0.008)
  }

  /** Immediate (no ramp). Used before rendering in tests and on load. */
  private setNow(param: AudioParam, value: number): void {
    param.cancelScheduledValues(0)
    param.value = value
  }

  setTrimDb(db: number, immediate = false): void {
    const v = dbToGain(Math.min(TRIM_MAX_DB, Math.max(TRIM_MIN_DB, db)))
    if (immediate) this.setNow(this.trim.gain, v)
    else this.set(this.trim.gain, v)
  }

  setEq(band: 'low' | 'mid' | 'high', db: number, immediate = false): void {
    const node = band === 'low' ? this.low : band === 'mid' ? this.mid : this.high
    const v = Math.min(EQ_MAX_DB, Math.max(EQ_MIN_DB, db))
    if (immediate) this.setNow(node.gain, v)
    else this.set(node.gain, v)
  }

  setFilter(knob: number): void {
    const s = mapFilterKnob(knob)
    if (s.type === 'off') {
      this.filterWet.gain.value = 0
      this.filterDry.gain.value = 1
      return
    }
    this.filter.type = s.type
    this.filter.frequency.value = s.frequency
    this.filterWet.gain.value = 1
    this.filterDry.gain.value = 0
  }

  setFader(gain: number, immediate = false): void {
    const v = Math.min(1, Math.max(0, gain))
    if (immediate) this.setNow(this.fader.gain, v)
    else this.set(this.fader.gain, v)
  }

  setCrossfadeGain(gain: number, immediate = false): void {
    if (immediate) this.setNow(this.xfade.gain, gain)
    else this.set(this.xfade.gain, gain)
  }

  /** Automates the crossfade gain along `values` from `start` for `duration` seconds (Automix). */
  automateCrossfadeGain(values: Float32Array, start: number, duration: number): void {
    const p = this.xfade.gain
    p.cancelScheduledValues(start)
    p.setValueAtTime(values[0], start)
    p.setValueCurveAtTime(values, start, duration)
  }

  /** Schedules an EQ band to move to `db` at context time `at`, over `ramp` seconds (Automix bass swap). */
  scheduleEq(band: 'low' | 'mid' | 'high', db: number, at: number, ramp = 0.05): void {
    const node = band === 'low' ? this.low : band === 'mid' ? this.mid : this.high
    const v = Math.min(EQ_MAX_DB, Math.max(EQ_MIN_DB, db))
    const p = node.gain
    p.cancelScheduledValues(at)
    p.setValueAtTime(p.value, at)
    p.linearRampToValueAtTime(v, at + Math.max(0.001, ramp))
  }

  setCue(on: boolean): void {
    this.setNow(this.cueSend.gain, on ? 1 : 0)
  }
}
