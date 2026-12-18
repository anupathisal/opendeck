import { describe, expect, it } from 'vitest'
import { anchorGridAt, beatAt, beatsInRange, nudgeGrid, rescaleGrid, timeOfBeat } from '../../src/analysis/grid'

const g = { bpm: 120, firstBeat: 0.1 }

describe('beat grid', () => {
  it('converts between beats and time', () => {
    expect(timeOfBeat(g, 4)).toBeCloseTo(2.1)
    expect(beatAt(g, 2.1)).toBeCloseTo(4)
  })
  it('lists beats in a window', () => {
    expect(beatsInRange(g, 0, 1.2).map((b) => b.beat)).toEqual([0, 1, 2])
    expect(beatsInRange({ bpm: 0, firstBeat: 0 }, 0, 10)).toEqual([])
  })
  it('anchors a beat at a time, wrapping into one period', () => {
    expect(anchorGridAt(g, 10.37).firstBeat).toBeCloseTo(0.37)
  })
  it('nudges and wraps', () => {
    expect(nudgeGrid(g, -0.2).firstBeat).toBeCloseTo(0.4)
  })
  it('rescaling keeps the beat nearest the pivot in place', () => {
    const r = rescaleGrid(g, 125, 30.08) // beat 60 is at 30.1
    expect(r.bpm).toBe(125)
    const nearest = Math.round(beatAt(r, 30.1))
    expect(timeOfBeat(r, nearest)).toBeCloseTo(30.1, 6)
  })
})
