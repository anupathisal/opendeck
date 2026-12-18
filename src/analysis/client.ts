import type { TrackAnalysis } from './analyze'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (r: TrackAnalysis) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; result?: TrackAnalysis; error?: string }>) => {
      const p = pending.get(e.data.id)
      if (!p) return
      pending.delete(e.data.id)
      if (e.data.result) p.resolve(e.data.result)
      else p.reject(new Error(e.data.error ?? 'Analysis failed'))
    }
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || 'Analysis worker crashed'))
      pending.clear()
      worker?.terminate()
      worker = null
    }
  }
  return worker
}

/** Analyses an AudioBuffer off the main thread. Copies channel data; the buffer stays usable. */
export function analyzeBuffer(buffer: AudioBuffer): Promise<TrackAnalysis> {
  const channels: Float32Array[] = []
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) channels.push(buffer.getChannelData(c).slice())
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ id, channels, sampleRate: buffer.sampleRate }, channels.map((c) => c.buffer))
  })
}
