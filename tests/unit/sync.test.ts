import { describe, expect, it } from 'vitest'
import { alignBeats, beatsAt, phaseCorrection, rangeFor, syncTempo } from '../../src/audio/sync'

describe('syncTempo', () => {
  it('matches the master playing BPM', () => {
    const r = syncTempo(124, 128)
    expect(r.multiple).toBe(1)
    expect(124 * (1 + r.pct / 100)).toBeCloseTo(128, 9)
  })
  it('uses double time when that is the smaller change', () => {
    const r = syncTempo(70, 142)
    expect(r.multiple).toBe(0.5)
    expect(70 * (1 + r.pct / 100)).toBeCloseTo(71, 9)
  })
  it('uses half time when that is the smaller change', () => {
    const r = syncTempo(174, 88)
    expect(r.multiple).toBe(2)
    expect(174 * (1 + r.pct / 100)).toBeCloseTo(176, 9)
  })
})

describe('rangeFor', () => {
  it('keeps the current range when it fits', () => expect(rangeFor(3, 8)).toBe(8))
  it('widens to the smallest range that fits', () => expect(rangeFor(-11, 8)).toBe(16))
  it('gives up beyond 50 %', () => expect(rangeFor(60, 8)).toBeNull())
})

describe('phaseCorrection', () => {
  const master = { bpm: 120, firstBeat: 0.1 }
  const slave = { bpm: 120, firstBeat: 0.3 }
  it('moves the slave the short way onto the master beat', () => {
    // Master is 0.25 beats past a beat; slave is 0.65 beats past one.
    const c = phaseCorrection(0.1 + 0.125, master, 0.3 + 0.325, slave)
    expect(c).toBeCloseTo(-0.2, 9) // back 0.4 beats (0.2 s), not forward 0.6
    const after = beatsAt(0.3 + 0.325 + c, slave) % 1
    expect(after).toBeCloseTo(0.25, 9)
  })
  it('is zero when already in phase', () => {
    expect(phaseCorrection(1.1, master, 2.3, slave)).toBeCloseTo(0, 9)
  })
  it('respects half/double time', () => {
    // Slave counts two beats per master beat.
    const c = phaseCorrection(0.1 + 0.25, master, 0.3, { bpm: 240, firstBeat: 0.3 }, 2)
    expect(Math.abs(c)).toBeCloseTo(0, 9) // master half-way through a beat = slave on a beat
  })
})

describe('alignBeats', () => {
  it('seeks the slave and never before the start of the track', () => {
    let pos = 0.05
    const slave = { get position() { return pos }, duration: 100, seek: (t: number) => { pos = t } }
    const master = { position: 0.1 + 0.4, duration: 100, seek: () => {} }
    alignBeats(master, { bpm: 120, firstBeat: 0.1 }, slave, { bpm: 120, firstBeat: 0 })
    expect(pos).toBeGreaterThanOrEqual(0)
    expect(beatsAt(pos, { bpm: 120, firstBeat: 0 }) % 1).toBeCloseTo(0.8, 9)
  })
})

describe('alignBeats reads both decks at one clock instant', () => {
  it('uses positionAt(now) when given, so a clock step between reads cannot skew the jump', () => {
    let clock = 0
    // Both decks play at rate 1; the slave starts 0.1 s behind the master's beat phase.
    const mk = (offset: number) => ({
      position: 0, duration: 100, seeks: [] as number[],
      positionAt(t: number) { return offset + t },
      get pos() { return offset + clock },
      seek(s: number) { this.seeks.push(s) },
    })
    const master = mk(10)
    const slave = mk(9.9)
    Object.defineProperty(master, 'position', { get: () => master.pos })
    let reads = 0
    Object.defineProperty(slave, 'position', { get: () => { reads++; return slave.pos } })
    clock = 1
    const corr = alignBeats(master, { bpm: 120, firstBeat: 0 }, slave, { bpm: 120, firstBeat: 0 }, 1, 1)
    expect(corr).toBeCloseTo(0.1, 6)
    expect(reads).toBe(1) // only for applying the jump
  })
})
