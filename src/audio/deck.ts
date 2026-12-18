/**
 * One deck's transport: plays a decoded AudioBuffer with sample-accurate
 * start offsets and a variable playback rate. Works with a real-time
 * AudioContext or an OfflineAudioContext (used by the audio-output tests).
 */
export type DeckEndListener = () => void

export class DeckPlayer {
  readonly ctx: BaseAudioContext
  readonly output: GainNode
  buffer: AudioBuffer | null = null
  cuePoint = 0

  private source: AudioBufferSourceNode | null = null
  private anchorCtxTime = 0
  private anchorOffset = 0
  private _rate = 1
  private _playing = false
  private endListeners = new Set<DeckEndListener>()

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
    this.output = ctx.createGain()
  }

  get playing(): boolean {
    return this._playing
  }

  get duration(): number {
    return this.buffer?.duration ?? 0
  }

  get rate(): number {
    return this._rate
  }

  /** Current playhead in seconds of track time. */
  get position(): number {
    if (!this._playing) return this.anchorOffset
    const p = this.anchorOffset + (this.ctx.currentTime - this.anchorCtxTime) * this._rate
    return Math.min(p, this.duration)
  }

  onEnded(fn: DeckEndListener): () => void {
    this.endListeners.add(fn)
    return () => this.endListeners.delete(fn)
  }

  load(buffer: AudioBuffer): void {
    this.stopSource()
    this.buffer = buffer
    this._playing = false
    this.anchorOffset = 0
    this.cuePoint = 0
  }

  eject(): void {
    this.stopSource()
    this.buffer = null
    this._playing = false
    this.anchorOffset = 0
    this.cuePoint = 0
  }

  /** Starts playback from the current position. `when` is a context time (default now). */
  play(when?: number): void {
    if (!this.buffer || this._playing) return
    if (this.anchorOffset >= this.duration) this.anchorOffset = 0
    const startAt = Math.max(when ?? this.ctx.currentTime, this.ctx.currentTime)
    const src = this.ctx.createBufferSource()
    src.buffer = this.buffer
    src.playbackRate.value = this._rate
    src.connect(this.output)
    src.onended = () => {
      if (this.source !== src) return
      // Natural end of track.
      this.source = null
      this._playing = false
      this.anchorOffset = this.duration
      this.endListeners.forEach((fn) => fn())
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
    const wasPlaying = this._playing
    if (wasPlaying) {
      this.stopSource()
      this._playing = false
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

  setRate(rate: number): void {
    const r = Math.min(4, Math.max(0.05, rate))
    if (this._playing) {
      // Re-anchor so the position stays continuous across the rate change.
      this.anchorOffset = this.position
      this.anchorCtxTime = this.ctx.currentTime
      this.source?.playbackRate.setValueAtTime(r, this.ctx.currentTime)
    }
    this._rate = r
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
