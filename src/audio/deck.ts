/**
 * One deck's transport: plays a decoded AudioBuffer with sample-accurate
 * start offsets, a variable playback rate, native sample-accurate loops,
 * pitch bend and a brake (rate ramp to zero). Works with a real-time
 * AudioContext or an OfflineAudioContext (used by the audio-output tests).
 */
export type DeckStopReason = 'end' | 'brake'
export type DeckStopListener = (reason: DeckStopReason) => void

export interface LoopRegion {
  start: number
  end: number
  active: boolean
}

interface BrakeState {
  ctxStart: number
  duration: number
  startRate: number
}

export const MIN_LOOP_SECONDS = 0.01

/** What the deck needs from a playback source: an AudioBufferSourceNode or a key-lock source. */
export interface DeckSource {
  buffer: AudioBuffer | null
  loop: boolean
  loopStart: number
  loopEnd: number
  onended: ((ev: Event) => unknown) | null
  readonly playbackRate: {
    value: number
    setValueAtTime(value: number, at: number): unknown
    linearRampToValueAtTime(value: number, at: number): unknown
    cancelScheduledValues(at: number): unknown
  }
  connect(node: AudioNode): unknown
  disconnect(): void
  start(when?: number, offset?: number): void
  stop(when?: number): void
}

/** Creates key-lock sources; supplied by keyLock.ts so tests and old browsers can do without it. */
export interface KeyLockProvider {
  setBuffer(buffer: AudioBuffer): void
  createSource(): DeckSource
}

export class DeckPlayer {
  readonly ctx: BaseAudioContext
  readonly output: GainNode
  buffer: AudioBuffer | null = null
  cuePoint = 0

  private source: DeckSource | null = null
  private keyLockHost: KeyLockProvider | null = null
  private keyLockOn = false
  private anchorCtxTime = 0
  private anchorOffset = 0
  private baseRate = 1
  private bendAmount = 0
  private _playing = false
  private _loop: LoopRegion | null = null
  private braking: BrakeState | null = null
  private stopListeners = new Set<DeckStopListener>()

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.output = ctx.createGain()
  }

  get playing(): boolean {
    return this._playing
  }

  get isBraking(): boolean {
    return this.braking !== null
  }

  get duration(): number {
    return this.buffer?.duration ?? 0
  }

  /** Effective playback rate (tempo x pitch bend). */
  get rate(): number {
    return this.baseRate * (1 + this.bendAmount)
  }

  get loop(): LoopRegion | null {
    return this._loop ? { ...this._loop } : null
  }

  /** Current playhead in seconds of track time. */
  get position(): number {
    return this.positionAt(this.ctx.currentTime)
  }

  /**
   * Playhead at a given context time. Use one time for several decks: the audio
   * clock moves in steps of the device's buffer (often several milliseconds), and
   * it can step between two reads of `position`.
   */
  positionAt(ctxTime: number): number {
    if (!this._playing) return this.anchorOffset
    const dt = Math.max(0, ctxTime - this.anchorCtxTime)
    let raw: number
    if (this.braking) {
      // Linear rate ramp from startRate to 0: distance = r0 * (t - t^2 / 2T).
      const T = this.braking.duration
      const t = Math.min(dt, T)
      raw = this.anchorOffset + this.braking.startRate * (t - (t * t) / (2 * T))
    } else {
      raw = this.anchorOffset + dt * this.rate
    }
    return Math.min(this.wrap(raw), this.duration)
  }

  onStop(fn: DeckStopListener): () => void {
    this.stopListeners.add(fn)
    return () => this.stopListeners.delete(fn)
  }

  load(buffer: AudioBuffer): void {
    this.stopSource()
    this.buffer = buffer
    if (this.keyLockOn) this.keyLockHost?.setBuffer(buffer)
    this.reset()
  }

  eject(): void {
    this.stopSource()
    this.buffer = null
    this.reset()
  }

  private reset(): void {
    this._playing = false
    this.braking = null
    this.anchorOffset = 0
    this.cuePoint = 0
    this._loop = null
    this.bendAmount = 0
  }

  /** Starts playback from the current position. `when` is a context time (default now). */
  play(when?: number): void {
    if (!this.buffer || this._playing) return
    if (this.anchorOffset >= this.duration) this.anchorOffset = 0
    const startAt = Math.max(when ?? this.ctx.currentTime, this.ctx.currentTime)
    const src = this.makeSource()
    src.buffer = this.buffer
    src.playbackRate.value = this.rate
    this.applyLoopTo(src)
    src.connect(this.output)
    src.onended = () => {
      if (this.source !== src) return
      const braked = this.braking !== null
      const pos = braked ? this.position : this.duration
      this.source = null
      this._playing = false
      this.braking = null
      this.anchorOffset = pos
      this.stopListeners.forEach((fn) => fn(braked ? 'brake' : 'end'))
    }
    src.start(startAt, this.anchorOffset)
    this.source = src
    this.anchorCtxTime = startAt
    this._playing = true
  }

  pause(): void {
    if (!this._playing) return
    this.anchorOffset = this.position
    this.stopSource()
    this._playing = false
    this.braking = null
  }

  /** Stops and returns to the start of the track. */
  stop(): void {
    this.pause()
    this.anchorOffset = 0
  }

  togglePlay(): void {
    if (this._playing) this.pause()
    else this.play()
  }

  seek(seconds: number): void {
    const t = Math.min(Math.max(0, seconds), this.duration)
    // Jumping out of an active loop releases it (the points are kept for reloop).
    if (this._loop?.active && (t < this._loop.start || t >= this._loop.end)) this._loop.active = false
    const wasPlaying = this._playing && !this.braking
    if (this._playing) {
      this.stopSource()
      this._playing = false
      this.braking = null
    }
    this.anchorOffset = t
    if (wasPlaying) this.play()
  }

  /**
   * Classic cue button: while playing, jump back to the cue point and pause;
   * while paused, set the cue point to the current position.
   */
  cue(): void {
    if (this._playing) {
      this.pause()
      this.anchorOffset = this.cuePoint
    } else {
      this.cuePoint = this.anchorOffset
    }
  }

  /** Tempo: base playback rate (1 = original speed). */
  setRate(rate: number): void {
    this.beforeRateChange()
    this.baseRate = Math.min(4, Math.max(0.05, rate))
    this.applyRate()
  }

  /** Temporary pitch bend, e.g. 0.04 = 4 % faster. 0 releases it. */
  setBend(amount: number): void {
    this.beforeRateChange()
    this.bendAmount = Math.min(0.5, Math.max(-0.5, amount))
    this.applyRate()
  }

  /** Re-anchor at the old rate so the position stays continuous across a rate change. */
  private beforeRateChange(): void {
    if (this._playing && !this.braking) this.reanchor()
  }

  private applyRate(): void {
    if (this.braking) return
    if (this._playing) {
      this.source?.playbackRate.cancelScheduledValues(this.ctx.currentTime)
      this.source?.playbackRate.setValueAtTime(this.rate, this.ctx.currentTime)
    }
  }

  /** Slows the deck to a stop over `seconds` like a turntable losing power. */
  brake(seconds = 1): void {
    if (!this._playing || this.braking || !this.source) return
    this.reanchor()
    const now = this.ctx.currentTime
    const T = Math.max(0.05, seconds)
    const p = this.source.playbackRate
    p.cancelScheduledValues(now)
    p.setValueAtTime(this.rate, now)
    p.linearRampToValueAtTime(0, now + T)
    this.braking = { ctxStart: now, duration: T, startRate: this.rate }
    this.source.stop(now + T)
  }

  /** Sets and activates a loop. Start and end are track times in seconds. */
  setLoop(start: number, end: number): void {
    if (!this.buffer) return
    const s = Math.max(0, Math.min(start, this.duration))
    const e = Math.max(0, Math.min(end, this.duration))
    if (e - s < MIN_LOOP_SECONDS) return
    if (this._playing) this.reanchor()
    this._loop = { start: s, end: e, active: true }
    if (this.anchorOffset >= e || this.anchorOffset < s) {
      // Loop set elsewhere (e.g. from a saved loop): jump into it.
      this.seekKeepingLoop(s)
      return
    }
    if (this.source) this.applyLoopTo(this.source)
  }

  /** Leaves the loop; playback carries on from where it is. */
  exitLoop(): void {
    if (!this._loop?.active) return
    if (this._playing) this.reanchor()
    this._loop.active = false
    if (this.source) this.source.loop = false
  }

  /** Re-activates the last loop and jumps to its start. */
  reloop(): void {
    if (!this._loop) return
    this._loop.active = true
    this.seekKeepingLoop(this._loop.start)
  }

  clearLoop(): void {
    this.exitLoop()
    this._loop = null
  }

  private seekKeepingLoop(t: number): void {
    const wasPlaying = this._playing && !this.braking
    if (this._playing) {
      this.stopSource()
      this._playing = false
      this.braking = null
    }
    this.anchorOffset = t
    if (wasPlaying) this.play()
  }

  get keyLock(): boolean {
    return this.keyLockOn
  }

  /**
   * Key lock: tempo changes keep the original pitch. Needs a provider (the
   * AudioWorklet host); switching while playing continues from the same spot.
   */
  setKeyLock(on: boolean, provider?: KeyLockProvider): void {
    if (provider) this.keyLockHost = provider
    const next = on && !!this.keyLockHost
    if (next === this.keyLockOn) return
    this.keyLockOn = next
    if (next && this.buffer) this.keyLockHost!.setBuffer(this.buffer)
    if (this._playing && !this.braking) {
      this.reanchor()
      this.stopSource()
      this._playing = false
      this.play()
    }
  }

  private makeSource(): DeckSource {
    if (this.keyLockOn && this.keyLockHost) return this.keyLockHost.createSource()
    return this.ctx.createBufferSource()
  }

  private applyLoopTo(src: DeckSource): void {
    const l = this._loop
    if (l?.active && this.anchorOffset < l.end) {
      src.loopStart = l.start
      src.loopEnd = l.end
      src.loop = true
    } else {
      src.loop = false
    }
  }

  private wrap(raw: number): number {
    const l = this._loop
    if (!l?.active || this.anchorOffset >= l.end || raw < l.end) return raw
    const len = l.end - l.start
    return l.start + ((raw - l.start) % len)
  }

  private reanchor(): void {
    const now = this.ctx.currentTime
    // Scheduled to start later (Automix): the start time and offset still hold, so a
    // rate change before then must not move the anchor, or the position would run ahead.
    if (this._playing && now < this.anchorCtxTime) return
    this.anchorOffset = this.position
    this.anchorCtxTime = now
  }

  private stopSource(): void {
    const src = this.source
    this.source = null
    if (src) {
      src.onended = null
      try {
        src.stop()
      } catch {
        /* already stopped */
      }
      src.disconnect()
    }
  }
}
