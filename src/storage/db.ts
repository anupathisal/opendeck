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

interface OpenDeckDB extends DBSchema {
  analysis: { key: string; value: TrackAnalysis }
  edits: { key: string; value: TrackEdits }
}

let dbp: Promise<IDBPDatabase<OpenDeckDB>> | null = null

function db(): Promise<IDBPDatabase<OpenDeckDB>> {
  if (!dbp) {
    dbp = openDB<OpenDeckDB>('opendeck', 1, {
      upgrade(d) {
        d.createObjectStore('analysis')
        d.createObjectStore('edits')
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
