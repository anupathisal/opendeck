/**
 * Audio-output tests: render the real engine graph in an OfflineAudioContext
 * inside Chromium and measure the samples. These check sound, not buttons.
 */
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const engineMod = await import('/src/audio/engine.ts')
    const w = window as unknown as Record<string, unknown>
    const SR = 44100
    const tone = (ctx: BaseAudioContext, hz: number, seconds: number, amp = 0.5) => {
      const b = ctx.createBuffer(2, Math.round(seconds * SR), SR)
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c)
        for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
      }
      return b
    }
    const rms = (d: Float32Array, from = 0, to = d.length) => {
      let s = 0
      for (let i = from; i < to; i++) s += d[i] * d[i]
      return Math.sqrt(s / Math.max(1, to - from))
    }
    const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -999)
    // Goertzel: level of one frequency in a block.
    const level = (d: Float32Array, hz: number, from = 0, to = d.length) => {
      const n = to - from
      const k = Math.round((n * hz) / SR)
      const wv = (2 * Math.PI * k) / n
      const coeff = 2 * Math.cos(wv)
      let s1 = 0, s2 = 0
      for (let i = from; i < to; i++) { const s0 = d[i] + coeff * s1 - s2; s2 = s1; s1 = s0 }
      const power = s1 * s1 + s2 * s2 - coeff * s1 * s2
      return (2 * Math.sqrt(Math.max(0, power))) / n
    }
    w.T = { ...engineMod, SR, tone, rms, db, level }
  })
})

test('a deck plays its track bit-exact through a neutral channel', async ({ page }) => {
  const maxDiff = await page.evaluate(async () => {
    const { AudioEngine, SR, tone } = (window as any).T
    const ctx = new OfflineAudioContext(2, SR, SR)
    const e = new AudioEngine(ctx)
    e.setCrossfader(0, true)
    e.setMasterVolume(1, true)
    e.channels.A.setFader(1, true)
    const src = tone(ctx, 440, 1)
    e.decks.A.load(src)
    e.decks.A.play(0)
    const out = (await ctx.startRendering()).getChannelData(0)
    const ref = src.getChannelData(0)
    let m = 0
    for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i] - ref[i]))
    return m
  })
  expect(maxDiff).toBeLessThan(1e-3)
})

test('seek starts playback at the exact sample', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { AudioEngine, SR } = (window as any).T
    const ctx = new OfflineAudioContext(1, SR / 2, SR)
    const e = new AudioEngine(ctx)
    e.setCrossfader(0, true); e.setMasterVolume(1, true); e.channels.A.setFader(1, true)
    // A ramp: each sample's value encodes its own time.
    const b = ctx.createBuffer(1, 2 * SR, SR)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = i / d.length
    e.decks.A.load(b)
    e.decks.A.seek(1.25)
    e.decks.A.play(0)
    const out = (await ctx.startRendering()).getChannelData(0)
    return { first: out[0], expected: (1.25 * SR) / d.length, step: 1 / d.length }
  })
  expect(Math.abs(r.first - r.expected)).toBeLessThan(r.step * 2)
})

test('pause holds silence and resume continues from the same place', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { AudioEngine, SR, rms } = (window as any).T
    const ctx = new OfflineAudioContext(1, 2 * SR, SR)
    const e = new AudioEngine(ctx)
    e.setCrossfader(0, true); e.setMasterVolume(1, true); e.channels.A.setFader(1, true)
    const b = ctx.createBuffer(1, 4 * SR, SR)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = 0.1 + 0.8 * (i / d.length)
    e.decks.A.load(b)
    e.decks.A.play(0)
    ctx.suspend(0.5).then(() => { e.decks.A.pause(); ctx.resume() })
    ctx.suspend(1.0).then(() => { e.decks.A.play(); ctx.resume() })
    const out = (await ctx.startRendering()).getChannelData(0)
    const at = (t: number) => out[Math.round(t * SR)]
    return {
      silence: rms(out, Math.round(0.55 * SR), Math.round(0.95 * SR)),
      before: at(0.49),
      after: at(1.01),
      expectedAfter: 0.1 + 0.8 * ((0.51 * SR) / d.length),
      pos: e.decks.A.position,
    }
  })
  expect(r.silence).toBeLessThan(1e-6)
  expect(Math.abs(r.after - r.expectedAfter)).toBeLessThan(0.002)
  expect(r.pos).toBeGreaterThan(1.45) // 0.5 s + 1.0 s of play
})

test('crossfader ends silence the other deck; centre is -3 dB each', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { AudioEngine, SR, tone, level, db } = (window as any).T
    const render = async (pos: number) => {
      const ctx = new OfflineAudioContext(1, SR / 2, SR)
      const e = new AudioEngine(ctx)
      e.setMasterVolume(1, true)
      e.setCrossfader(pos, true)
      e.decks.A.load(tone(ctx, 440, 1, 0.5))
      e.decks.B.load(tone(ctx, 1000, 1, 0.5))
      e.decks.A.play(0); e.decks.B.play(0)
      const out = (await ctx.startRendering()).getChannelData(0)
      return { a: db(level(out, 440) / 0.5), b: db(level(out, 1000) / 0.5) }
    }
    return { left: await render(0), centre: await render(0.5), right: await render(1) }
  })
  expect(r.left.a).toBeGreaterThan(-0.2)
  expect(r.left.b).toBeLessThan(-60)
  expect(r.right.b).toBeGreaterThan(-0.2)
  expect(r.right.a).toBeLessThan(-60)
  expect(r.centre.a).toBeCloseTo(-3, 0)
  expect(r.centre.b).toBeCloseTo(-3, 0)
})

test('EQ kills and filter sweeps cut the right frequencies', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { AudioEngine, SR, tone, rms, db } = (window as any).T
    const measure = async (hz: number, setup: (e: any) => void) => {
      const ctx = new OfflineAudioContext(1, SR, SR)
      const e = new AudioEngine(ctx)
      e.setCrossfader(0, true); e.setMasterVolume(1, true)
      setup(e)
      e.decks.A.load(tone(ctx, hz, 1.2, 0.5))
      e.decks.A.play(0)
      const out = (await ctx.startRendering()).getChannelData(0)
      // Skip the first 0.2 s so filter settling does not count.
      return db(rms(out, Math.round(0.2 * SR)) / (0.5 / Math.SQRT2))
    }
    return {
      flat60: await measure(60, () => {}),
      lowKill60: await measure(60, (e) => e.channels.A.setEq('low', -40, true)),
      lowKill5k: await measure(5000, (e) => e.channels.A.setEq('low', -40, true)),
      midKill1k: await measure(1000, (e) => e.channels.A.setEq('mid', -40, true)),
      highKill8k: await measure(8000, (e) => e.channels.A.setEq('high', -40, true)),
      highKill60: await measure(60, (e) => e.channels.A.setEq('high', -40, true)),
      lp5k: await measure(5000, (e) => e.channels.A.setFilter(-0.8)),
      lp60: await measure(60, (e) => e.channels.A.setFilter(-0.3)),
      hp60: await measure(60, (e) => e.channels.A.setFilter(0.8)),
      trimPlus6: await measure(440, (e) => e.channels.A.setTrimDb(6, true)),
      fader50: await measure(440, (e) => e.channels.A.setFader(0.5, true)),
    }
  })
  expect(r.flat60).toBeCloseTo(0, 0)
  expect(r.lowKill60).toBeLessThan(-20)
  expect(r.lowKill5k).toBeGreaterThan(-1)
  expect(r.midKill1k).toBeLessThan(-20)
  expect(r.highKill8k).toBeLessThan(-20)
  expect(r.highKill60).toBeGreaterThan(-1)
  expect(r.lp5k).toBeLessThan(-20)
  expect(r.lp60).toBeGreaterThan(-1)
  expect(r.hp60).toBeLessThan(-20)
  expect(r.trimPlus6).toBeCloseTo(6, 0)
  expect(r.fader50).toBeCloseTo(-6, 0)
})

test('tempo +8% plays clicks 8% closer together', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { AudioEngine, SR } = (window as any).T
    const ctx = new OfflineAudioContext(1, 3 * SR, SR)
    const e = new AudioEngine(ctx)
    e.setCrossfader(0, true); e.setMasterVolume(1, true)
    const b = ctx.createBuffer(1, 4 * SR, SR)
    const d = b.getChannelData(0)
    for (let beat = 0; beat < 8; beat++) d[Math.round(beat * 0.5 * SR)] = 1 // 120 BPM clicks
    e.decks.A.load(b)
    e.decks.A.setRate(1.08)
    e.decks.A.play(0)
    const out = (await ctx.startRendering()).getChannelData(0)
    const onsets: number[] = []
    let last = -SR
    for (let i = 0; i < out.length; i++) if (out[i] > 0.3 && i - last > SR / 10) { onsets.push(i / SR); last = i }
    return onsets
  })
  expect(r.length).toBeGreaterThanOrEqual(6)
  const gaps = r.slice(1).map((t, i) => t - r[i])
  for (const g of gaps) expect(g).toBeCloseTo(0.5 / 1.08, 3)
})
