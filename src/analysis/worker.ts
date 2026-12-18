/// <reference lib="webworker" />
import { analyzeChannels } from './analyze'

self.onmessage = (e: MessageEvent<{ id: number; channels: Float32Array[]; sampleRate: number }>) => {
  const { id, channels, sampleRate } = e.data
  try {
    const result = analyzeChannels(channels, sampleRate)
    ;(self as unknown as Worker).postMessage({ id, result }, [result.bands.low.buffer, result.bands.mid.buffer, result.bands.high.buffer])
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}
