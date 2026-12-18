import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { decodeAudio, friendlyLoadError, looksLikeAudio } from '../audio/decode'
import { getEngine, peekEngine, type AudioEngine, type DeckId } from '../audio/engine'
import type { CrossfaderCurve } from '../audio/crossfader'
import { peaksFromBuffer, type Peaks } from '../audio/peaks'
import type { TrackAnalysis } from '../analysis/analyze'
import type { BandWaveform } from '../analysis/bands'
import { analyzeBuffer } from '../analysis/client'
import { anchorGridAt, nudgeGrid, rescaleGrid } from '../analysis/grid'
import { ANALYSIS_VERSION } from '../analysis/analyze'
import { MIN_KEY_CONFIDENCE, shortKeyName } from '../analysis/key'
import { trackIdFromBytes } from '../analysis/trackId'
import { clearEdits, getAnalysis, getEdits, patchEdits, putAnalysis } from '../storage/db'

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
}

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
}

export interface LibraryTrack {
  id: string
  name: string
  size: number
  file: File
}

/** Waveform data lives outside React state: it is large and never changes after load. */
export const deckPeaks: Record<DeckId, Peaks | null> = { A: null, B: null }
export const deckBands: Record<DeckId, BandWaveform | null> = { A: null, B: null }

const emptyDeck = (): DeckState => ({
  status: 'empty', trackId: null, title: '', duration: 0, playing: false,
  cuePoint: 0, tempoPct: 0, tempoRange: 8, error: null,
  fileId: null, analysis: 'none', bpm: 0, detectedBpm: 0, firstBeat: 0, bpmConfidence: 0,
  gridEdited: false, keyName: null, camelot: null,
})

const defaultChannel = (): ChannelSettings => ({ trimDb: 0, low: 0, mid: 0, high: 0, filter: 0, volume: 0.8, cue: false })

export const defaultMixer = (): MixerSettings => ({
  crossfader: 0.5, curve: 'smooth', master: 0.8,
  channels: { A: defaultChannel(), B: defaultChannel() },
})

export type MobileTab = 'A' | 'mixer' | 'B' | 'library'

interface AppState {
  audioReady: boolean
  audioError: string | null
  decks: Record<DeckId, DeckState>
  mixer: MixerSettings
  library: LibraryTrack[]
  mobileTab: MobileTab
  toasts: { id: number; text: string; kind: 'info' | 'error' }[]

  startAudio: () => Promise<void>
  addFiles: (files: FileList | File[]) => void
  removeTrack: (id: string) => void
  loadTrack: (deck: DeckId, trackId: string) => Promise<void>
  loadFile: (deck: DeckId, file: File) => Promise<void>
  togglePlay: (deck: DeckId) => void
  cue: (deck: DeckId) => void
  stop: (deck: DeckId) => void
  seek: (deck: DeckId, seconds: number) => void
  setTempo: (deck: DeckId, pct: number) => void
  setTempoRange: (deck: DeckId, range: number) => void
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
  toast: (text: string, kind?: 'info' | 'error') => void
  dismissToast: (id: number) => void
}

let toastSeq = 1
let trackSeq = 1
const loadTokens: Record<DeckId, number> = { A: 0, B: 0 }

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
  }
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => {
      const patchDeck = (id: DeckId, patch: Partial<DeckState>) =>
        set((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], ...patch } } }))

      const syncTransport = (id: DeckId) => {
        const d = peekEngine()?.decks[id]
        if (d) patchDeck(id, { playing: d.playing, cuePoint: d.cuePoint })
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
      }

      const analyse = async (deck: DeckId, token: number, bytes: ArrayBuffer, buffer: AudioBuffer) => {
        try {
          const fileId = await trackIdFromBytes(bytes)
          if (token !== loadTokens[deck]) return
          patchDeck(deck, { fileId })
          const edits = await getEdits(fileId)
          const player = peekEngine()?.decks[deck]
          if (edits.cuePoint !== undefined && player && !player.playing && player.position === 0) {
            player.cuePoint = edits.cuePoint
            player.seek(edits.cuePoint)
            patchDeck(deck, { cuePoint: edits.cuePoint })
          }
          let a = await getAnalysis(fileId)
          if (!a || a.version !== ANALYSIS_VERSION) {
            a = await analyzeBuffer(buffer)
            void putAnalysis(fileId, a)
          }
          if (token !== loadTokens[deck]) return
          applyAnalysis(deck, a, edits)
        } catch {
          if (token !== loadTokens[deck]) return
          patchDeck(deck, { analysis: 'failed' })
          get().toast('Beat and key analysis failed for this track. Playback still works, and you can type the BPM.', 'error')
        }
      }

      const saveGrid = (deck: DeckId, bpm: number, firstBeat: number) => {
        const d = get().decks[deck]
        patchDeck(deck, { bpm, firstBeat, gridEdited: true, analysis: d.analysis === 'failed' ? 'done' : d.analysis })
        if (d.fileId) void patchEdits(d.fileId, { bpm, firstBeat })
      }

      return {
        audioReady: false,
        audioError: null,
        decks: { A: emptyDeck(), B: emptyDeck() },
        mixer: defaultMixer(),
        library: [],
        mobileTab: 'A',
        toasts: [],

        async startAudio() {
          try {
            const engine = await getEngine()
            applyMixer(engine, get().mixer)
            for (const id of ['A', 'B'] as DeckId[]) {
              engine.decks[id].onEnded(() => syncTransport(id))
            }
            set({ audioReady: true, audioError: null })
          } catch (e) {
            set({ audioError: e instanceof Error ? e.message : 'Audio could not start in this browser.' })
          }
        },

        addFiles(files) {
          const list = Array.from(files)
          const ok = list.filter((f) => looksLikeAudio(f.name, f.type))
          const skipped = list.length - ok.length
          if (skipped > 0) get().toast(`${skipped} file${skipped > 1 ? 's were' : ' was'} skipped: not audio.`, 'error')
          set((s) => ({
            library: [
              ...s.library,
              ...ok.map((file) => ({ id: `t${trackSeq++}`, name: file.name, size: file.size, file })),
            ],
          }))
        },

        removeTrack(id) {
          set((s) => ({ library: s.library.filter((t) => t.id !== id) }))
        },

        async loadTrack(deck, trackId) {
          const t = get().library.find((x) => x.id === trackId)
          if (!t) return
          await get().loadFile(deck, t.file)
          if (get().decks[deck].status === 'ready') patchDeck(deck, { trackId })
        },

        async loadFile(deck, file) {
          if (!get().audioReady) await get().startAudio()
          const engine = peekEngine()
          if (!engine) return
          const token = ++loadTokens[deck]
          const player = engine.decks[deck]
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
            await analyse(deck, token, bytes, buffer)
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
          peekEngine()?.decks[deck].seek(seconds)
        },
        setTempo(deck, pct) {
          const range = get().decks[deck].tempoRange
          const v = Math.min(range, Math.max(-range, pct))
          peekEngine()?.decks[deck].setRate(1 + v / 100)
          patchDeck(deck, { tempoPct: v })
        },
        setTempoRange(deck, range) {
          patchDeck(deck, { tempoRange: range })
          get().setTempo(deck, get().decks[deck].tempoPct)
        },
        eject(deck) {
          loadTokens[deck]++
          peekEngine()?.decks[deck].eject()
          deckPeaks[deck] = null
          deckBands[deck] = null
          patchDeck(deck, { ...emptyDeck(), tempoRange: get().decks[deck].tempoRange })
        },
        setBpm(deck, bpm) {
          const d = get().decks[deck]
          if (!(bpm >= 20 && bpm <= 400) || d.status !== 'ready') return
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

        setCrossfader(v) {
          peekEngine()?.setCrossfader(v)
          set((s) => ({ mixer: { ...s.mixer, crossfader: v } }))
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
        decks: {
          A: { tempoRange: s.decks.A.tempoRange },
          B: { tempoRange: s.decks.B.tempoRange },
        },
      }),
      merge: (persisted, current) => {
        const p = persisted as { mixer?: MixerSettings; decks?: Record<DeckId, { tempoRange?: number }> } | undefined
        const mixer = p?.mixer
          ? { ...current.mixer, ...p.mixer, channels: { A: { ...current.mixer.channels.A, ...p.mixer.channels?.A }, B: { ...current.mixer.channels.B, ...p.mixer.channels?.B } } }
          : current.mixer
        return {
          ...current,
          mixer,
          decks: {
            A: { ...current.decks.A, tempoRange: p?.decks?.A?.tempoRange ?? 8 },
            B: { ...current.decks.B, tempoRange: p?.decks?.B?.tempoRange ?? 8 },
          },
        }
      },
    },
  ),
)
