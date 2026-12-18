/** Min/max peaks per bucket, mixed down to mono. Used for the overview waveform. */
export interface Peaks {
  min: Float32Array
  max: Float32Array
}

export function computePeaks(channels: Float32Array[], buckets: number): Peaks {
  const n = Math.max(1, Math.floor(buckets))
  const min = new Float32Array(n)
  const max = new Float32Array(n)
  const length = channels[0]?.length ?? 0
  if (length === 0) return { min, max }
  const per = length / n
  for (let b = 0; b < n; b++) {
    const start = Math.floor(b * per)
    const end = Math.max(start + 1, Math.floor((b + 1) * per))
    let lo = 1, hi = -1
    for (let i = start; i < end && i < length; i++) {
      let v = 0
      for (const ch of channels) v += ch[i]
      v /= channels.length
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    min[b] = lo > hi ? 0 : lo
    max[b] = lo > hi ? 0 : hi
  }
  return { min, max }
}

export function peaksFromBuffer(buffer: AudioBuffer, buckets: number): Peaks {
  const chans: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c))
  return computePeaks(chans, buckets)
}
