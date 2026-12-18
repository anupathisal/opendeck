/** Minimal stand-in for BaseAudioContext, enough to test transport logic in Node. */
export class FakeParam {
  value = 1
  setValueAtTime(v: number) { this.value = v; return this }
  setTargetAtTime(v: number) { this.value = v; return this }
  linearRampToValueAtTime() { return this }
  cancelScheduledValues() { return this }
}
export class FakeNode {
  connect() { return this }
  disconnect() {}
}
export class FakeGain extends FakeNode { gain = new FakeParam() }
export class FakeSource extends FakeNode {
  buffer: unknown = null
  playbackRate = new FakeParam()
  onended: (() => void) | null = null
  started: { when: number; offset: number } | null = null
  stopped = false
  loop = false
  loopStart = 0
  loopEnd = 0
  start(when: number, offset: number) { this.started = { when, offset } }
  stop() { this.stopped = true }
}
export class FakeContext {
  currentTime = 0
  sources: FakeSource[] = []
  createGain() { return new FakeGain() }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s }
  decodeAudioData: (b: ArrayBuffer) => Promise<unknown> = async () => ({ duration: 1, length: 44100 })
}
export const fakeBuffer = (duration: number) => ({ duration, length: Math.round(duration * 44100), numberOfChannels: 1 }) as unknown as AudioBuffer
