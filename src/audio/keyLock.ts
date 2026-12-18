/**
 * Main-thread side of key lock. KeyLockHost owns one AudioWorkletNode per deck
 * (holding a copy of the track) and hands out KeyLockSource objects that act
 * like one-shot AudioBufferSourceNodes, so DeckPlayer can use either.
 */
import workletUrl from './keylock.worklet.ts?worker&url'

const modules = new WeakMap<BaseAudioContext, Promise<void>>()

export function supportsKeyLock(ctx: BaseAudioContext): boolean {
  return typeof AudioWorkletNode !== 'undefined' && !!ctx.audioWorklet
}

export function loadKeyLock(ctx: BaseAudioContext): Promise<void> {
  let p = modules.get(ctx)
  if (!p) {
    p = ctx.audioWorklet.addModule(workletUrl)
    modules.set(ctx, p)
  }
  return p
}

/** The subset of AudioParam the deck uses for playback rate. */
class RateParam {
  value = 1
  private readonly src: KeyLockSource
  constructor(src: KeyLockSource) {
    this.src = src
  }
  setValueAtTime(value: number, at: number): this {
    this.value = value
    this.src.post({ t: 'rate', at, value })
    return this
  }
  linearRampToValueAtTime(value: number, at: number): this {
    this.src.post({ t: 'ramp', at, value })
    return this
  }
  cancelScheduledValues(at: number): this {
    this.src.post({ t: 'cancel', at })
    return this
  }
}

export class KeyLockSource {
  buffer: AudioBuffer | null = null
  onended: ((ev: Event) => unknown) | null = null
  readonly playbackRate: RateParam
  private readonly host: KeyLockHost
  readonly id: number
  private started = false
  private _loop = false
  private _loopStart = 0
  private _loopEnd = 0

  constructor(host: KeyLockHost, id: number) {
    this.host = host
    this.id = id
    this.playbackRate = new RateParam(this)
  }

  post(m: Record<string, unknown>): void {
    this.host.port.postMessage({ ...m, id: this.id })
  }

  get loop(): boolean { return this._loop }
  set loop(v: boolean) { this._loop = v; this.sendLoop() }
  get loopStart(): number { return this._loopStart }
  set loopStart(v: number) { this._loopStart = v; this.sendLoop() }
  get loopEnd(): number { return this._loopEnd }
  set loopEnd(v: number) { this._loopEnd = v; this.sendLoop() }

  private sendLoop(): void {
    this.post({ t: 'loop', on: this._loop && this._loopEnd > this._loopStart, start: this._loopStart, end: this._loopEnd })
  }

  connect(): void {
    /* the host node is already connected to the deck output */
  }
  disconnect(): void {
    /* nothing to disconnect per source */
  }

  start(when = 0, offset = 0): void {
    if (this.started) throw new Error('KeyLockSource can only start once')
    this.started = true
    this.post({ t: 'start', at: when, offset, rate: this.playbackRate.value })
  }

  stop(when = 0): void {
    this.post({ t: 'stop', at: when })
  }
}

export class KeyLockHost {
  readonly node: AudioWorkletNode
  private readonly sources = new Map<number, KeyLockSource>()
  private readonly pongs = new Map<number, () => void>()
  private seq = 1
  private pingSeq = 1
  private loaded: AudioBuffer | null = null

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.node = new AudioWorkletNode(ctx, 'opendeck-keylock', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] })
    this.node.connect(output)
    this.node.port.onmessage = (e: MessageEvent<{ t: string; id?: number; n?: number }>) => {
      const m = e.data
      if (m.t === 'ended' && m.id !== undefined) {
        const s = this.sources.get(m.id)
        this.sources.delete(m.id)
        s?.onended?.(new Event('ended'))
      } else if (m.t === 'pong' && m.n !== undefined) {
        this.pongs.get(m.n)?.()
        this.pongs.delete(m.n)
      }
    }
  }

  get port(): MessagePort {
    return this.node.port
  }

  /** Sends a copy of the track to the processor (once per track). */
  setBuffer(buffer: AudioBuffer): void {
    if (this.loaded === buffer) return
    this.loaded = buffer
    const chans: Float32Array[] = []
    for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) chans.push(buffer.getChannelData(c).slice())
    this.node.port.postMessage({ t: 'buffer', chans }, chans.map((c) => c.buffer))
  }

  createSource(): KeyLockSource {
    const s = new KeyLockSource(this, this.seq++)
    this.sources.clear() // a deck plays one source at a time
    this.sources.set(s.id, s)
    return s
  }

  /** Resolves once the processor has handled every message sent so far. */
  flush(): Promise<void> {
    const n = this.pingSeq++
    return new Promise((resolve) => {
      this.pongs.set(n, resolve)
      this.node.port.postMessage({ t: 'ping', n })
    })
  }
}
