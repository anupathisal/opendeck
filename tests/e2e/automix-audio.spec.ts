/**
 * Milestone 6 audio-output tests: Automix transitions rendered through the
 * real engine. Each channel's output is tapped separately so the incoming and
 * outgoing decks can be measured on their own.
 */
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const engineMod = await import('/src/audio/engine.ts')
    const plan = await import('/src/automix/plan.ts')
    const exec = await import('/src/automix/execute.ts')
    const w = window as unknown as Record<string, unknown>
    const SR = 44100
    /** Engine with each channel also routed to its own output channel (master muted). */
    const setup = (seconds: number) => {
      const ctx = new OfflineAudioContext(2, Math.round(seconds * SR), SR)
      const e = new engineMod.AudioEngine(ctx)
      e.setMasterVolume(0, true)
      e.setCrossfader(0, true)
      e.channels.A.setFader(1, true)
      e.channels.B.setFader(1, true)
      const merger = ctx.createChannelMerger(2)
      e.channels.A.output.connect(merger, 0, 0)
      e.channels.B.output.connect(merger, 0, 1)
      merger.connect(ctx.destination)
      return { ctx, e }
    }
    const tone = (ctx: BaseAudioContext, hz: number, seconds: number, amp = 0.5) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
      return b
    }
    const clicks = (ctx: BaseAudioContext, bpm: number, firstBeat: number, seconds: number) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      for (let t = firstBeat; t < seconds; t += 60 / bpm) {
        const s = Math.round(t * SR)
        for (let i = 0; i < 64 && s + i < d.length; i++) d[s + i] = 0.8 * (1 - i / 64)
      }
      return b
    }
    const rms = (d: Float32Array, from: number, to: number) => {
      let s = 0
      for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) s += d[i] * d[i]
      return Math.sqrt(s / Math.max(1, Math.round(to * SR) - Math.round(from * SR)))
    }
    const onsets = (d: Float32Array, from: number, to: number) => {
      const out: number[] = []
      let last = -1
      // Clicks are sudden jumps; the 60 Hz bass changes by under 0.003 per sample.
      for (let i = Math.max(1, Math.round(from * SR)); i < Math.min(d.length, Math.round(to * SR)); i++) {
        const jump = Math.abs(d[i] - d[i - 1]) > 0.05
        if (jump && i / SR - last > 0.1) out.push(i / SR)
        if (jump) last = i / SR
      }
      return out
    }
    w.M = { SR, setup, tone, clicks, rms, onsets, ...plan, ...exec }
  })
})

test('the automated crossfade is equal-power and lands exactly on schedule', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { setup, tone, rms } = (window as any).M
    const { ctx, e } = setup(2)
    e.decks.A.load(tone(ctx, 440, 2))
    e.decks.B.load(tone(ctx, 440, 2))
    e.decks.A.play(0)
    e.decks.B.play(0)
    e.automateCrossfader(0, 1, 0.5, 1)
    const buf = await ctx.startRendering()
    const a = buf.getChannelData(0), b = buf.getChannelData(1)
    const full = 0.5 / Math.SQRT2
    return {
      before: [rms(a, 0.1, 0.45) / full, rms(b, 0.1, 0.45) / full],
      middle: [rms(a, 0.98, 1.02) / full, rms(b, 0.98, 1.02) / full],
      after: [rms(a, 1.55, 1.95) / full, rms(b, 1.55, 1.95) / full],
    }
  })
  expect(r.before[0]).toBeCloseTo(1, 2)
  expect(r.before[1]).toBeLessThan(0.001)
  expect(r.middle[0]).toBeCloseTo(Math.SQRT1_2, 1)
  expect(r.middle[1]).toBeCloseTo(Math.SQRT1_2, 1)
  // Constant power: the two gains squared add to one in the middle.
  expect(r.middle[0] ** 2 + r.middle[1] ** 2).toBeCloseTo(1, 1)
  expect(r.after[0]).toBeLessThan(0.001)
  expect(r.after[1]).toBeCloseTo(1, 2)
})

test('a beatmatched transition starts the new track on the beat and swaps the bass half-way', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, setup, clicks, tone, rms, onsets, planTransition, scheduleTransition } = (window as any).M
    const { ctx, e } = setup(16)
    // Outgoing: 120 BPM clicks plus a 60 Hz bass line. Incoming: 125 BPM clicks plus 60 Hz bass.
    const mix = (c: AudioBuffer, bass: AudioBuffer) => {
      const d = c.getChannelData(0), b = bass.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] += b[i]
      return c
    }
    const outBuf = mix(clicks(ctx, 120, 0.05, 20), tone(ctx, 60, 20, 0.3))
    const inBuf = mix(clicks(ctx, 125, 0.21, 20), tone(ctx, 60, 20, 0.3))
    e.decks.A.load(outBuf)
    e.decks.B.load(inBuf)
    const out = { duration: 20, bpm: 120, firstBeat: 0.05, bands: null }
    const inc = { duration: 20, bpm: 125, firstBeat: 0.21, bands: null }
    const plan = planTransition(out, inc, 1, { mode: 'beatmatched', seconds: 8, bars: 2 })
    // Play the outgoing deck from 4 s before the mix point; the incoming deck matches 120 BPM.
    e.decks.A.seek(plan.outStart - 4)
    e.decks.A.play(0)
    e.decks.B.setRate(120 / 125)
    const mixed = scheduleTransition(e, 'A', 'B', plan, { outGrid: { bpm: 120, firstBeat: 0.05 } })
    const buf = await ctx.startRendering()
    const a = buf.getChannelData(0), b = buf.getChannelData(1)
    const bOn = onsets(b, mixed.start - 0.01, mixed.end)
    const aOn = onsets(a, mixed.start - 0.01, mixed.end)
    const diffs = bOn.map((t: number) => Math.min(...aOn.map((u: number) => Math.abs(u - t))))
    const mid = (mixed.start + mixed.end) / 2
    const lowLevel = (d: Float32Array, from: number, to: number, hz = 60) => {
      // Bass level by Goertzel (the incoming deck plays at 120/125 speed, so its 60 Hz is 57.6 Hz).
      const n = Math.round((to - from) * SR), s0 = Math.round(from * SR)
      const k = (n * hz) / SR, wv = (2 * Math.PI * k) / n, c = 2 * Math.cos(wv)
      let s1 = 0, s2 = 0
      for (let i = s0; i < s0 + n; i++) { const x = d[i] + c * s1 - s2; s2 = s1; s1 = x }
      return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2))) / n
    }
    return {
      plan, start: mixed.start, length: mixed.end - mixed.start,
      firstIn: bOn[0], worstMs: Math.max(...diffs) * 1000, count: bOn.length,
      silentBefore: rms(b, 0, mixed.start - 0.01),
      // Bass of each deck relative to its own full level, before and after the swap.
      inBassBefore: lowLevel(b, mid - 0.9, mid - 0.15, 57.6) / lowLevel(a, mixed.start - 2, mixed.start - 0.1),
      inBassAfter: lowLevel(b, mid + 0.15, mixed.end - 0.05, 57.6),
      outBassAfter: lowLevel(a, mid + 0.15, mixed.end - 0.05),
      outBassBefore: lowLevel(a, mixed.start - 2, mixed.start - 0.1),
    }
  })
  expect(r.plan.beats).toBe(8)
  expect(r.length).toBeCloseTo(4, 6) // 2 bars at 120 BPM
  expect(r.silentBefore).toBe(0)
  // The incoming beats fall exactly on whole beats after the mix start (the very first is
  // at crossfader gain 0, so it is too quiet to detect).
  const k = (r.firstIn - r.start) / 0.5
  expect(Math.abs(k - Math.round(k)) * 0.5).toBeLessThan(0.0005)
  expect(r.count).toBeGreaterThanOrEqual(7)
  expect(r.worstMs).toBeLessThan(0.1) // every incoming beat on an outgoing beat
  expect(r.inBassBefore).toBeLessThan(0.05) // incoming bass killed until the swap
  expect(r.outBassAfter / r.outBassBefore).toBeLessThan(0.05) // outgoing bass killed after it
  expect(r.inBassAfter).toBeGreaterThan(0.05)
})
