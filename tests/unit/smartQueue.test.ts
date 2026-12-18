import { describe, expect, it } from 'vitest'
import { fillQueue, keyRelation, pickNext, scoreTrack, seededRandom, tempoGap, type QueueContext, type QueueTrack } from '../../src/queue/smartQueue'

const track = (id: string, p: Partial<QueueTrack> = {}): QueueTrack => ({
  id, name: id, bpm: 124, camelot: '8A', energy: 0.5, favourite: false, plays: 0, skips: 0, lastPlayed: null, ...p,
})
const ctx = (p: Partial<QueueContext> = {}): QueueContext => ({
  current: track('now', { bpm: 124, camelot: '8A', energy: 0.5 }), playingBpm: 124, recent: [], exclude: new Set(), now: 1e12, ...p,
})
const noRandom = () => 0

describe('keyRelation', () => {
  it('classifies Camelot moves', () => {
    expect(keyRelation('8A', '8A')).toBe('same')
    expect(keyRelation('8A', '9A')).toBe('adjacent')
    expect(keyRelation('12A', '1A')).toBe('adjacent')
    expect(keyRelation('8A', '8B')).toBe('relative')
    expect(keyRelation('8A', '10A')).toBe('boost')
    expect(keyRelation('8A', '3B')).toBe('clash')
    expect(keyRelation(null, '3B')).toBe('unknown')
  })
})

describe('tempoGap', () => {
  it('allows half and double time', () => {
    expect(tempoGap(62, 124)).toBeCloseTo(0, 9)
    expect(tempoGap(128, 124)).toBeCloseTo(3.125, 3)
    expect(tempoGap(0, 124)).toBe(Infinity)
  })
})

describe('scoreTrack', () => {
  it('prefers tempo and key matches', () => {
    const good = scoreTrack(track('a', { bpm: 125, camelot: '9A' }), ctx(), noRandom).score
    const offKey = scoreTrack(track('b', { bpm: 125, camelot: '3B' }), ctx(), noRandom).score
    const offTempo = scoreTrack(track('c', { bpm: 150, camelot: '9A' }), ctx(), noRandom).score
    expect(good).toBeGreaterThan(offKey)
    expect(good).toBeGreaterThan(offTempo)
  })
  it('prefers favourites and songs that are played through, and avoids skipped songs', () => {
    const plain = scoreTrack(track('a'), ctx(), noRandom).score
    const fav = scoreTrack(track('b', { favourite: true }), ctx(), noRandom).score
    const loved = scoreTrack(track('c', { plays: 6, skips: 0 }), ctx(), noRandom).score
    const skipped = scoreTrack(track('d', { plays: 4, skips: 4 }), ctx(), noRandom).score
    expect(fav).toBeGreaterThan(plain)
    expect(loved).toBeGreaterThan(skipped)
    expect(skipped).toBeLessThan(plain)
  })
  it('says why a song was picked', () => {
    const r = scoreTrack(track('a', { favourite: true, camelot: '8A', bpm: 124 }), ctx(), noRandom)
    expect(r.reasons).toContain('Favourite')
    expect(r.reasons).toContain('Tempo match')
    expect(r.reasons).toContain('Same key 8A')
  })
})

describe('pickNext and fillQueue', () => {
  const lib = Array.from({ length: 12 }, (_, i) => track(`t${i}`, { bpm: 118 + i, camelot: `${(i % 12) + 1}A`, energy: 0.3 + i * 0.03 }))

  it('never repeats a recently played song', () => {
    const recent = ['t5', 't6', 't7']
    for (let seed = 1; seed < 30; seed++) {
      const r = pickNext(lib, ctx({ recent }), seededRandom(seed))
      expect(recent).not.toContain(r!.track.id)
    }
  })
  it('skips songs played in the last 45 minutes', () => {
    const now = 1e12
    const played = lib.map((t, i) => (i < 11 ? { ...t, lastPlayed: now - 10 * 60_000 } : t))
    expect(pickNext(played, ctx({ now }), seededRandom(3))!.track.id).toBe('t11')
  })
  it('still finds something when everything was played recently', () => {
    const now = 1e12
    const played = lib.map((t, i) => ({ ...t, lastPlayed: now - (i + 1) * 60_000 }))
    expect(pickNext(played, ctx({ now }), seededRandom(3))).not.toBeNull()
  })
  it('fills a queue without duplicates or excluded songs, each pick following the last', () => {
    const q = fillQueue(lib, ctx({ exclude: new Set(['t0']) }), 5, seededRandom(7))
    const ids = q.map((s) => s.track.id)
    expect(ids).toHaveLength(5)
    expect(new Set(ids).size).toBe(5)
    expect(ids).not.toContain('t0')
  })
  it('keeps the tempo near the playing BPM', () => {
    const wide = [...lib, track('fast', { bpm: 174, camelot: '8A' }), track('slow', { bpm: 90, camelot: '8A' })]
    const q = fillQueue(wide, ctx({ playingBpm: 124 }), 5, seededRandom(11))
    for (const s of q) expect(tempoGap(s.track.bpm, 124)).toBeLessThan(6)
  })
  it('is repeatable with the same seed', () => {
    const a = fillQueue(lib, ctx(), 5, seededRandom(42)).map((s) => s.track.id)
    const b = fillQueue(lib, ctx(), 5, seededRandom(42)).map((s) => s.track.id)
    expect(a).toEqual(b)
  })
})
