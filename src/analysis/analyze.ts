import { bandWaveform, type BandWaveform } from './bands'
import { estimateKey, type KeyResult } from './key'
import { detectTempo, toMono, type TempoResult } from './tempo'

/** Bump when analysis output changes, so cached results on devices are recomputed. */
export const ANALYSIS_VERSION = 2

export interface TrackAnalysis {
  version: number
  duration: number
  tempo: TempoResult
  key: KeyResult | null
  bands: BandWaveform
}

/** Full analysis of decoded audio. Pure and synchronous: run it in a worker. */
export function analyzeChannels(channels: Float32Array[], sampleRate: number): TrackAnalysis {
  const mono = toMono(channels)
  const tempo = detectTempo(mono, sampleRate)
  const key = estimateKey(mono, sampleRate)
  const bands = bandWaveform(mono, sampleRate)
  return { version: ANALYSIS_VERSION, duration: mono.length / sampleRate, tempo, key, bands }
}
