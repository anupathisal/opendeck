/**
 * Milestone 5 audio-output tests: key lock and beat sync rendered through the
 * real deck players and key-lock processor in an OfflineAudioContext.
 */
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const deckMod = await import('/src/audio/deck.ts')
    const keyMod = await import('/src/audio/keyLock.ts')
    const syncMod = await import('/src/audio/sync.ts')
    const w = window as unknown as Record<string, unknown>
    const SR = 44100
    const tone = (ctx: BaseAudioContext, hz: number, seconds: number, amp = 0.5) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
      return b
    }
    /** Short 2 kHz bursts on every beat: easy to time, and pitched so key lock has work to do. */
    const clicks = (ctx: BaseAudioContext, bpm: number, firstBeat: number, seconds: number) => {
      const b = ctx.createBuffer(1, Math.round(seconds * SR), SR)
      const d = b.getChannelData(0)
      const len = Math.round(0.01 * SR)
      for (let t = firstBeat; t < seconds; t += 60 / bpm) {
        const s = Math.round(t * SR)
        for (let i = 0; i < len && s + i < d.length; i++) d[s + i] = 0.8 * Math.sin((2 * Math.PI * 2000 * i) / SR) * (1 - i / len)
      }
      return b
    }
    /** Onset times: first sample above a threshold after at least `gap` seconds of quiet-ish signal. */
    const onsets = (d: Float32Array, from: number, gap = 0.1, thr = 0.2) => {
      const out: number[] = []
      let last = -Infinity
      for (let i = Math.round(from * SR); i < d.length; i++) {
        if (Math.abs(d[i]) > thr) {
          if (i / SR - last > gap) out.push(i / SR)
          last = i / SR
        }
      }
      return out
    }
    const level = (d: Float32Array, hz: number, from = 0, to = d.length) => {
      const n = to - from
      const k = (n * hz) / SR
      const wv = (2 * Math.PI * k) / n
      const coeff = 2 * Math.cos(wv)
      let s1 = 0, s2 = 0
      for (let i = from; i < to; i++) { const s0 = d[i] + coeff * s1 - s2; s2 = s1; s1 = s0 }
      return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2))) / n
    }
    const keyDeck = async (ctx: BaseAudioContext, dest: AudioNode) => {
      await keyMod.loadKeyLock(ctx)
      const deck = new deckMod.DeckPlayer(ctx)
      deck.output.connect(dest)
      const host = new keyMod.KeyLockHost(ctx, deck.output)
      return { deck, host }
    }
    w.S = { SR, tone, clicks, onsets, level, keyDeck, DeckPlayer: deckMod.DeckPlayer, ...syncMod }
  })
})

test('key lock keeps the pitch when the tempo changes', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, tone, level, keyDeck } = (window as any).S
    const run = async (lock: boolean) => {
      const ctx = new OfflineAudioContext(1, SR, SR)
      const { deck, host } = await keyDeck(ctx, ctx.destination)
      deck.load(tone(ctx, 440, 3))
      deck.setKeyLock(lock, host)
      deck.setRate(1.08)
      deck.play(0)
      await host.flush()
      const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
      const a = Math.round(0.2 * SR), b = SR
      return { at440: level(out, 440, a, b), at475: level(out, 440 * 1.08, a, b), position: deck.position, expected: ctx.currentTime * 1.08 }
    }
    return { lock: await run(true), free: await run(false) }
  })
  // Key lock on: the 440 Hz tone stays at 440 Hz.
  expect(r.lock.at440).toBeGreaterThan(0.4)
  expect(r.lock.at475).toBeLessThan(0.05)
  // Key lock off: speed and pitch change together (440 x 1.08 = 475.2 Hz).
  expect(r.free.at475).toBeGreaterThan(0.4)
  expect(r.free.at440).toBeLessThan(0.05)
  // Either way the track advanced 1.08 s per second.
  expect(r.lock.position).toBeCloseTo(r.lock.expected, 4)
})

test('key lock at normal speed passes the track through unchanged', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, clicks, tone, keyDeck } = (window as any).S
    const ctx = new OfflineAudioContext(1, SR, SR)
    const { deck, host } = await keyDeck(ctx, ctx.destination)
    const src = clicks(ctx, 128, 0.05, 2)
    const t = tone(ctx, 300, 2, 0.1).getChannelData(0)
    src.getChannelData(0).forEach((v: number, i: number, a: Float32Array) => { a[i] = v + t[i] })
    deck.load(src)
    deck.setKeyLock(true, host)
    deck.seek(0.25)
    deck.play(0)
    await host.flush()
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    const ref = src.getChannelData(0)
    let m = 0
    for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i] - ref[i + Math.round(0.25 * SR)]))
    return m
  })
  expect(r).toBeLessThan(1e-4)
})

test('key-locked beats stay on time over 20 seconds (no drift)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, clicks, onsets, keyDeck } = (window as any).S
    const ctx = new OfflineAudioContext(1, 20 * SR, SR)
    const { deck, host } = await keyDeck(ctx, ctx.destination)
    deck.load(clicks(ctx, 120, 0.1, 30))
    deck.setKeyLock(true, host)
    deck.setRate(1.06)
    deck.play(0)
    await host.flush()
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    const found = onsets(out, 0)
    // Beat k of the track (at 0.1 + 0.5k s) should sound at (0.1 + 0.5k) / 1.06 s.
    const errors = found.map((t: number) => {
      const k = Math.round((t * 1.06 - 0.1) / 0.5)
      return Math.abs(t - (0.1 + 0.5 * k) / 1.06)
    })
    return { count: found.length, worst: Math.max(...errors), lastErr: errors[errors.length - 1] }
  })
  expect(r.count).toBeGreaterThan(40)
  expect(r.worst).toBeLessThan(0.01) // grains may shift up to ~9 ms
  expect(r.lastErr).toBeLessThan(0.01)
})

for (const lock of [false, true]) {
  test(`sync matches tempo and lines up the beats${lock ? ' with key lock on' : ''}`, async ({ page }) => {
    const r = await page.evaluate(async (lock) => {
      const { SR, clicks, onsets, keyDeck, DeckPlayer, syncTempo, alignBeats } = (window as any).S
      const ctx = new OfflineAudioContext(2, 8 * SR, SR)
      const merger = ctx.createChannelMerger(2)
      merger.connect(ctx.destination)
      const a = new DeckPlayer(ctx)
      a.output.connect(merger, 0, 0)
      const { deck: b, host } = await keyDeck(ctx, ctx.createGain())
      b.output.disconnect()
      b.output.connect(merger, 0, 1)
      const gridA = { bpm: 120, firstBeat: 0.1 }
      const gridB = { bpm: 126, firstBeat: 0.37 }
      a.load(clicks(ctx, gridA.bpm, gridA.firstBeat, 10))
      b.load(clicks(ctx, gridB.bpm, gridB.firstBeat, 10))
      b.setKeyLock(lock, host)
      a.setRate(1.02) // master plays at 122.4 BPM
      a.play(0)
      b.play(0)
      await host.flush()
      let pct = 0, jump = 0
      const at = (Math.round((1.3 * SR) / 128) * 128) / SR
      ctx.suspend(at).then(async () => {
        const s = syncTempo(gridB.bpm, gridA.bpm * a.rate)
        pct = s.pct
        b.setRate(1 + s.pct / 100)
        jump = alignBeats(a, gridA, b, gridB, s.multiple)
        await host.flush()
        ctx.resume()
      })
      const buf = await ctx.startRendering()
      const oa = onsets(buf.getChannelData(0), 2)
      const ob = onsets(buf.getChannelData(1), 2)
      const diffs = ob.map((t: number) => Math.min(...oa.map((u: number) => Math.abs(u - t))))
      const gaps = ob.slice(1).map((t: number, i: number) => t - ob[i])
      return { pct, jump, countA: oa.length, countB: ob.length, worstMs: Math.max(...diffs) * 1000, gaps }
    }, lock)
    expect(r.pct).toBeCloseTo((122.4 / 126 - 1) * 100, 6)
    expect(Math.abs(r.jump)).toBeLessThan(60 / 126 / 2 + 1e-9)
    expect(r.countB).toBeGreaterThan(10)
    expect(r.countB).toBe(r.countA)
    // Without key lock beats coincide to the sample; key lock grains may shift a few ms.
    expect(r.worstMs).toBeLessThan(lock ? 10 : 0.1)
    for (const g of r.gaps) expect(Math.abs(g - 60 / 122.4)).toBeLessThan(lock ? 0.02 : 0.0002)
  })
}

test('brake with key lock on still slows down and stops', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { SR, tone, keyDeck } = (window as any).S
    const ctx = new OfflineAudioContext(1, SR, SR)
    const { deck, host } = await keyDeck(ctx, ctx.destination)
    deck.load(tone(ctx, 440, 3))
    deck.setKeyLock(true, host)
    deck.play(0)
    let startPos = 0
    const at = (Math.round((0.2 * SR) / 128) * 128) / SR
    ctx.suspend(at).then(async () => { startPos = deck.position; deck.brake(0.5); await host.flush(); ctx.resume() })
    await host.flush()
    const out: Float32Array = (await ctx.startRendering()).getChannelData(0)
    let tail = 0
    for (let i = Math.round((at + 0.52) * SR); i < out.length; i++) tail = Math.max(tail, Math.abs(out[i]))
    return { tail, playing: deck.playing, position: deck.position, expected: startPos + 0.25 }
  })
  expect(r.tail).toBe(0)
  expect(r.playing).toBe(false)
  expect(Math.abs(r.position - r.expected)).toBeLessThan(0.01)
})
