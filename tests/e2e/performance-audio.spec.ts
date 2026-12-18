/**
 * Milestone 4 audio-output tests: loops, brake, effects and the cue bus are
 * rendered through the real engine in an OfflineAudioContext and the samples
 * are measured.
 */
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const engineMod = await import('/src/audio/engine.ts')
    const w = window as unknown as Record<string, unknown>
    const SR = 44100
    const setup = (seconds: number) => {
      const ctx = new OfflineAudioContext(1, Math.round(seconds * SR), SR)
      const e = new engineMod.AudioEngine(ctx)
      e.setCrossfader(0, true)
      e.setMasterVolume(1, true)
      e.channels.A.setFader(1, true)
      return { ctx, e }
    }
    /** A ramp: each sample's value encodes its own track time (value * len / SR). */
    const ramp = (ctx: BaseAudioContext, seconds: number) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = i / d.length
      return b
    }
    const tone = (ctx: BaseAudioContext, hz: number, seconds: number, amp = 0.5, until = seconds) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      for (let i = 0; i < Math.round(until * SR); i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
      return b
    }
    const rms = (d: Float32Array, from = 0, to = d.length) => {
      let s = 0
      for (let i = from; i < to; i++) s += d[i] * d[i]
      return Math.sqrt(s / Math.max(1, to - from))
    }
    const peak = (d: Float32Array, from: number, to: number) => {
      let m = 0
      for (let i = from; i < to; i++) m = Math.max(m, Math.abs(d[i]))
      return m
    }
    const level = (d: Float32Array, hz: number, from = 0, to = d.length) => {
      const n = to - from
      const k = Math.round((n * hz) / SR)
      const wv = (2 * Math.PI * k) / n
      const coeff = 2 * Math.cos(wv)
      let s1 = 0, s2 = 0
      for (let i = from; i < to; i++) { const s0 = d[i] + coeff * s1 - s2; s2 = s1; s1 = s0 }
      return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2))) / n
    }
    const at = (ctx: OfflineAudioContext, seconds: number, fn: () => void) => {
      // Offline suspends snap to 128-frame render quanta.
      const t = (Math.round((seconds * SR) / 128) * 128) / SR
      ctx.suspend(t).then(() => { fn(); ctx.resume() })
    }
    w.P = { SR, setup, ramp, tone, rms, peak, level, at }
  })
})

test('a beat loop repeats the exact samples of its region', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, ramp } = (window as any).P
    const { ctx, e } = setup(1)
    const buf = ramp(ctx, 2)
    const len = buf.length
    e.decks.A.load(buf)
    e.decks.A.seek(0.5)
    e.decks.A.play(0)
    e.decks.A.setLoop(0.5, 0.75)
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    let worst = 0, checked = 0, wraps = 0, prev = 0
    for (let i = 0; i < out.length; i++) {
      const got = (out[i] * len) / SR
      if (got < prev - 0.1) wraps++
      prev = got
      const expected = 0.5 + ((i / SR) % 0.25)
      // Skip the samples right at a wrap, where interpolation blends the ends.
      const phase = (i / SR) % 0.25
      if (phase < 3 / SR || phase > 0.25 - 3 / SR) continue
      worst = Math.max(worst, Math.abs(got - expected))
      checked++
    }
    return { worstSamples: worst * SR, checked, wraps, inLoop: e.decks.A.loop?.active }
  })
  expect(r.checked).toBeGreaterThan(40000)
  expect(r.wraps).toBe(3) // 1 s of a 0.25 s loop wraps 3 times
  expect(r.worstSamples).toBeLessThan(1.5)
  expect(r.inLoop).toBe(true)
})

test('exiting a loop carries on playing forward from where it was', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, ramp, at } = (window as any).P
    const { ctx, e } = setup(1)
    const buf = ramp(ctx, 2)
    e.decks.A.load(buf)
    e.decks.A.seek(0.5)
    e.decks.A.play(0)
    e.decks.A.setLoop(0.5, 0.75)
    let exitCtx = 0, exitPos = 0
    at(ctx, 0.4, () => { exitCtx = ctx.currentTime; exitPos = e.decks.A.position; e.decks.A.exitLoop() })
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    const i = Math.round(0.9 * SR)
    return {
      exitPos,
      got: (out[i] * buf.length) / SR,
      expected: exitPos + (i / SR - exitCtx),
      reported: e.decks.A.position,
      reportedExpected: exitPos + (1 - exitCtx),
    }
  })
  expect(r.exitPos).toBeGreaterThan(0.6) // 0.5 + 0.4 mod 0.25 = 0.65
  expect(r.exitPos).toBeLessThan(0.7)
  expect(r.got).toBeGreaterThan(0.75) // past the old loop end: no longer looping
  expect(Math.abs(r.got - r.expected) * 44100).toBeLessThan(2)
  expect(Math.abs(r.reported - r.reportedExpected)).toBeLessThan(0.005)
})

test('brake slows the track to a stop and falls silent', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, ramp, at, peak } = (window as any).P
    const { ctx, e } = setup(1.2)
    const buf = ramp(ctx, 3)
    const len = buf.length
    e.decks.A.load(buf)
    e.decks.A.play(0)
    let startCtx = 0, startPos = 0
    at(ctx, 0.2, () => { startCtx = ctx.currentTime; startPos = e.decks.A.position; e.decks.A.brake(0.5) })
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    const speed = (t: number) => {
      const i = Math.round(t * SR)
      return ((out[i + 200] - out[i]) * len) / 200 // track seconds per output second
    }
    let last = 0
    for (let i = out.length - 1; i >= 0; i--) if (out[i] !== 0) { last = i; break }
    return {
      speedBefore: speed(0.1),
      speedEarly: speed(startCtx + 0.05),
      speedLate: speed(startCtx + 0.4),
      finalTrackTime: (out[last] * len) / SR,
      expectedFinal: startPos + 0.5 / 2, // linear ramp from rate 1 to 0 over 0.5 s
      silentAfter: peak(out, Math.round((startCtx + 0.52) * SR), out.length),
      playing: e.decks.A.playing,
      position: e.decks.A.position,
    }
  })
  expect(r.speedBefore).toBeCloseTo(1, 2)
  expect(r.speedEarly).toBeGreaterThan(0.8)
  expect(r.speedLate).toBeLessThan(0.3)
  expect(Math.abs(r.finalTrackTime - r.expectedFinal)).toBeLessThan(0.01)
  expect(r.silentAfter).toBe(0)
  expect(r.playing).toBe(false)
  expect(Math.abs(r.position - r.expectedFinal)).toBeLessThan(0.01)
})

test('echo repeats on the beat and each repeat decays by the feedback', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, peak } = (window as any).P
    const run = async (on: boolean) => {
      const { ctx, e } = setup(1.5)
      const b = ctx.createBuffer(1, Math.round(1.5 * SR), SR)
      b.getChannelData(0)[Math.round(0.1 * SR)] = 0.5
      e.decks.A.load(b)
      e.channels.A.fx.setTempo(120) // one beat = 0.5 s
      e.channels.A.fx.set({ type: 'echo', on, mix: 0.5, param: 0.5, beats: 1 })
      e.decks.A.play(0)
      const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
      const win = (t: number) => peak(out, Math.round((t - 0.01) * SR), Math.round((t + 0.01) * SR))
      return { dry: win(0.1), echo1: win(0.6), echo2: win(1.1), between: win(0.35) }
    }
    return { on: await run(true), off: await run(false) }
  })
  expect(r.on.dry).toBeCloseTo(0.5, 2)
  expect(r.on.echo1).toBeCloseTo(0.25, 2) // click * mix
  expect(r.on.echo2).toBeCloseTo(0.25 * 0.45, 2) // * feedback (param * 0.9)
  expect(r.on.between).toBeLessThan(1e-4)
  expect(r.off.dry).toBeCloseTo(0.5, 2)
  expect(r.off.echo1).toBeLessThan(1e-4)
})

test('reverb leaves a tail after the sound stops, only when on', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, tone, rms } = (window as any).P
    const run = async (on: boolean) => {
      const { ctx, e } = setup(1.2)
      e.decks.A.load(tone(ctx, 440, 1.2, 0.5, 0.3))
      e.channels.A.fx.set({ type: 'reverb', on, mix: 1, param: 0.3 })
      e.decks.A.play(0)
      const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
      return 20 * Math.log10(rms(out, Math.round(0.5 * SR), Math.round(1.0 * SR)) + 1e-12)
    }
    return { onDb: await run(true), offDb: await run(false) }
  })
  expect(r.onDb).toBeGreaterThan(-40)
  expect(r.offDb).toBeLessThan(-100)
})

test('filter effect cuts high frequencies', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, tone, level } = (window as any).P
    const run = async (on: boolean) => {
      const { ctx, e } = setup(1)
      e.decks.A.load(tone(ctx, 5000, 1))
      e.channels.A.fx.set({ type: 'filter', on, mix: 1, param: 0 })
      e.decks.A.play(0)
      const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
      return level(out, 5000, Math.round(0.2 * SR), Math.round(1 * SR))
    }
    return { on: await run(true), off: await run(false) }
  })
  expect(r.off).toBeCloseTo(0.5, 2)
  expect(20 * Math.log10(r.on / r.off)).toBeLessThan(-12)
})

test('cue sends the deck to the headphone bus before the fader and crossfader', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, tone, rms } = (window as any).P
    const run = async (cue: boolean) => {
      const { ctx, e } = setup(0.5)
      e.setMasterVolume(0, true)
      e.setCrossfader(1, true) // all the way to deck B
      e.channels.A.setFader(0, true)
      e.cueBus.connect(ctx.destination)
      e.channels.A.setCue(cue)
      e.decks.A.load(tone(ctx, 440, 0.5))
      e.decks.A.play(0)
      const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
      return rms(out, Math.round(0.05 * SR), out.length)
    }
    return { on: await run(true), off: await run(false) }
  })
  expect(r.on).toBeCloseTo(0.5 / Math.SQRT2, 2)
  expect(r.off).toBeLessThan(1e-6)
})
