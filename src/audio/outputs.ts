/**
 * Audio output routing for real-time use: choosing the master output device
 * and sending a separate headphone (cue) mix to a second device.
 *
 * Browser support (checked at runtime, never assumed):
 * - Master device choice needs AudioContext.setSinkId (Chromium 110+).
 * - Headphone output needs HTMLMediaElement.setSinkId (Chromium, Firefox 116+).
 * - iOS Safari supports neither; the cue mix cannot be split there.
 */
import type { AudioEngine } from './engine'

export interface OutputDevice {
  id: string
  label: string
}

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> }
type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }

export function supportsMasterDevice(ctx: BaseAudioContext): boolean {
  return typeof (ctx as SinkContext).setSinkId === 'function'
}

export function supportsHeadphoneOutput(): boolean {
  return typeof window !== 'undefined' && typeof (HTMLAudioElement.prototype as SinkAudio).setSinkId === 'function'
}

/** Lists output devices. Labels may be blank until the browser grants device access. */
export async function listOutputDevices(): Promise<OutputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const all = await navigator.mediaDevices.enumerateDevices()
  return all
    .filter((d) => d.kind === 'audiooutput')
    .map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' ? 'System default' : `Output ${i + 1}`) }))
}

/**
 * Chromium only reveals output device names after a media permission. We ask
 * for the microphone purely to unlock the names and stop the stream at once:
 * nothing is recorded.
 */
export async function unlockDeviceLabels(): Promise<boolean> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true })
    s.getTracks().forEach((t) => t.stop())
    return true
  } catch {
    return false
  }
}

export async function setMasterDevice(engine: AudioEngine, deviceId: string): Promise<void> {
  const ctx = engine.ctx as SinkContext
  if (!ctx.setSinkId) throw new Error('This browser cannot choose an output device.')
  await ctx.setSinkId(deviceId === 'default' ? '' : deviceId)
}

/** Headphone mix: cue bus and master blended by `mix` (0 = cue only, 1 = master only). */
export class HeadphoneOutput {
  private readonly cueGain: GainNode
  private readonly masterGain: GainNode
  private readonly volume: GainNode
  private readonly dest: MediaStreamAudioDestinationNode
  private readonly el: SinkAudio

  constructor(engine: AudioEngine) {
    const ctx = engine.ctx as AudioContext
    this.cueGain = ctx.createGain()
    this.masterGain = ctx.createGain()
    this.volume = ctx.createGain()
    this.dest = ctx.createMediaStreamDestination()
    engine.cueBus.connect(this.cueGain).connect(this.volume)
    engine.master.connect(this.masterGain).connect(this.volume)
    this.volume.connect(this.dest)
    this.el = new Audio() as SinkAudio
    this.el.srcObject = this.dest.stream
    this.setMix(0.2)
  }

  async start(deviceId: string): Promise<void> {
    if (!this.el.setSinkId) throw new Error('This browser cannot send audio to a second output.')
    await this.el.setSinkId(deviceId === 'default' ? '' : deviceId)
    await this.el.play()
  }

  stop(): void {
    this.el.pause()
  }

  setMix(mix: number): void {
    const m = Math.min(1, Math.max(0, mix))
    this.cueGain.gain.value = Math.cos((m * Math.PI) / 2)
    this.masterGain.gain.value = Math.sin((m * Math.PI) / 2)
  }

  setVolume(v: number): void {
    this.volume.gain.value = Math.min(1.5, Math.max(0, v))
  }
}

let headphones: HeadphoneOutput | null = null

export function getHeadphones(engine: AudioEngine): HeadphoneOutput {
  if (!headphones) headphones = new HeadphoneOutput(engine)
  return headphones
}

export function peekHeadphones(): HeadphoneOutput | null {
  return headphones
}
