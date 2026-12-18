import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { decodeAudio, friendlyLoadError } from '../audio/decode'
import { getEngine, peekEngine, type AudioEngine, type DeckId } from '../audio/engine'
import type { CrossfaderCurve } from '../audio/crossfader'
import type { KeyLockProvider, LoopRegion } from '../audio/deck'
import { alignBeats, rangeFor, syncTempo } from '../audio/sync'
import { DEFAULT_FX, type FxSettings } from '../audio/fx'
import { beatAt, beatPeriod, timeOfBeat } from '../analysis/grid'
import { peaksFromBuffer, type Peaks } from '../audio/peaks'
import type { TrackAnalysis } from '../analysis/analyze'
import type { BandWaveform } from '../analysis/bands'
import { analyzeBuffer } from '../analysis/client'
import { anchorGridAt, nudgeGrid, rescaleGrid } from '../analysis/grid'
import { ANALYSIS_VERSION } from '../analysis/analyze'
import { MIN_KEY_CONFIDENCE, shortKeyName } from '../analysis/key'
import { trackIdFromBytes } from '../analysis/trackId'
import { clearEdits, getAnalysis, getEdits, patchEdits, putAnalysis } from '../storage/db'
import { setQueueContext, useLibrary } from './library'

export type DeckStatus = 'empty' | 'loading' | 'ready' | 'error'
export type AnalysisStatus = 'none' | 'analysing' | 'done' | 'failed'

export interface DeckState {
  status: DeckStatus
  trackId: string | null
  title: string
  duration: number
  playing: boolean
  cuePoint: number
  tempoPct: number // -8..+8 (or range)
  tempoRange: number
  error: string | null
  /** Content hash of the loaded file, used to save analysis and edits. */
  fileId: string | null
  analysis: AnalysisStatus
  bpm: number // track's own BPM (detected or edited); 0 = unknown
  detectedBpm: number
  firstBeat: number
  bpmConfidence: number
  gridEdited: boolean
  keyName: string | null // e.g. "Am"
  camelot: string | null
  hotCues: (number | null)[]
  loop: LoopRegion | null
  /** Pending loop-in point, waiting for loop out. */
  loopInPoint: number | null
  /** Selected beat-loop length. */
  loopBeats: number
  /** Beat sync: this deck follows the other deck's tempo and beats. */
  sync: boolean
}

export const HOT_CUE_COUNT = 8
export const LOOP_BEAT_CHOICES = [0.25, 0.5, 1, 2, 4, 8, 16, 32]

export interface ChannelSettings {
  trimDb: number
  low: number
  mid: number
  high: number
  filter: number
  volume: number
  cue: boolean
}

export interface MixerSettings {
  crossfader: number
  curve: CrossfaderCurve
  master: number
  channels: Record<DeckId, ChannelSettings>
  fx: Record<DeckId, FxSettings>
  /** Key lock per deck: tempo changes keep the pitch. */
  keyLock: Record<DeckId, boolean>
}

export interface OutputSettings {
  masterDevice: string
  headphoneDevice: string | null
  /** 0 = cue only, 1 = master only. */
  headphoneMix: number
  headphoneVolume: number
}


/** Waveform data lives outside React state: it is large and never changes after load. */
export const deckPeaks: Record<DeckId, Peaks | null> = { A: null, B: null }
export const deckBands: Record<DeckId, BandWaveform | null> = { A: null, B: null }

const emptyDeck = (): DeckState => ({
  status: 'empty', trackId: null, title: '', duration: 0, playing: false,
  cuePoint: 0, tempoPct: 0, tempoRange: 8, error: null,
  fileId: null, analysis: 'none', bpm: 0, detectedBpm: 0, firstBeat: 0, bpmConfidence: 0,
  gridEdited: false, keyName: null, camelot: null,
  hotCues: Array(HOT_CUE_COUNT).fill(null), loop: null, loopInPoint: null, loopBeats: 4, sync: false,
})

const defaultChannel = (): ChannelSettings => ({ trimDb: 0, low: 0, mid: 0, high: 0, filter: 0, volume: 0.8, cue: false })

export const defaultMixer = (): MixerSettings => ({
  crossfader: 0.5, curve: 'smooth', master: 0.8,
  channels: { A: defaultChannel(), B: defaultChannel() },
  fx: { A: { ...DEFAULT_FX }, B: { ...DEFAULT_FX } },
  keyLock: { A: false, B: false },
})

export const defaultOutputs = (): OutputSettings => ({ masterDevice: 'default', headphoneDevice: null, headphoneMix: 0.2, headphoneVolume: 0.8 })

export type MobileTab = 'A' | 'mixer' | 'B' | 'library'

interface AppState {
  audioReady: boolean
  audioError: string | null
  decks: Record<DeckId, DeckState>
  mixer: MixerSettings
  mobileTab: MobileTab
  toasts: { id: number; text: string; kind: 'info' | 'error' }[]

  startAudio: () => Promise<void>
  addFiles: (files: FileList | File[]) => Promise<void>
  loadTrack: (deck: DeckId, trackId: string) => Promise<void>
  loadFile: (deck: DeckId, file: File) => Promise<void>
  togglePlay: (deck: DeckId) => void
  cue: (deck: DeckId) => void
  stop: (deck: DeckId) => void
  seek: (deck: DeckId, seconds: number) => void
  setTempo: (deck: DeckId, pct: number) => void
  setTempoRange: (deck: DeckId, range: number) => void
  /** Sets the tempo, widening the slider range if needed (Automix). */
  setTempoWide: (deck: DeckId, pct: number) => void
  /** Shows a crossfader position the engine is already automating (Automix). */
  showCrossfader: (v: number) => void
  /** SYNC button: match tempo and beats to the other deck, or release sync. */
  toggleSync: (deck: DeckId) => void
  setKeyLock: (deck: DeckId, on: boolean) => Promise<void>
  eject: (deck: DeckId) => void
  setBpm: (deck: DeckId, bpm: number) => void
  nudgeGrid: (deck: DeckId, seconds: number) => void
  setGridHere: (deck: DeckId) => void
  resetGrid: (deck: DeckId) => void

  setCrossfader: (v: number) => void
  setCurve: (c: CrossfaderCurve) => void
  setMaster: (v: number) => void
  setChannel: (deck: DeckId, patch: Partial<ChannelSettings>) => void
  setMobileTab: (t: MobileTab) => void
  hotCue: (deck: DeckId, slot: number) => void
  clearHotCue: (deck: DeckId, slot: number) => void
  beatLoop: (deck: DeckId, beats?: number) => void
  setLoopBeats: (deck: DeckId, beats: number) => void
  loopIn: (deck: DeckId) => void
  loopOut: (deck: DeckId) => void
  toggleLoop: (deck: DeckId) => void
  resizeLoop: (deck: DeckId, factor: number) => void
  bend: (deck: DeckId, amount: number) => void
  brake: (deck: DeckId, seconds?: number) => void
  setFx: (deck: DeckId, patch: Partial<FxSettings>) => void
  outputs: OutputSettings
  setOutputs: (patch: Partial<OutputSettings>) => void
  toast: (text: string, kind?: 'info' | 'error') => void
  dismissToast: (id: number) => void
}

let toastSeq = 1
const loadTokens: Record<DeckId, number> = { A: 0, B: 0 }
const keyLockHosts: Partial<Record<DeckId, KeyLockProvider>> = {}
const otherDeck = (id: DeckId): DeckId => (id === 'A' ? 'B' : 'A')

/** Turns key lock on or off on the engine. Resolves false if this browser cannot do it. */
async function applyKeyLock(engine: AudioEngine, id: DeckId, on: boolean): Promise<boolean> {
  const deck = engine.decks[id]
  if (!on) {
    deck.setKeyLock(false)
    return true
  }
  const mod = await import('../audio/keyLock')
  if (!mod.supportsKeyLock(engine.ctx)) return false
  try {
    await mod.loadKeyLock(engine.ctx)
  } catch {
    return false
  }
  keyLockHosts[id] ??= new mod.KeyLockHost(engine.ctx, deck.output)
  deck.setKeyLock(true, keyLockHosts[id])
  return true
}

function applyMixer(engine: AudioEngine, m: MixerSettings): void {
  engine.setCrossfaderCurve(m.curve)
  engine.setCrossfader(m.crossfader, true)
  engine.setMasterVolume(m.master, true)
  for (const id of ['A', 'B'] as DeckId[]) {
    const c = m.channels[id]
    const s = engine.channels[id]
    s.setTrimDb(c.trimDb, true)
    s.setEq('low', c.low, true)
    s.setEq('mid', c.mid, true)
    s.setEq('high', c.high, true)
    s.setFilter(c.filter)
    s.setFader(c.volume, true)
    s.setCue(c.cue)
    s.fx.set(m.fx[id])
  }
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => {
      const patchDeck = (id: DeckId, patch: Partial<DeckState>) =>
        set((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], ...patch } } }))

      const player0 = (id: DeckId) => peekEngine()?.decks[id]

      /** Tells the play history whether this deck's track is playing. */
      const noteSession = (id: DeckId) => {
        const d = get().decks[id]
        const p = player0(id)
        if (!d.fileId || !p) return
        useLibrary.getState().notePlayback(id, { id: d.fileId, name: d.title, duration: d.duration }, p.playing)
      }

      const syncTransport = (id: DeckId) => {
        const d = peekEngine()?.decks[id]
        if (d) patchDeck(id, { playing: d.playing, cuePoint: d.cuePoint, loop: d.loop })
        noteSession(id)
      }

      /** Echo time and filter LFO follow the deck's playing tempo. */
      const syncFxTempo = (id: DeckId) => {
        const e = peekEngine()
        const d = get().decks[id]
        if (e) e.channels[id].fx.setTempo(d.bpm > 0 ? d.bpm * (1 + d.tempoPct / 100) : 0)
      }

      const grid = (id: DeckId) => {
        const d = get().decks[id]
        return d.bpm > 0 ? { bpm: d.bpm, firstBeat: d.firstBeat } : null
      }

      /** Snap to the nearest beat when the track has a grid. */
      const quantize = (id: DeckId, t: number) => {
        const g = grid(id)
        return g ? Math.max(0, timeOfBeat(g, Math.round(beatAt(g, t)))) : t
      }

      const applyAnalysis = (deck: DeckId, a: TrackAnalysis, edits: Awaited<ReturnType<typeof getEdits>>) => {
        deckBands[deck] = a.bands
        const key = a.key && a.key.confidence >= MIN_KEY_CONFIDENCE ? a.key : null
        const bpm = edits.bpm ?? a.tempo.bpm
        const firstBeat = edits.firstBeat ?? a.tempo.firstBeat
        patchDeck(deck, {
          analysis: 'done', bpm, detectedBpm: a.tempo.bpm, firstBeat, bpmConfidence: a.tempo.confidence,
          gridEdited: edits.bpm !== undefined || edits.firstBeat !== undefined,
          keyName: key ? shortKeyName(key.tonic, key.mode) : null,
          camelot: key?.camelot ?? null,
        })
        syncFxTempo(deck)
        followTempo(deck)
        followTempo(otherDeck(deck))
      }

      const analyse = async (deck: DeckId, token: number, bytes: ArrayBuffer, buffer: AudioBuffer, file: File) => {
        try {
          const fileId = await trackIdFromBytes(bytes)
          if (token !== loadTokens[deck]) return
          patchDeck(deck, { fileId, trackId: fileId })
          // Every played file joins the library (kept in this browser only), so history and Smart Queue know it.
          void useLibrary.getState().ensureTrack(fileId, file, buffer.duration)
          if (player0(deck)?.playing) noteSession(deck)
          const edits = await getEdits(fileId)
          const player = peekEngine()?.decks[deck]
          if (edits.cuePoint !== undefined && player && !player.playing && player.position === 0) {
            player.cuePoint = edits.cuePoint
            player.seek(edits.cuePoint)
            patchDeck(deck, { cuePoint: edits.cuePoint })
          }
          if (edits.hotCues) {
            const hc = Array.from({ length: HOT_CUE_COUNT }, (_, i) => edits.hotCues?.[i] ?? null)
            patchDeck(deck, { hotCues: hc })
          }
          let a = await getAnalysis(fileId)
          if (!a || a.version !== ANALYSIS_VERSION) {
            a = await analyzeBuffer(buffer)
            void putAnalysis(fileId, a)
          }
          if (token !== loadTokens[deck]) return
          applyAnalysis(deck, a, edits)
          useLibrary.getState().updateFromAnalysis(fileId, a, edits)
        } catch {
          if (token !== loadTokens[deck]) return
          patchDeck(deck, { analysis: 'failed' })
          get().toast('Beat and key analysis failed for this track. Playback still works, and you can type the BPM.', 'error')
        }
      }

      const saveGrid = (deck: DeckId, bpm: number, firstBeat: number) => {
        const d = get().decks[deck]
        patchDeck(deck, { bpm, firstBeat, gridEdited: true, analysis: d.analysis === 'failed' ? 'done' : d.analysis })
        if (d.fileId) {
          void patchEdits(d.fileId, { bpm, firstBeat })
          useLibrary.getState().patchEntry(d.fileId, { bpm, firstBeat })
        }
        followTempo(deck)
        followTempo(otherDeck(deck))
      }

      /** Sets a deck's tempo (clamped to its range) without touching sync. */
      const applyTempo = (deck: DeckId, pct: number) => {
        const range = get().decks[deck].tempoRange
        const v = Math.min(range, Math.max(-range, pct))
        peekEngine()?.decks[deck].setRate(1 + v / 100)
        patchDeck(deck, { tempoPct: v })
        syncFxTempo(deck)
      }

      const playingBpm = (id: DeckId) => {
        const d = get().decks[id]
        return d.bpm * (1 + d.tempoPct / 100)
      }

      /** Tempo the synced deck needs, or an error to show. */
      const syncPlan = (deck: DeckId): { pct: number; multiple: number; range: number } | string => {
        const s = get().decks[deck]
        const m = get().decks[otherDeck(deck)]
        if (s.status !== 'ready' || m.status !== 'ready') return 'Load a track on both decks to sync.'
        if (!(s.bpm > 0) || !(m.bpm > 0)) return 'Sync needs a BPM on both decks.'
        const { pct, multiple } = syncTempo(s.bpm, playingBpm(otherDeck(deck)))
        const range = rangeFor(pct, s.tempoRange)
        if (range === null) return `The tempos are too far apart to sync (${pct > 0 ? '+' : ''}${pct.toFixed(0)} %).`
        return { pct, multiple, range }
      }

      /** If `deck` is synced, re-match its tempo to the other deck (both rates change together, so beats stay aligned). */
      const followTempo = (deck: DeckId) => {
        if (!get().decks[deck].sync) return
        const plan = syncPlan(deck)
        if (typeof plan === 'string') {
          patchDeck(deck, { sync: false })
          return
        }
        if (plan.range !== get().decks[deck].tempoRange) patchDeck(deck, { tempoRange: plan.range })
        applyTempo(deck, plan.pct)
      }

      /** Jumps a synced, playing deck by under half a beat so its beats land on the other deck's beats. */
      const alignToMaster = (deck: DeckId) => {
        const e = peekEngine()
        const s = get().decks[deck]
        const m = otherDeck(deck)
        const md = get().decks[m]
        if (!e || !s.sync || !(s.bpm > 0) || !(md.bpm > 0)) return
        const sp = e.decks[deck]
        const mp = e.decks[m]
        if (!sp.playing || !mp.playing || sp.isBraking || mp.isBraking) return
        const { multiple } = syncTempo(s.bpm, playingBpm(m))
        alignBeats(mp, { bpm: md.bpm, firstBeat: md.firstBeat }, sp, { bpm: s.bpm, firstBeat: s.firstBeat }, multiple, e.ctx.currentTime)
        syncTransport(deck)
      }

      return {
        audioReady: false,
        audioError: null,
        decks: { A: emptyDeck(), B: emptyDeck() },
        mixer: defaultMixer(),
        mobileTab: 'A',
        toasts: [],

        async startAudio() {
          try {
            const engine = await getEngine()
            applyMixer(engine, get().mixer)
            for (const id of ['A', 'B'] as DeckId[]) {
              if (get().mixer.keyLock[id]) void applyKeyLock(engine, id, true)
            }
            for (const id of ['A', 'B'] as DeckId[]) {
              engine.decks[id].onStop((reason) => {
                syncTransport(id)
                if (reason === 'end') useLibrary.getState().endSession(id, true)
              })
            }
            set({ audioReady: true, audioError: null })
          } catch (e) {
            set({ audioError: e instanceof Error ? e.message : 'Audio could not start in this browser.' })
          }
        },

        async addFiles(files) {
          const { skipped } = await useLibrary.getState().addFiles(files)
          if (skipped > 0) get().toast(`${skipped} file${skipped > 1 ? 's were' : ' was'} skipped: not audio.`, 'error')
        },

        async loadTrack(deck, trackId) {
          const file = await useLibrary.getState().getFile(trackId)
          if (!file) {
            get().toast('That track\'s audio is no longer stored in this browser. Add the file again.', 'error')
            return
          }
          await get().loadFile(deck, file)
          if (get().decks[deck].status === 'ready') patchDeck(deck, { trackId })
        },

        async loadFile(deck, file) {
          if (!get().audioReady) await get().startAudio()
          const engine = peekEngine()
          if (!engine) return
          const token = ++loadTokens[deck]
          const player = engine.decks[deck]
          useLibrary.getState().endSession(deck, false)
          player.eject()
          deckPeaks[deck] = null
          const prev = get().decks[deck]
          patchDeck(deck, { ...emptyDeck(), status: 'loading', title: file.name, tempoRange: prev.tempoRange, tempoPct: prev.tempoPct })
          try {
            const bytes = await file.arrayBuffer()
            const buffer = await decodeAudio(engine.ctx, bytes, file.name, file.type)
            if (token !== loadTokens[deck]) return // a newer load replaced this one
            player.load(buffer)
            player.setRate(1 + get().decks[deck].tempoPct / 100)
            deckPeaks[deck] = peaksFromBuffer(buffer, 1200)
            patchDeck(deck, {
              status: 'ready', title: file.name.replace(/\.[^.]+$/, ''), duration: buffer.duration,
              playing: false, cuePoint: 0, error: null, analysis: 'analysing',
            })
            await analyse(deck, token, bytes, buffer, file)
          } catch (e) {
            if (token !== loadTokens[deck]) return
            const msg = friendlyLoadError(e)
            patchDeck(deck, { status: 'error', error: msg, title: file.name })
            get().toast(msg, 'error')
          }
        },

        togglePlay(deck) {
          const d = peekEngine()?.decks[deck]
          if (!d?.buffer) return
          d.togglePlay()
          syncTransport(deck)
          if (d.playing) alignToMaster(deck)
        },
        cue(deck) {
          const d = peekEngine()?.decks[deck]
          if (!d?.buffer) return
          d.cue()
          syncTransport(deck)
          const id = get().decks[deck].fileId
          if (id && !d.playing) void patchEdits(id, { cuePoint: d.cuePoint })
        },
        stop(deck) {
          const d = peekEngine()?.decks[deck]
          if (!d?.buffer) return
          d.stop()
          syncTransport(deck)
        },
        seek(deck, seconds) {
          const d = peekEngine()?.decks[deck]
          if (!d) return
          d.seek(seconds)
          if (get().decks[deck].loop?.active && !d.loop?.active) syncTransport(deck)
          alignToMaster(deck)
        },
        setTempo(deck, pct) {
          // Moving a synced deck's own tempo takes it out of sync.
          if (get().decks[deck].sync) patchDeck(deck, { sync: false })
          applyTempo(deck, pct)
          followTempo(otherDeck(deck))
        },
        toggleSync(deck) {
          if (get().decks[deck].sync) {
            patchDeck(deck, { sync: false })
            return
          }
          const plan = syncPlan(deck)
          if (typeof plan === 'string') {
            get().toast(plan, 'error')
            return
          }
          // Only one deck follows: the other becomes the master.
          patchDeck(otherDeck(deck), { sync: false })
          patchDeck(deck, { sync: true, tempoRange: plan.range })
          applyTempo(deck, plan.pct)
          alignToMaster(deck)
        },
        async setKeyLock(deck, on) {
          set((s) => ({ mixer: { ...s.mixer, keyLock: { ...s.mixer.keyLock, [deck]: on } } }))
          const e = peekEngine()
          if (!e) return
          const ok = await applyKeyLock(e, deck, on)
          if (!ok) {
            set((s) => ({ mixer: { ...s.mixer, keyLock: { ...s.mixer.keyLock, [deck]: false } } }))
            get().toast('Key lock is not available in this browser.', 'error')
          }
        },
        setTempoRange(deck, range) {
          patchDeck(deck, { tempoRange: range })
          applyTempo(deck, get().decks[deck].tempoPct)
          followTempo(otherDeck(deck))
        },
        eject(deck) {
          useLibrary.getState().endSession(deck, false)
          loadTokens[deck]++
          peekEngine()?.decks[deck].eject()
          deckPeaks[deck] = null
          deckBands[deck] = null
          patchDeck(deck, { ...emptyDeck(), tempoRange: get().decks[deck].tempoRange })
        },
        setBpm(deck, bpm) {
          const d = get().decks[deck]
          if (!(bpm >= 20 && bpm <= 400) || d.status !== 'ready') return
          setTimeout(() => syncFxTempo(deck), 0)
          const pivot = peekEngine()?.decks[deck].position ?? 0
          const g = d.bpm > 0 ? rescaleGrid({ bpm: d.bpm, firstBeat: d.firstBeat }, bpm, pivot) : { bpm, firstBeat: 0 }
          saveGrid(deck, Math.round(bpm * 100) / 100, g.firstBeat)
        },
        nudgeGrid(deck, seconds) {
          const d = get().decks[deck]
          if (!(d.bpm > 0)) return
          const g = nudgeGrid({ bpm: d.bpm, firstBeat: d.firstBeat }, seconds)
          saveGrid(deck, d.bpm, g.firstBeat)
        },
        setGridHere(deck) {
          const d = get().decks[deck]
          const pos = peekEngine()?.decks[deck].position
          if (!(d.bpm > 0) || pos === undefined) return
          saveGrid(deck, d.bpm, anchorGridAt({ bpm: d.bpm, firstBeat: d.firstBeat }, pos).firstBeat)
        },
        resetGrid(deck) {
          const d = get().decks[deck]
          if (!d.fileId) return
          void clearEdits(d.fileId, ['bpm', 'firstBeat'])
          void getAnalysis(d.fileId).then((a) => {
            if (a && get().decks[deck].fileId === d.fileId) applyAnalysis(deck, a, {})
          })
        },

        hotCue(deck, slot) {
          const p = peekEngine()?.decks[deck]
          const d = get().decks[deck]
          if (!p?.buffer || d.status !== 'ready') return
          const at = d.hotCues[slot]
          if (at === null || at === undefined) {
            const hotCues = d.hotCues.slice()
            hotCues[slot] = p.position
            patchDeck(deck, { hotCues })
            if (d.fileId) void patchEdits(d.fileId, { hotCues })
          } else {
            p.seek(at)
            if (!p.playing) p.cuePoint = at
            syncTransport(deck)
            alignToMaster(deck)
          }
        },
        clearHotCue(deck, slot) {
          const d = get().decks[deck]
          const hotCues = d.hotCues.slice()
          hotCues[slot] = null
          patchDeck(deck, { hotCues })
          if (d.fileId) void patchEdits(d.fileId, { hotCues })
        },
        beatLoop(deck, beats) {
          const p = peekEngine()?.decks[deck]
          const d = get().decks[deck]
          const g = grid(deck)
          if (!p?.buffer) return
          if (!g) { get().toast('Beat loops need a BPM. Wait for analysis or type the BPM.', 'error'); return }
          const n = beats ?? d.loopBeats
          const startBeat = Math.floor(beatAt(g, p.position) + 1e-6)
          const start = Math.max(0, timeOfBeat(g, startBeat))
          p.setLoop(start, start + n * beatPeriod(g))
          patchDeck(deck, { loopBeats: n })
          syncTransport(deck)
        },
        setLoopBeats(deck, beats) {
          patchDeck(deck, { loopBeats: beats })
          if (get().decks[deck].loop?.active) get().beatLoop(deck, beats)
        },
        loopIn(deck) {
          const p = peekEngine()?.decks[deck]
          if (!p?.buffer) return
          const t = quantize(deck, p.position)
          // Remember the in point; the loop starts when OUT is pressed.
          p.clearLoop()
          patchDeck(deck, { loop: null, loopInPoint: t })
        },
        loopOut(deck) {
          const p = peekEngine()?.decks[deck]
          const start = get().decks[deck].loopInPoint
          if (!p?.buffer || start === null) return
          const end = quantize(deck, p.position)
          if (end - start < 0.05) { get().toast('Loop out must come after loop in.', 'error'); return }
          p.setLoop(start, end)
          patchDeck(deck, { loopInPoint: null })
          syncTransport(deck)
        },
        toggleLoop(deck) {
          const p = peekEngine()?.decks[deck]
          if (!p?.buffer) return
          const l = p.loop
          if (l?.active) p.exitLoop()
          else if (l) p.reloop()
          else { get().beatLoop(deck); return }
          syncTransport(deck)
        },
        resizeLoop(deck, factor) {
          const p = peekEngine()?.decks[deck]
          const l = p?.loop
          if (!p || !l) return
          const len = (l.end - l.start) * factor
          if (len < 0.02 || l.start + len > p.duration) return
          p.setLoop(l.start, l.start + len)
          const g = grid(deck)
          if (g) patchDeck(deck, { loopBeats: Math.round((len / beatPeriod(g)) * 1000) / 1000 })
          syncTransport(deck)
        },
        bend(deck, amount) {
          const e = peekEngine()
          e?.decks[deck].setBend(amount)
          // A synced deck bends with its master so the beats stay together.
          if (get().decks[otherDeck(deck)].sync) e?.decks[otherDeck(deck)].setBend(amount)
        },
        brake(deck, seconds = 1) {
          const p = peekEngine()?.decks[deck]
          if (!p?.playing) return
          p.brake(seconds)
        },
        setFx(deck, patch) {
          peekEngine()?.channels[deck].fx.set(patch)
          set((s) => ({ mixer: { ...s.mixer, fx: { ...s.mixer.fx, [deck]: { ...s.mixer.fx[deck], ...patch } } } }))
        },
        outputs: defaultOutputs(),
        setOutputs(patch) {
          set((s) => ({ outputs: { ...s.outputs, ...patch } }))
        },
        setCrossfader(v) {
          peekEngine()?.setCrossfader(v)
          set((s) => ({ mixer: { ...s.mixer, crossfader: v } }))
        },
        showCrossfader(v) {
          set((s) => ({ mixer: { ...s.mixer, crossfader: v } }))
        },
        setTempoWide(deck, pct) {
          const range = rangeFor(pct, get().decks[deck].tempoRange) ?? 50
          if (range !== get().decks[deck].tempoRange) patchDeck(deck, { tempoRange: range })
          get().setTempo(deck, pct)
        },
        setCurve(c) {
          peekEngine()?.setCrossfaderCurve(c)
          set((s) => ({ mixer: { ...s.mixer, curve: c } }))
        },
        setMaster(v) {
          peekEngine()?.setMasterVolume(v)
          set((s) => ({ mixer: { ...s.mixer, master: v } }))
        },
        setChannel(deck, patch) {
          const e = peekEngine()
          if (e) {
            const s = e.channels[deck]
            if (patch.trimDb !== undefined) s.setTrimDb(patch.trimDb)
            if (patch.low !== undefined) s.setEq('low', patch.low)
            if (patch.mid !== undefined) s.setEq('mid', patch.mid)
            if (patch.high !== undefined) s.setEq('high', patch.high)
            if (patch.filter !== undefined) s.setFilter(patch.filter)
            if (patch.volume !== undefined) s.setFader(patch.volume)
            if (patch.cue !== undefined) s.setCue(patch.cue)
          }
          set((s) => ({
            mixer: {
              ...s.mixer,
              channels: { ...s.mixer.channels, [deck]: { ...s.mixer.channels[deck], ...patch } },
            },
          }))
        },
        setMobileTab(t) {
          set({ mobileTab: t })
        },
        toast(text, kind = 'info') {
          const id = toastSeq++
          set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }))
          setTimeout(() => get().dismissToast(id), 6000)
        },
        dismissToast(id) {
          set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
        },
      }
    },
    {
      name: 'opendeck.settings.v1',
      version: 1,
      // Only lightweight settings are persisted; tracks and audio never are.
      partialize: (s) => ({
        mixer: s.mixer,
        outputs: s.outputs,
        decks: {
          A: { tempoRange: s.decks.A.tempoRange },
          B: { tempoRange: s.decks.B.tempoRange },
        },
      }),
      merge: (persisted, current) => {
        const p = persisted as { mixer?: Partial<MixerSettings>; outputs?: Partial<OutputSettings>; decks?: Record<DeckId, { tempoRange?: number }> } | undefined
        const pm = p?.mixer
        const mixer: MixerSettings = pm
          ? {
              ...current.mixer, ...pm,
              channels: { A: { ...current.mixer.channels.A, ...pm.channels?.A }, B: { ...current.mixer.channels.B, ...pm.channels?.B } },
              fx: { A: { ...current.mixer.fx.A, ...pm.fx?.A, on: false }, B: { ...current.mixer.fx.B, ...pm.fx?.B, on: false } },
            }
          : current.mixer
        return {
          ...current,
          mixer,
          outputs: { ...current.outputs, ...p?.outputs },
          decks: {
            A: { ...current.decks.A, tempoRange: p?.decks?.A?.tempoRange ?? 8 },
            B: { ...current.decks.B, tempoRange: p?.decks?.B?.tempoRange ?? 8 },
          },
        }
      },
    },
  ),
)

/** What is playing now, for the Smart Queue: the audible deck's track and tempo. */
setQueueContext(() => {
  const { decks, mixer } = useApp.getState()
  const playing = (['A', 'B'] as DeckId[]).filter((id) => decks[id].playing)
  const main = playing.length === 2 ? (mixer.crossfader <= 0.5 ? 'A' : 'B') : playing[0]
  const d = main ? decks[main] : null
  return {
    currentId: d?.fileId ?? null,
    playingBpm: d && d.bpm > 0 ? d.bpm * (1 + d.tempoPct / 100) : 0,
    exclude: (['A', 'B'] as DeckId[]).map((id) => decks[id].fileId).filter((x): x is string => !!x),
  }
})
