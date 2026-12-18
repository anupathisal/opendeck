import { beforeEach, describe, expect, it } from 'vitest'
import { DeckPlayer } from '../../src/audio/deck'
import { FakeContext, fakeBuffer } from './fakeAudio'

let ctx: FakeContext
let deck: DeckPlayer

beforeEach(() => {
  ctx = new FakeContext()
  deck = new DeckPlayer(ctx as unknown as BaseAudioContext)
  deck.load(fakeBuffer(100))
})

describe('DeckPlayer transport', () => {
  it('starts paused at zero after loading', () => {
    expect(deck.playing).toBe(false)
    expect(deck.position).toBe(0)
    expect(deck.duration).toBe(100)
  })

  it('advances position with the audio clock while playing', () => {
    deck.play()
    ctx.currentTime = 2.5
    expect(deck.position).toBeCloseTo(2.5)
  })

  it('pause freezes position, play resumes from it', () => {
    deck.play()
    ctx.currentTime = 3
    deck.pause()
    ctx.currentTime = 10
    expect(deck.position).toBeCloseTo(3)
    deck.play()
    expect(ctx.sources.at(-1)!.started).toEqual({ when: 10, offset: 3 })
    ctx.currentTime = 11
    expect(deck.position).toBeCloseTo(4)
  })

  it('a rate change before a scheduled start keeps the start time and offset', () => {
    // Automix schedules the incoming deck a little ahead, then may set its tempo before it starts.
    ctx.currentTime = 1
    deck.seek(10)
    deck.play(1.5)
    deck.setRate(1.25)
    expect(deck.position).toBeCloseTo(10)
    ctx.currentTime = 1.5
    expect(deck.position).toBeCloseTo(10)
    ctx.currentTime = 2.5
    expect(deck.position).toBeCloseTo(11.25)
  })

  it('stop returns to the start', () => {
    deck.play()
    ctx.currentTime = 5
    deck.stop()
    expect(deck.playing).toBe(false)
    expect(deck.position).toBe(0)
  })

  it('seek while playing restarts the source at the new offset', () => {
    deck.play()
    ctx.currentTime = 1
    deck.seek(42)
    expect(deck.playing).toBe(true)
    expect(ctx.sources[0].stopped).toBe(true)
    expect(ctx.sources.at(-1)!.started!.offset).toBe(42)
    ctx.currentTime = 2
    expect(deck.position).toBeCloseTo(43)
  })

  it('clamps seeks to the track', () => {
    deck.seek(-5)
    expect(deck.position).toBe(0)
    deck.seek(500)
    expect(deck.position).toBe(100)
  })

  it('cue: paused sets the cue point, playing returns to it and pauses', () => {
    deck.seek(12)
    deck.cue()
    expect(deck.cuePoint).toBe(12)
    deck.play()
    ctx.currentTime = 4
    deck.cue()
    expect(deck.playing).toBe(false)
    expect(deck.position).toBe(12)
  })

  it('tempo changes keep the position continuous', () => {
    deck.play()
    ctx.currentTime = 10
    deck.setRate(1.08)
    expect(deck.position).toBeCloseTo(10)
    ctx.currentTime = 20
    expect(deck.position).toBeCloseTo(20.8)
    expect(ctx.sources.at(-1)!.playbackRate.value).toBeCloseTo(1.08)
  })

  it('reports the natural end of a track', () => {
    let ended = 0
    deck.onStop((reason) => { if (reason === 'end') ended++ })
    deck.play()
    ctx.currentTime = 100
    ctx.sources.at(-1)!.onended!()
    expect(ended).toBe(1)
    expect(deck.playing).toBe(false)
    expect(deck.position).toBe(100)
    deck.play() // restarts from the top
    expect(ctx.sources.at(-1)!.started!.offset).toBe(0)
  })

  it('does nothing without a track', () => {
    deck.eject()
    deck.play()
    expect(deck.playing).toBe(false)
  })
})

describe('DeckPlayer loops', () => {
  it('wraps the playhead inside an active loop', () => {
    deck.seek(10)
    deck.play()
    deck.setLoop(10, 12)
    ctx.currentTime = 5 // 5 s of play = 2.5 loops
    expect(deck.position).toBeCloseTo(11)
    const src = ctx.sources.at(-1)!
    expect(src.loop).toBe(true)
    expect(src.loopStart).toBe(10)
    expect(src.loopEnd).toBe(12)
  })

  it('exiting a loop continues from the wrapped position', () => {
    deck.seek(10)
    deck.play()
    deck.setLoop(10, 12)
    ctx.currentTime = 5
    deck.exitLoop()
    expect(deck.position).toBeCloseTo(11)
    expect(ctx.sources.at(-1)!.loop).toBe(false)
    ctx.currentTime = 7
    expect(deck.position).toBeCloseTo(13)
  })

  it('reloop jumps back to the loop start', () => {
    deck.setLoop(20, 24)
    deck.exitLoop()
    deck.seek(50)
    deck.reloop()
    expect(deck.position).toBe(20)
    expect(deck.loop?.active).toBe(true)
  })

  it('seeking outside the loop releases it but keeps the points', () => {
    deck.setLoop(20, 24)
    deck.seek(60)
    expect(deck.loop).toEqual({ start: 20, end: 24, active: false })
  })

  it('setting a loop elsewhere jumps into it', () => {
    deck.seek(5)
    deck.setLoop(30, 32)
    expect(deck.position).toBe(30)
  })

  it('ignores loops shorter than 10 ms', () => {
    deck.setLoop(10, 10.005)
    expect(deck.loop).toBeNull()
  })
})

describe('DeckPlayer bend and brake', () => {
  it('pitch bend speeds up without breaking position continuity', () => {
    deck.play()
    ctx.currentTime = 2
    deck.setBend(0.04)
    expect(deck.position).toBeCloseTo(2)
    ctx.currentTime = 3
    expect(deck.position).toBeCloseTo(3.04)
    deck.setBend(0)
    ctx.currentTime = 4
    expect(deck.position).toBeCloseTo(4.04)
  })

  it('brake integrates a linear slow-down and reports a brake stop', () => {
    const reasons: string[] = []
    deck.onStop((r) => reasons.push(r))
    deck.seek(10)
    deck.play()
    deck.brake(2)
    ctx.currentTime = 1
    expect(deck.position).toBeCloseTo(10 + 1 - 1 / 4) // r0 (t - t^2 / 2T)
    ctx.currentTime = 2
    expect(deck.position).toBeCloseTo(11) // r0 * T / 2
    ctx.sources.at(-1)!.onended!()
    expect(deck.playing).toBe(false)
    expect(deck.position).toBeCloseTo(11)
    expect(reasons).toEqual(['brake'])
  })
})
