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
    deck.onEnded(() => ended++)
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
