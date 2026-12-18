/**
 * Milestone 9: phone behaviour, in the phone-sized touch project
 * (390 x 844, touch, mobile). Real iPhone checks are still needed by hand;
 * these cover what a browser can show: finger-sized controls, no zoom when
 * typing, no sideways scrolling, recovering from audio interruptions, and
 * keeping the screen on while music plays.
 */
import { expect, test, type Page } from '@playwright/test'
import { drumLoop } from '../unit/synth'
import { encodeWav } from './wav'

const drums = { name: 'drums-120.wav', mimeType: 'audio/wav', buffer: encodeWav(drumLoop(120, 20, 0.1)) }
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}

async function playDeckA(page: Page) {
  await page.getByTestId('tab-A').click()
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-play')).toBeEnabled({ timeout: 15000 })
  await page.getByTestId('deck-A-play').click()
  await expect.poll(() => page.evaluate(() => (window as any).__opendeck.engine.decks.A.position)).toBeGreaterThan(0.2)
}

const position = (page: Page) => page.evaluate(() => (window as any).__opendeck.engine.decks.A.position as number)
const ctxState = (page: Page) => page.evaluate(() => (window as any).__opendeck.engine.ctx.state as string)

test('every control is at least 44 px for a finger, and nothing scrolls sideways', async ({ page }) => {
  await start(page)
  for (const tab of ['A', 'mixer', 'B', 'library']) {
    await page.getByTestId(`tab-${tab}`).click()
    const problems = await page.evaluate(() => {
      const out: string[] = []
      for (const el of document.querySelectorAll<HTMLElement>('button, select, input, [role="tab"], [role="slider"]')) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height || el.closest('.hidden') || getComputedStyle(el).visibility === 'hidden') continue
        if ((el as HTMLInputElement).type === 'file') continue
        const isRange = (el as HTMLInputElement).type === 'range'
        // A slider's long side is its own; its thumb is enlarged separately.
        if (r.height < 43.5 || (!isRange && r.width < 43.5)) out.push(`${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`)
      }
      return out
    })
    expect(problems, `small controls on ${tab}`).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
})

test('text fields use 16 px text so iPhone Safari does not zoom in while typing', async ({ page }) => {
  await start(page)
  await page.getByTestId('tab-library').click()
  await page.getByTestId('library-tab-playlists').click()
  const sizes = await page.locator('input:not([type=range]):not([type=file]):visible, select:visible').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)))
  expect(sizes.length).toBeGreaterThan(0)
  for (const s of sizes) expect(s).toBeGreaterThanOrEqual(16)
  // YouTube Mode fields too (YouTube's player script is not needed for this).
  await page.route('https://www.youtube.com/**', (r) => r.abort())
  await page.getByTestId('mode-youtube').click()
  for (const id of ['yt-url-input', 'yt-key-input']) {
    expect(await page.getByTestId(id).evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16)
  }
})

test('after an interruption (call, Siri) the sound comes back by itself when it can', async ({ page }) => {
  await start(page)
  await playDeckA(page)
  await page.evaluate(() => (window as any).__opendeck.engine.ctx.suspend())
  // The app notices the pause and resumes straight away when the device allows it.
  await expect.poll(() => ctxState(page)).toBe('running')
  const p0 = await position(page)
  await page.waitForTimeout(500)
  expect((await position(page)) - p0).toBeGreaterThan(0.3)
  await expect(page.getByTestId('audio-resume')).toHaveCount(0)
})

test('when the device will not resume on its own, one tap brings the sound back', async ({ page }) => {
  await start(page)
  await playDeckA(page)
  // Behave like iOS during a call: resume() does nothing until the user taps.
  await page.evaluate(() => {
    const ctx = (window as any).__opendeck.engine.ctx as AudioContext
    const real = ctx.resume.bind(ctx)
    ;(window as any).__realResume = real
    ctx.resume = async () => { throw new DOMException('not allowed', 'NotAllowedError') }
    return ctx.suspend()
  })
  const banner = page.getByTestId('audio-resume')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Sound is paused')
  const frozen = await position(page)
  await page.waitForTimeout(400)
  expect(Math.abs((await position(page)) - frozen)).toBeLessThan(0.05)
  // The call ends: the tap now works.
  await page.evaluate(() => { const ctx = (window as any).__opendeck.engine.ctx; ctx.resume = (window as any).__realResume })
  await banner.click()
  await expect(banner).toHaveCount(0)
  expect(await ctxState(page)).toBe('running')
  await page.waitForTimeout(400)
  // Playback continues from where it stopped, still on deck A.
  expect(await position(page)).toBeGreaterThan(frozen + 0.2)
  expect(await page.evaluate(() => (window as any).__opendeck.engine.decks.A.playing)).toBe(true)
})

test('the screen is kept on while a deck plays, and allowed to sleep when stopped', async ({ page }) => {
  await page.addInitScript(() => {
    const log: string[] = ((window as any).__wl = [])
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type: string) => {
          log.push(`request:${type}`)
          const s = { released: false, release: async () => { if (!s.released) { s.released = true; log.push('release') } } }
          return s
        },
      },
    })
  })
  await start(page)
  expect(await page.evaluate(() => (window as any).__wl)).toEqual([])
  await playDeckA(page)
  await expect.poll(() => page.evaluate(() => (window as any).__wl)).toEqual(['request:screen'])
  await page.getByTestId('deck-A-play').click()
  await expect.poll(() => page.evaluate(() => (window as any).__wl)).toEqual(['request:screen', 'release'])
})

test.describe('on iPhone Safari (not installed)', () => {
  test.use({ userAgent: IPHONE_UA })
  test('explains how to keep the library and which songs can be used', async ({ page }) => {
    await start(page)
    await page.getByTestId('tab-library').click()
    const tip = page.getByTestId('ios-storage-tip')
    await expect(tip).toBeVisible()
    await expect(tip).toContainText('Install')
    await expect(tip).toContainText('Files app')
    await expect(page.getByTestId('install-app')).toBeVisible()
  })
})
