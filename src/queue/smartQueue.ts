/**
 * Smart Queue: picks the next songs from the user's own library so the set
 * keeps going. Each candidate is scored on:
 * - tempo fit with what is playing (half and double time count),
 * - harmonic fit on the Camelot wheel,
 * - energy flow (a gentle build rather than big jumps),
 * - the user's taste: favourites, songs they let play, songs they skip,
 * and recently played songs are left out so nothing repeats too soon.
 * Pure and deterministic for a given random source, so it is unit tested.
 */
export interface QueueTrack {
  id: string
  name: string
  bpm: number // 0 = unknown
  camelot: string | null
  energy: number | null
  favourite: boolean
  plays: number
  skips: number
  lastPlayed: number | null // ms since epoch
}

export interface QueueContext {
  /** Track the next pick must follow (playing now, or the last one queued). */
  current: QueueTrack | null
  /** BPM the set is playing at now (tempo slider included). */
  playingBpm: number
  /** Track ids played recently, newest first. */
  recent: string[]
  /** Ids already playing or queued. */
  exclude: Set<string>
  now: number
}

export interface Scored {
  track: QueueTrack
  score: number
  reasons: string[]
}

/** How many recent plays block a repeat: a quarter of the library, between 3 and 25. */
export const repeatWindow = (librarySize: number) => Math.max(3, Math.min(25, Math.floor(librarySize / 4)))
/** Minimum time before a song may come back. */
export const REPEAT_MINUTES = 45

function parseCamelot(c: string | null): { n: number; l: string } | null {
  const m = c?.match(/^(\d{1,2})([AB])$/)
  return m ? { n: Number(m[1]), l: m[2] } : null
}

/** Harmonic relation between two Camelot codes. */
export function keyRelation(from: string | null, to: string | null): 'same' | 'adjacent' | 'relative' | 'boost' | 'clash' | 'unknown' {
  const a = parseCamelot(from)
  const b = parseCamelot(to)
  if (!a || !b) return 'unknown'
  const d = (((b.n - a.n) % 12) + 12) % 12
  if (d === 0 && a.l === b.l) return 'same'
  if (d === 0) return 'relative'
  if ((d === 1 || d === 11) && a.l === b.l) return 'adjacent'
  if (d === 2 && a.l === b.l) return 'boost'
  return 'clash'
}

/** Smallest tempo change (%) to play `bpm` at `target`, allowing half and double time. */
export function tempoGap(bpm: number, target: number): number {
  if (!(bpm > 0) || !(target > 0)) return Infinity
  return Math.min(...[1, 0.5, 2].map((m) => Math.abs((target * m) / bpm - 1) * 100))
}

export function scoreTrack(t: QueueTrack, ctx: QueueContext, rng: () => number = Math.random): Scored {
  const reasons: string[] = []
  let score = 0

  // Tempo
  if (ctx.playingBpm > 0) {
    const gap = tempoGap(t.bpm, ctx.playingBpm)
    if (gap === Infinity) score -= 1
    else if (gap <= 2) { score += 3; reasons.push('Tempo match') }
    else if (gap <= 6) { score += 3 - ((gap - 2) / 4) * 2; reasons.push(`Tempo ${gap.toFixed(0)} % away`) }
    else if (gap <= 10) score += 0.5
    else if (gap <= 16) score -= 2
    else score -= 6
  }

  // Key
  const rel = keyRelation(ctx.current?.camelot ?? null, t.camelot)
  if (rel === 'same') { score += 2.5; reasons.push(`Same key ${t.camelot}`) }
  else if (rel === 'adjacent' || rel === 'relative') { score += 2; reasons.push(`Key fits ${ctx.current?.camelot}→${t.camelot}`) }
  else if (rel === 'boost') { score += 0.75; reasons.push(`Energy key step ${t.camelot}`) }
  else if (rel === 'clash') score -= 1.5

  // Energy: aim a little above the current track.
  if (t.energy !== null && ctx.current?.energy !== null && ctx.current?.energy !== undefined) {
    const target = Math.min(1, ctx.current.energy + 0.04)
    const miss = Math.abs(t.energy - target)
    score += Math.max(-1, 1.5 - miss * 6)
    if (t.energy > ctx.current.energy + 0.02 && miss < 0.1) reasons.push('Builds energy')
  }

  // Taste
  if (t.favourite) { score += 2.5; reasons.unshift('Favourite') }
  if (t.plays > 0) {
    const skipRate = t.skips / t.plays
    score += Math.log1p(t.plays - t.skips) * 0.6 - skipRate * 3
    if (skipRate >= 0.5) reasons.push('Often skipped')
    else if (t.plays - t.skips >= 3) reasons.push('You play this a lot')
  } else {
    score += 0.3
    reasons.push('Not played yet')
  }

  // A little variety so the same library does not give the same set every time.
  score += rng() * 0.6
  return { track: t, score, reasons }
}

/** Whether a track is blocked as a recent repeat. */
export function isRecent(t: QueueTrack, ctx: QueueContext, librarySize: number): boolean {
  if (ctx.recent.slice(0, repeatWindow(librarySize)).includes(t.id)) return true
  return t.lastPlayed !== null && ctx.now - t.lastPlayed < REPEAT_MINUTES * 60_000
}

/** Best next track, or null if the library has nothing left to play. */
export function pickNext(library: QueueTrack[], ctx: QueueContext, rng: () => number = Math.random): Scored | null {
  const open = library.filter((t) => !ctx.exclude.has(t.id) && t.id !== ctx.current?.id)
  if (!open.length) return null
  let pool = open.filter((t) => !isRecent(t, ctx, library.length))
  if (!pool.length) {
    // Everything was played recently: fall back to the least recently played songs.
    const sorted = [...open].sort((a, b) => (a.lastPlayed ?? 0) - (b.lastPlayed ?? 0))
    pool = sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 2)))
  }
  let best: Scored | null = null
  for (const t of pool) {
    const s = scoreTrack(t, ctx, rng)
    if (!best || s.score > best.score) best = s
  }
  return best
}

/**
 * Extends a queue to `size` songs. Each pick follows the previous one, and
 * the playing BPM carries through (Automix beatmatches to it).
 */
export function fillQueue(library: QueueTrack[], ctx: QueueContext, size: number, rng: () => number = Math.random): Scored[] {
  const out: Scored[] = []
  const exclude = new Set(ctx.exclude)
  let current = ctx.current
  const playingBpm = ctx.playingBpm > 0 ? ctx.playingBpm : current?.bpm ?? 0
  while (exclude.size < library.length + 1 && out.length < size) {
    const next = pickNext(library, { ...ctx, current, playingBpm, exclude }, rng)
    if (!next) break
    out.push(next)
    exclude.add(next.track.id)
    current = next.track
  }
  return out
}

/** Seeded random source (mulberry32) for repeatable tests. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
