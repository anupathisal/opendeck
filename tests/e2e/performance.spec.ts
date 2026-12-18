import { expect, test, type Page } from '@playwright/test'
import { drumLoop } from '../unit/synth'
import { encodeWav } from './wav'

const drums = { name: 'drums-128.wav', mimeType: 'audio/wav', buffer: encodeWav(drumLoop(128, 20, 0.1)) }

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}
const position = (page: Page, deck: 'A' | 'B') =>
  page.evaluate((d) => (window as any).__opendeck.engine.decks[d].position as number, deck)

test('hot cues are set at the playhead, jump back, and are saved per track', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })

  await page.getByTestId('deck-A-play').click()
  await expect(page.getByTestId('deck-A-elapsed')).toHaveText(/^0:0[2-9]/, { timeout: 8000 })
  await page.getByTestId('deck-A-play').click() // pause
  const setAt = await position(page, 'A')
  await page.getByTestId('hotcue-A-1').click()
  await expect(page.getByTestId('hotcue-A-1')).toHaveAttribute('title', /Hot cue 1 at 0:0\d/)

  await page.getByTestId('deck-A-stop').click()
  expect(await position(page, 'A')).toBe(0)
  await page.getByTestId('hotcue-A-1').click()
  expect(Math.abs((await position(page, 'A')) - setAt)).toBeLessThan(0.001)

  // The same file on the other deck brings its hot cue back from on-device storage.
  await page.getByTestId('deck-B-file').setInputFiles({ ...drums, name: 'copy.wav' })
  await expect(page.getByTestId('hotcue-B-1')).toHaveAttribute('title', /Hot cue 1 at 0:0\d/, { timeout: 15000 })

  // Right-click deletes it.
  await page.getByTestId('hotcue-A-1').click({ button: 'right' })
  await expect(page.getByTestId('hotcue-A-1')).toHaveAttribute('title', /Empty hot cue 1/)
})

test('a beat loop keeps the playhead inside one beat while playing, and exit releases it', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })
  await page.getByTestId('deck-A-play').click()
  await expect(page.getByTestId('deck-A-elapsed')).toHaveText(/^0:0[1-9]/, { timeout: 8000 })

  await page.getByTestId('pads-A-loops').click()
  await page.getByTestId('loop-A-1').click()
  await expect(page.getByTestId('loop-status-A')).toContainText('Looping')
  const loop = await page.evaluate(() => (window as any).__opendeck.engine.decks.A.loop)
  expect(loop.end - loop.start).toBeCloseTo(60 / 128, 3)

  const seen: number[] = []
  for (let i = 0; i < 12; i++) {
    seen.push(await position(page, 'A'))
    await page.waitForTimeout(120)
  }
  for (const p of seen) {
    expect(p).toBeGreaterThanOrEqual(loop.start - 0.001)
    expect(p).toBeLessThan(loop.end + 0.001)
  }
  // It really is moving (wrapping), not stuck.
  expect(new Set(seen.map((p) => p.toFixed(2))).size).toBeGreaterThan(5)

  await page.getByTestId('loop-toggle-A').click()
  await expect(page.getByTestId('loop-status-A')).toContainText('Loop ready')
  await page.waitForTimeout(800)
  expect(await position(page, 'A')).toBeGreaterThan(loop.end)
})

test('brake stops the deck and the audio settings dialog opens', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })
  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(500)
  await page.getByTestId('deck-A-brake').click({ modifiers: ['Shift'] })
  await expect.poll(() => page.evaluate(() => (window as any).__opendeck.engine.decks.A.playing), { timeout: 3000 }).toBe(false)
  const p1 = await position(page, 'A')
  await page.waitForTimeout(300)
  expect(await position(page, 'A')).toBe(p1)

  await page.getByTestId('open-audio-settings').click()
  await expect(page.getByTestId('audio-settings')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('audio-settings')).toBeHidden()
})
