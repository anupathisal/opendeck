/**
 * Automix transition planning. Pure: given the outgoing and incoming tracks,
 * decide where the mix starts in each and how long it lasts.
 *
 * - basic: an equal-power crossfade of N seconds into the incoming track's
 *   first sound, ending where the outgoing track goes quiet.
 * - beatmatched: the incoming track is tempo-matched and started on a beat,
 *   the mix starts on a bar of the outgoing track, and the bass is swapped
 *   half-way so the two kick drums never clash.
 * - intelligent: beatmatched, plus the mix-out point is the outgoing track's
 *   outro (where its energy drops, on a 4-bar phrase), the length follows the
 *   incoming track's intro, and afterwards the tempo glides back to the new
 *   track's own BPM.
 */
import type { BandWaveform } from '../analysis/bands'
import { audibleEnd, audibleStart, spanEnergy } from '../analysis/energy'

export type AutomixMode = 'basic' | 'beatmatched' | 'intelligent'
export const AUTOMIX_MODES: AutomixMode[] = ['basic', 'beatmatched', 'intelligent']

export interface MixTrack {
  duration: number
  bpm: number // 0 = unknown
  firstBeat: number
  bands: BandWaveform | null
}

export interface MixSettings {
  mode: AutomixMode
  /** Crossfade length for basic mode, in seconds. */
  seconds: number
  /** Mix length for beatmatched mode, in bars of 4 beats. */
  bars: number
}

export interface TransitionPlan {
  /** Mode actually used (beat modes fall back to basic without a BPM). */
  mode: AutomixMode
  /** Outgoing track time where the mix starts and where the outgoing deck is fully out. */
  outStart: number
  outEnd: number
  /** Incoming track time to start playing from. */
  inStart: number
  /** Mix length in beats (0 for basic). */
  beats: number
  bassSwap: boolean
  /** Match the incoming tempo to the outgoing one before starting. */
  matchTempo: boolean
  /** After the mix, glide the new track back to its own tempo over this many beats (0 = stay). */
  glideBeats: number
  /** Why the plan is what it is, for the UI. */
  note: string
}

export const DEFAULT_MIX: MixSettings = { mode: 'beatmatched', seconds: 8, bars: 16 }

const PHRASE = 16 // beats

/** Beat-mode length in beats, shortened (halved) until it fits a third of both tracks. */
function fitBeats(beats: number, beatSec: number, out: MixTrack, inc: MixTrack): number {
  let b = Math.max(4, Math.round(beats / 4) * 4)
  const limit = Math.min(out.duration, inc.duration) / 3
  while (b > 4 && b * beatSec > limit) b = Math.max(4, Math.round(b / 8) * 4)
  return b
}

/** First beat of `t` at or after time `from`. */
function beatAtOrAfter(t: MixTrack, from: number): number {
  const p = 60 / t.bpm
  const k = Math.ceil((from - t.firstBeat) / p - 1e-6)
  return t.firstBeat + Math.max(k, Math.ceil(-t.firstBeat / p)) * p
}

export function planTransition(out: MixTrack, inc: MixTrack, outRate: number, s: MixSettings): TransitionPlan {
  const end = audibleEnd(out.bands, out.duration)
  const inFrom = audibleStart(inc.bands)
  const beatModes = s.mode !== 'basic' && out.bpm > 0 && inc.bpm > 0

  if (!beatModes) {
    const len = Math.max(1, Math.min(s.seconds, out.duration / 3, inc.duration / 3)) * outRate
    return {
      mode: 'basic', outStart: Math.max(0, end - len), outEnd: end, inStart: inFrom, beats: 0,
      bassSwap: false, matchTempo: false, glideBeats: 0,
      note: s.mode === 'basic' ? `${(len / outRate).toFixed(0)} s crossfade` : 'No BPM on one track: plain crossfade',
    }
  }

  const beat = 60 / out.bpm
  let beats = fitBeats(s.bars * 4, beat, out, inc)
  const lastBarStart = (b: number, limit: number) => {
    const k = Math.floor((limit - b * beat - out.firstBeat) / beat / 4) * 4
    return out.firstBeat + k * beat
  }
  let outStart = lastBarStart(beats, end)
  let inStart = beatAtOrAfter(inc, inFrom)
  let glideBeats = 0
  let note = `${beats / 4} bars, beatmatched, bass swap`

  if (s.mode === 'intelligent' && out.bands && inc.bands) {
    // Outgoing outro: after the last 4-bar phrase that still has most of the track's energy.
    const phraseSec = PHRASE * beat
    const count = Math.floor((end - out.firstBeat) / phraseSec)
    const e = spanEnergy(out.bands, out.firstBeat, phraseSec, count)
    const sorted = [...e].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0
    let loud = -1
    for (let i = 0; i < e.length; i++) if (e[i] >= 0.7 * median) loud = i
    const outro = out.firstBeat + (loud + 1) * phraseSec

    // Incoming intro: phrases before its energy reaches most of its typical level.
    const inBeat = 60 / inc.bpm
    const inPhrase = PHRASE * inBeat
    const inCount = Math.max(1, Math.floor((inc.duration - inStart) / inPhrase))
    const ie = spanEnergy(inc.bands, inStart, inPhrase, inCount)
    const iSorted = [...ie].sort((a, b) => a - b)
    const iMedian = iSorted[Math.floor(iSorted.length / 2)] ?? 0
    let introPhrases = ie.findIndex((v) => v >= 0.7 * iMedian)
    if (introPhrases < 1) introPhrases = 1
    beats = fitBeats(Math.min(64, Math.max(16, introPhrases * PHRASE)), beat, out, inc)

    // Start the mix on the phrase where the outro begins, if the mix still fits before the end.
    const candidate = outro
    if (loud >= 0 && candidate + beats * beat <= end + 1e-6 && candidate >= out.duration / 3) {
      outStart = candidate
      note = `Mix out at the outro (${beats / 4} bars), bass swap, tempo glide`
    } else {
      outStart = lastBarStart(beats, end)
      note = `${beats / 4} bars into the intro, bass swap, tempo glide`
    }
    glideBeats = 32
  }

  outStart = Math.max(0, outStart)
  return {
    mode: s.mode, outStart, outEnd: outStart + beats * beat, inStart, beats,
    bassSwap: true, matchTempo: true, glideBeats, note,
  }
}
