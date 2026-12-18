import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { TrackAnalysis } from '../analysis/analyze'

/** Per-track choices the user made by hand. They always win over analysis. */
export interface TrackEdits {
  bpm?: number
  firstBeat?: number
  cuePoint?: number
  /** 8 hot cue slots, null = empty. */
  hotCues?: (number | null)[]
}

/** A track in the user's library. Audio stays on this device (IndexedDB), never uploaded. */
export interface LibraryEntry {
  id: string // content hash (trackIdFromBytes)
  name: string
  fileName: string
  size: number
  type: string
  addedAt: number
  duration: number
  bpm: number // 0 = unknown
  firstBeat: number
  camelot: string | null
  keyName: string | null
  energy: number | null
  analysed: boolean
  favourite: boolean
  plays: number
  skips: number
  lastPlayed: number | null
}

export interface PlayRecord {
  id?: number
  trackId: string
  name: string
  at: number // ms since epoch, when it started
  seconds: number // how long it actually played
  completed: boolean
  skipped: boolean
}

export interface Playlist {
  id: string
  name: string
  trackIds: string[]
  createdAt: number
}

interface OpenDeckDB extends DBSchema {
  analysis: { key: string; value: TrackAnalysis }
  edits: { key: string; value: TrackEdits }
  tracks: { key: string; value: LibraryEntry }
  blobs: { key: string; value: Blob }
  plays: { key: number; value: PlayRecord; indexes: { at: number } }
  playlists: { key: string; value: Playlist }
}

let dbp: Promise<IDBPDatabase<OpenDeckDB>> | null = null

function db(): Promise<IDBPDatabase<OpenDeckDB>> {
  if (!dbp) {
    dbp = openDB<OpenDeckDB>('opendeck', 2, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('analysis')
          d.createObjectStore('edits')
        }
        if (oldVersion < 2) {
          d.createObjectStore('tracks', { keyPath: 'id' })
          d.createObjectStore('blobs')
          d.createObjectStore('plays', { keyPath: 'id', autoIncrement: true }).createIndex('at', 'at')
          d.createObjectStore('playlists', { keyPath: 'id' })
        }
      },
    })
  }
  return dbp
}

/** Storage failures (private mode, quota) must never break playback. */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

export const getAnalysis = (id: string) => safe(async () => (await db()).get('analysis', id), undefined)
export const putAnalysis = (id: string, a: TrackAnalysis) => safe(async () => { await (await db()).put('analysis', a, id) }, undefined)
export const getEdits = (id: string) => safe(async () => (await (await db()).get('edits', id)) ?? {}, {} as TrackEdits)
export const patchEdits = (id: string, patch: TrackEdits) =>
  safe(async () => {
    const d = await db()
    const cur = (await d.get('edits', id)) ?? {}
    const next: TrackEdits = { ...cur, ...patch }
    for (const k of Object.keys(next) as (keyof TrackEdits)[]) if (next[k] === undefined) delete next[k]
    await d.put('edits', next, id)
  }, undefined)
export const clearEdits = (id: string, keys: (keyof TrackEdits)[]) =>
  safe(async () => {
    const d = await db()
    const cur = (await d.get('edits', id)) ?? {}
    for (const k of keys) delete cur[k]
    await d.put('edits', cur, id)
  }, undefined)

// Library
export const listTracks = () => safe(async () => (await db()).getAll('tracks'), [] as LibraryEntry[])
export const getTrack = (id: string) => safe(async () => (await db()).get('tracks', id), undefined)
export const putTrack = (t: LibraryEntry) => safe(async () => { await (await db()).put('tracks', t) }, undefined)
export const getBlob = (id: string) => safe(async () => (await db()).get('blobs', id), undefined)
/** Returns false if the browser refused to store the audio (for example, storage full). */
export const putBlob = (id: string, b: Blob) => safe(async () => { await (await db()).put('blobs', b, id); return true }, false)
export const deleteTrack = (id: string) =>
  safe(async () => {
    const d = await db()
    await d.delete('tracks', id)
    await d.delete('blobs', id)
  }, undefined)

// History
export const addPlay = (p: PlayRecord) => safe(async () => { await (await db()).add('plays', p) }, undefined)
/** Most recent plays first. */
export const recentPlays = (limit = 200) =>
  safe(async () => {
    const out: PlayRecord[] = []
    let cur = await (await db()).transaction('plays').store.index('at').openCursor(null, 'prev')
    while (cur && out.length < limit) {
      out.push(cur.value)
      cur = await cur.continue()
    }
    return out
  }, [] as PlayRecord[])
export const clearPlays = () => safe(async () => { await (await db()).clear('plays') }, undefined)

// Playlists
export const listPlaylists = () => safe(async () => (await db()).getAll('playlists'), [] as Playlist[])
export const putPlaylist = (p: Playlist) => safe(async () => { await (await db()).put('playlists', p) }, undefined)
export const deletePlaylist = (id: string) => safe(async () => { await (await db()).delete('playlists', id) }, undefined)
