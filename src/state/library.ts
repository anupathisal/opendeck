/**
 * The user's library, playlists, play history and play queue. Everything is
 * kept in this browser (IndexedDB); audio files are never uploaded.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ANALYSIS_VERSION, type TrackAnalysis } from '../analysis/analyze'
import { analyzeBuffer } from '../analysis/client'
import { trackEnergy } from '../analysis/energy'
import { MIN_KEY_CONFIDENCE, shortKeyName } from '../analysis/key'
import { trackIdFromBytes } from '../analysis/trackId'
import { decodeAudio, looksLikeAudio } from '../audio/decode'
import type { DeckId } from '../audio/engine'
import { DEFAULT_MIX, type MixSettings } from '../automix/plan'
import { fillQueue, type QueueTrack } from '../queue/smartQueue'
import { requestPersistentStorage } from '../pwa/install'
import {
  addPlay, deletePlaylist, deleteTrack, getAnalysis, getBlob, getEdits, listPlaylists, listTracks,
  putAnalysis, putBlob, putPlaylist, putTrack, recentPlays,
  type LibraryEntry, type PlayRecord, type Playlist, type TrackEdits,
} from '../storage/db'

export type { LibraryEntry, PlayRecord, Playlist }

/** Songs the Smart Queue keeps lined up. */
export const QUEUE_TARGET = 5
/** A play shorter than this (and not finished) counts as a skip: 60 s or 40 % of the song. */
export const skipThreshold = (duration: number) => Math.min(60, Math.max(5, duration * 0.4))

export interface AutomixState extends MixSettings {
  on: boolean
}

interface Session {
  trackId: string
  name: string
  duration: number
  startedAt: number
  seconds: number
  since: number | null // performance.now() while playing
}

interface LibraryState {
  ready: boolean
  tracks: LibraryEntry[]
  playlists: Playlist[]
  history: PlayRecord[]
  queue: string[]
  /** Why each queued song was picked, for the UI. */
  reasons: Record<string, string[]>
  smartQueue: boolean
  automix: AutomixState
  storageWarning: string | null

  init: () => Promise<void>
  addFiles: (files: FileList | File[]) => Promise<{ added: number; skipped: number }>
  /** Makes sure a file loaded straight onto a deck is in the library. */
  ensureTrack: (id: string, file: File, duration: number) => Promise<void>
  remove: (id: string) => Promise<void>
  getFile: (id: string) => Promise<File | null>
  toggleFavourite: (id: string) => void
  patchEntry: (id: string, patch: Partial<LibraryEntry>) => void
  updateFromAnalysis: (id: string, a: TrackAnalysis, edits: TrackEdits) => void

  createPlaylist: (name: string) => string
  renamePlaylist: (id: string, name: string) => void
  deletePlaylist: (id: string) => void
  addToPlaylist: (pid: string, trackId: string) => void
  removeFromPlaylist: (pid: string, index: number) => void

  enqueue: (trackId: string, next?: boolean) => void
  dequeue: (index: number) => void
  queuePlaylist: (pid: string) => void
  clearQueue: () => void
  /** Pops the next song for Automix (refilling the Smart Queue). */
  takeNext: () => string | null
  refill: (context?: { currentId?: string | null; playingBpm?: number; exclude?: string[] }) => void
  setSmartQueue: (on: boolean) => void
  setAutomix: (patch: Partial<AutomixState>) => void

  /** Play history: called by the decks when playback starts, pauses and ends. */
  notePlayback: (deck: DeckId, track: { id: string; name: string; duration: number } | null, playing: boolean) => void
  endSession: (deck: DeckId, completed: boolean) => void
}

const files = new Map<string, File>()
const sessions: Partial<Record<DeckId, Session>> = {}
let decoder: OfflineAudioContext | null = null
const analysisQueue: string[] = []
let analysing = false
let playlistSeq = Date.now()

/** The context the Smart Queue uses: what plays now, set by the app store. */
let queueContext: () => { currentId: string | null; playingBpm: number; exclude: string[] } = () => ({ currentId: null, playingBpm: 0, exclude: [] })
export function setQueueContext(fn: typeof queueContext): void {
  queueContext = fn
}

export const toQueueTrack = (t: LibraryEntry): QueueTrack => ({
  id: t.id, name: t.name, bpm: t.bpm, camelot: t.camelot, energy: t.energy,
  favourite: t.favourite, plays: t.plays, skips: t.skips, lastPlayed: t.lastPlayed,
})

const displayName = (name: string) => name.replace(/\.[^.]+$/, '')

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => {
      const patchTrack = (id: string, patch: Partial<LibraryEntry>) => {
        const t = get().tracks.find((x) => x.id === id)
        if (!t) return
        const next = { ...t, ...patch }
        set((s) => ({ tracks: s.tracks.map((x) => (x.id === id ? next : x)) }))
        void putTrack(next)
      }

      const savePlaylist = (p: Playlist) => {
        set((s) => ({ playlists: s.playlists.some((x) => x.id === p.id) ? s.playlists.map((x) => (x.id === p.id ? p : x)) : [...s.playlists, p] }))
        void putPlaylist(p)
      }

      const pumpAnalysis = async () => {
        if (analysing) return
        analysing = true
        try {
          while (analysisQueue.length) {
            const id = analysisQueue.shift()!
            const t = get().tracks.find((x) => x.id === id)
            if (!t || t.analysed) continue
            try {
              let a = await getAnalysis(id)
              if (!a || a.version !== ANALYSIS_VERSION) {
                const file = await get().getFile(id)
                if (!file) continue
                decoder ??= new OfflineAudioContext(1, 1, 44100)
                const buffer = await decodeAudio(decoder, await file.arrayBuffer(), file.name, file.type)
                a = await analyzeBuffer(buffer)
                void putAnalysis(id, a)
              }
              get().updateFromAnalysis(id, a, await getEdits(id))
            } catch {
              patchTrack(id, { analysed: true }) // undecodable: keep it listed, without BPM or key
            }
          }
        } finally {
          analysing = false
        }
      }

      const queueAnalysis = (id: string) => {
        if (!analysisQueue.includes(id)) analysisQueue.push(id)
        void pumpAnalysis()
      }

      const addEntry = async (id: string, file: File, duration = 0): Promise<boolean> => {
        files.set(id, file)
        if (get().tracks.some((t) => t.id === id)) return false
        const entry: LibraryEntry = {
          id, name: displayName(file.name), fileName: file.name, size: file.size, type: file.type, addedAt: Date.now(), duration,
          bpm: 0, firstBeat: 0, camelot: null, keyName: null, energy: null, analysed: false,
          favourite: false, plays: 0, skips: 0, lastPlayed: null,
        }
        set((s) => ({ tracks: [...s.tracks, entry] }))
        await putTrack(entry)
        const stored = await putBlob(id, file)
        if (!stored) set({ storageWarning: 'This browser could not keep a copy of the audio. Tracks will need adding again after a reload.' })
        queueAnalysis(id)
        return true
      }

      return {
        ready: false,
        tracks: [],
        playlists: [],
        history: [],
        queue: [],
        reasons: {},
        smartQueue: true,
        automix: { ...DEFAULT_MIX, on: false },
        storageWarning: null,

        async init() {
          if (get().ready) return
          const [tracks, playlists, history] = await Promise.all([listTracks(), listPlaylists(), recentPlays(200)])
          tracks.sort((a, b) => a.addedAt - b.addedAt)
          playlists.sort((a, b) => a.createdAt - b.createdAt)
          set({ ready: true, tracks: [...tracks, ...get().tracks.filter((t) => !tracks.some((x) => x.id === t.id))], playlists, history })
          for (const t of tracks) if (!t.analysed) queueAnalysis(t.id)
          // Ask the browser not to evict the library under storage pressure.
          void navigator.storage?.persist?.().catch(() => false)
        },

        async addFiles(list) {
          // Ask the browser not to clear stored songs when space runs low.
          void requestPersistentStorage()
          const all = Array.from(list)
          const ok = all.filter((f) => looksLikeAudio(f.name, f.type))
          let added = 0
          for (const f of ok) {
            const id = await trackIdFromBytes(await f.arrayBuffer())
            if (await addEntry(id, f)) added++
          }
          if (get().smartQueue) get().refill()
          return { added, skipped: all.length - ok.length }
        },

        async ensureTrack(id, file, duration) {
          await addEntry(id, file, duration)
        },

        async remove(id) {
          files.delete(id)
          set((s) => ({
            tracks: s.tracks.filter((t) => t.id !== id),
            queue: s.queue.filter((q) => q !== id),
          }))
          for (const p of get().playlists) if (p.trackIds.includes(id)) savePlaylist({ ...p, trackIds: p.trackIds.filter((x) => x !== id) })
          await deleteTrack(id)
        },

        async getFile(id) {
          const f = files.get(id)
          if (f) return f
          const t = get().tracks.find((x) => x.id === id)
          const blob = await getBlob(id)
          if (!t || !blob) return null
          const file = new File([blob], t.fileName || t.name, { type: t.type || blob.type })
          files.set(id, file)
          return file
        },

        patchEntry(id, patch) {
          patchTrack(id, patch)
        },

        toggleFavourite(id) {
          const t = get().tracks.find((x) => x.id === id)
          if (t) patchTrack(id, { favourite: !t.favourite })
        },

        updateFromAnalysis(id, a, edits) {
          const key = a.key && a.key.confidence >= MIN_KEY_CONFIDENCE ? a.key : null
          patchTrack(id, {
            analysed: true,
            duration: a.duration,
            bpm: edits.bpm ?? a.tempo.bpm,
            firstBeat: edits.firstBeat ?? a.tempo.firstBeat,
            camelot: key?.camelot ?? null,
            keyName: key ? shortKeyName(key.tonic, key.mode) : null,
            energy: trackEnergy(a.bands),
          })
          if (get().smartQueue && get().queue.length < QUEUE_TARGET) get().refill()
        },

        createPlaylist(name) {
          const p: Playlist = { id: `p${playlistSeq++}`, name: name.trim() || 'New playlist', trackIds: [], createdAt: Date.now() }
          savePlaylist(p)
          return p.id
        },
        renamePlaylist(id, name) {
          const p = get().playlists.find((x) => x.id === id)
          if (p && name.trim()) savePlaylist({ ...p, name: name.trim() })
        },
        deletePlaylist(id) {
          set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) }))
          void deletePlaylist(id)
        },
        addToPlaylist(pid, trackId) {
          const p = get().playlists.find((x) => x.id === pid)
          if (p) savePlaylist({ ...p, trackIds: [...p.trackIds, trackId] })
        },
        removeFromPlaylist(pid, index) {
          const p = get().playlists.find((x) => x.id === pid)
          if (p) savePlaylist({ ...p, trackIds: p.trackIds.filter((_, i) => i !== index) })
        },

        enqueue(trackId, next = false) {
          set((s) => {
            const q = s.queue.filter((x) => x !== trackId)
            return { queue: next ? [trackId, ...q] : [...q, trackId] }
          })
        },
        dequeue(index) {
          set((s) => ({ queue: s.queue.filter((_, i) => i !== index) }))
          if (get().smartQueue) get().refill()
        },
        queuePlaylist(pid) {
          const p = get().playlists.find((x) => x.id === pid)
          if (!p) return
          const ids = p.trackIds.filter((id) => get().tracks.some((t) => t.id === id))
          set({ queue: [...new Set(ids)], reasons: Object.fromEntries(ids.map((id) => [id, [`From "${p.name}"`]])) })
        },
        clearQueue() {
          set({ queue: [], reasons: {} })
        },

        takeNext() {
          const [next, ...rest] = get().queue
          set({ queue: rest })
          if (get().smartQueue) get().refill()
          return next ?? null
        },

        refill(context) {
          const s = get()
          if (!s.smartQueue || s.queue.length >= QUEUE_TARGET) return
          const c = { ...queueContext(), ...context }
          const lib = s.tracks.filter((t) => t.analysed).map(toQueueTrack)
          const last = s.queue.length ? s.queue[s.queue.length - 1] : c.currentId
          const current = lib.find((t) => t.id === last) ?? null
          const picks = fillQueue(lib, {
            current,
            playingBpm: c.playingBpm,
            recent: s.history.map((h) => h.trackId),
            exclude: new Set([...s.queue, ...(c.exclude ?? []), ...(c.currentId ? [c.currentId] : [])]),
            now: Date.now(),
          }, QUEUE_TARGET - s.queue.length)
          if (!picks.length) return
          set((st) => ({
            queue: [...st.queue, ...picks.map((p) => p.track.id)],
            reasons: { ...st.reasons, ...Object.fromEntries(picks.map((p) => [p.track.id, p.reasons.slice(0, 3)])) },
          }))
        },
        setSmartQueue(on) {
          set({ smartQueue: on })
          if (on) get().refill()
        },
        setAutomix(patch) {
          set((s) => ({ automix: { ...s.automix, ...patch } }))
        },

        notePlayback(deck, track, playing) {
          let s = sessions[deck]
          if (track && (!s || s.trackId !== track.id)) {
            if (s) get().endSession(deck, false)
            s = sessions[deck] = { trackId: track.id, name: track.name, duration: track.duration, startedAt: Date.now(), seconds: 0, since: null }
          }
          if (!s) return
          if (playing && s.since === null) s.since = performance.now()
          if (!playing && s.since !== null) {
            s.seconds += (performance.now() - s.since) / 1000
            s.since = null
          }
        },

        endSession(deck, completed) {
          const s = sessions[deck]
          if (!s) return
          delete sessions[deck]
          if (s.since !== null) s.seconds += (performance.now() - s.since) / 1000
          if (s.seconds < 3 && !completed) return // only loaded or previewed: not a play
          const skipped = !completed && s.seconds < skipThreshold(s.duration)
          const rec: PlayRecord = { trackId: s.trackId, name: s.name, at: s.startedAt, seconds: Math.round(s.seconds * 10) / 10, completed, skipped }
          set((st) => ({ history: [rec, ...st.history].slice(0, 200) }))
          void addPlay(rec)
          const t = get().tracks.find((x) => x.id === s.trackId)
          if (t) patchTrack(t.id, { plays: t.plays + 1, skips: t.skips + (skipped ? 1 : 0), lastPlayed: s.startedAt })
        },
      }
    },
    {
      name: 'opendeck.library.v1',
      version: 1,
      partialize: (s) => ({ smartQueue: s.smartQueue, automix: { ...s.automix, on: false } }),
      merge: (p, current) => {
        const v = p as Partial<Pick<LibraryState, 'smartQueue' | 'automix'>> | undefined
        return { ...current, smartQueue: v?.smartQueue ?? current.smartQueue, automix: { ...current.automix, ...v?.automix, on: false } }
      },
    },
  ),
)
