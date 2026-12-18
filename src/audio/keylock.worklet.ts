/**
 * Key-lock playback processor (AudioWorklet). It mirrors the parts of
 * AudioBufferSourceNode the deck uses: start(when, offset), stop(when),
 * playbackRate.setValueAtTime / linearRampToValueAtTime, and looping, but
 * plays with WSOLA so tempo changes keep the pitch. During a rate ramp (the
 * brake) it resamples instead, so the pitch drops like a real turntable.
 *
 * The track position advances by exactly `rate` input samples per output
 * sample, the same formula the deck uses on the main thread.
 */
import { FRAME, HOP, Wsola } from './wsola'

declare const sampleRate: number
declare const currentFrame: number
declare function registerProcessor(name: string, ctor: unknown): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

type Msg =
  | { t: 'buffer'; chans: Float32Array[] }
  | { t: 'start'; id: number; at: number; offset: number; rate: number }
  | { t: 'stop'; id: number; at: number }
  | { t: 'rate'; id: number; at: number; value: number }
  | { t: 'ramp'; id: number; at: number; value: number }
  | { t: 'cancel'; id: number; at: number }
  | { t: 'loop'; id: number; on: boolean; start: number; end: number }
  | { t: 'ping'; n: number }

interface Timed { frame: number; seq: number; msg: Msg }

const XFADE = 256

class KeyLockProcessor extends AudioWorkletProcessor {
  private chans: Float32Array[] = []
  private mono = new Float32Array(0)
  private len = 0
  private queue: Timed[] = []
  private seq = 0
  private id = -1
  private playing = false
  private pos = 0
  private rate = 1
  private lastSet = { frame: 0, value: 1 }
  private ramp: { from: number; fromFrame: number; to: number; toFrame: number } | null = null
  private loop = { on: false, start: 0, end: 0 }
  private pendingLoops = new Map<number, { on: boolean; start: number; end: number }>()
  private wsola = new Wsola(2)
  private fifo = HOP
  private resampling = false
  private xfade = 0

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<Msg>) => this.receive(e.data)
  }

  private receive(m: Msg): void {
    switch (m.t) {
      case 'buffer': {
        this.chans = m.chans.length === 1 ? [m.chans[0], m.chans[0]] : m.chans.slice(0, 2)
        this.len = this.chans[0]?.length ?? 0
        this.mono = new Float32Array(this.len)
        for (let i = 0; i < this.len; i++) this.mono[i] = 0.5 * (this.chans[0][i] + this.chans[1][i])
        this.playing = false
        this.queue = []
        return
      }
      case 'loop':
      {
        const l = { on: m.on, start: m.start * sampleRate, end: m.end * sampleRate }
        if (m.id === this.id) this.loop = l
        else this.pendingLoops.set(m.id, l)
        return
      }
      case 'ping':
        this.port.postMessage({ t: 'pong', n: m.n })
        return
      case 'cancel': {
        const f = Math.round(m.at * sampleRate)
        this.queue = this.queue.filter((q) => !((q.msg.t === 'rate' || q.msg.t === 'ramp') && q.frame >= f))
        if (m.id === this.id) this.ramp = null
        return
      }
      default: {
        const f = Math.round(m.at * sampleRate)
        this.queue.push({ frame: m.t === 'ramp' ? this.lastSetFrameFor(f) : f, seq: this.seq++, msg: m })
        this.queue.sort((a, b) => a.frame - b.frame || a.seq - b.seq)
      }
    }
  }

  /** A ramp starts from the most recent scheduled setValueAtTime. */
  private lastSetFrameFor(end: number): number {
    let start = this.lastSet.frame
    for (const q of this.queue) if (q.msg.t === 'rate' && q.frame <= end) start = Math.max(start, q.frame)
    return start
  }

  private apply(m: Msg, frame: number): void {
    switch (m.t) {
      case 'start':
        this.id = m.id
        this.loop = this.pendingLoops.get(m.id) ?? { on: false, start: 0, end: 0 }
        for (const k of this.pendingLoops.keys()) if (k <= m.id) this.pendingLoops.delete(k)
        this.playing = true
        this.pos = m.offset * sampleRate
        this.rate = m.rate
        this.lastSet = { frame, value: m.rate }
        this.ramp = null
        this.resampling = false
        this.xfade = 0
        this.prime()
        return
      case 'stop':
        if (m.id === this.id && this.playing) this.end()
        return
      case 'rate':
        if (m.id !== this.id) return
        this.rate = m.value
        this.lastSet = { frame, value: m.value }
        return
      case 'ramp':
        if (m.id !== this.id) return
        this.ramp = { from: this.lastSet.value, fromFrame: this.lastSet.frame, to: m.value, toFrame: Math.round(m.at * sampleRate) }
        if (!this.resampling) { this.resampling = true; this.xfade = XFADE }
        return
    }
  }

  private end(): void {
    this.playing = false
    this.port.postMessage({ t: 'ended', id: this.id })
  }

  private read = (ch: number, i: number): number => {
    const j = this.wrapIndex(i)
    return j >= 0 && j < this.len ? this.chans[ch][j] : 0
  }

  private readMono = (i: number): number => {
    const j = this.wrapIndex(i)
    return j >= 0 && j < this.len ? this.mono[j] : 0
  }

  private wrapIndex(i: number): number {
    const l = this.loop
    if (l.on && i >= l.end) {
      const s = Math.floor(l.start)
      const n = Math.max(1, Math.round(l.end - l.start))
      return s + ((i - s) % n)
    }
    return i
  }

  /** Fills the overlap so playback starts at full level. */
  private prime(): void {
    this.wsola.reset()
    for (let k = -(FRAME / HOP - 1); k <= 0; k++) {
      this.wsola.grain(this.pos + this.rate * (k * HOP + FRAME / 2), this.rate, this.read, this.readMono)
    }
    this.fifo = 0
  }

  private stretched(ch: number): number {
    return this.wsola.out[ch][this.fifo]
  }

  private resampled(ch: number): number {
    const i = Math.floor(this.pos)
    const f = this.pos - i
    return this.read(ch, i) * (1 - f) + this.read(ch, i + 1) * f
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]
    const n = out[0].length
    for (let i = 0; i < n; i++) {
      const frame = currentFrame + i
      while (this.queue.length && this.queue[0].frame <= frame) this.apply(this.queue.shift()!.msg, frame)
      if (!this.playing || this.len === 0) {
        for (const o of out) o[i] = 0
        continue
      }
      let r = this.rate
      if (this.ramp && frame >= this.ramp.fromFrame) {
        const { from, fromFrame, to, toFrame } = this.ramp
        r = frame >= toFrame ? to : from + ((to - from) * (frame - fromFrame)) / Math.max(1, toFrame - fromFrame)
        this.rate = r
      }

      const needWsola = !this.resampling || this.xfade > 0
      if (needWsola && this.fifo >= HOP) {
        this.wsola.grain(this.pos + r * (FRAME / 2), Math.max(r, 1e-3), this.read, this.readMono)
        this.fifo = 0
      }
      for (let c = 0; c < out.length; c++) {
        const ch = Math.min(c, 1)
        if (!this.resampling) out[c][i] = this.stretched(ch)
        else if (this.xfade > 0) {
          const g = 1 - this.xfade / XFADE
          out[c][i] = this.stretched(ch) * (1 - g) + this.resampled(ch) * g
        } else out[c][i] = this.resampled(ch)
      }
      if (needWsola) this.fifo++
      if (this.xfade > 0) this.xfade--

      this.pos += r
      const l = this.loop
      if (l.on && this.pos >= l.end && l.end > l.start) this.pos -= l.end - l.start
      if (!l.on && this.pos >= this.len) this.end()
    }
    return true
  }
}

registerProcessor('opendeck-keylock', KeyLockProcessor)
