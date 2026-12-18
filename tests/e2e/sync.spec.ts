import { expect, test, type Page } from '@playwright/test'
import { drumLoop } from '../unit/synth'
import { encodeWav } from './wav'

const drums128 = { name: 'drums-128.wav', mimeType: 'audio/wav', buffer: encodeWav(drumLoop(128, 30, 0.1)) }
const drums124 = { name: 'drums-124.wav', mimeType: 'audio/wav', buffer: encodeWav(drumLoop(124, 30, 0.23)) }

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}

/** Beat phase difference between the decks in ms, sampled at one audio-clock instant. */
const phaseErrorMs = (page: Page) =>
  page.evaluate(async () => {
    const { useApp } = await import('/src/state/store.ts')
    const { phaseErrorMs } = await import('/src/audio/sync.ts')
    const e = (window as any).__opendeck.engine
    const s = useApp.getState().decks
    const t = e.ctx.currentTime
    return phaseErrorMs(
      e.decks.A.positionAt(t), { bpm: s.A.bpm, firstBeat: s.A.firstBeat }, e.decks.A.rate,
      e.decks.B.positionAt(t), { bpm: s.B.bpm, firstBeat: s.B.firstBeat },
    )
  })

test('SYNC matches the tempo, lines up the beats and follows the master', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(drums128)
  await page.getByTestId('deck-B-file').setInputFiles(drums124)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })
  await expect(page.getByTestId('deck-B-bpm')).toHaveText('124.0', { timeout: 15000 })

  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(700)
  await page.getByTestId('deck-B-play').click()
  await page.waitForTimeout(300)

  await page.getByTestId('deck-B-sync').click()
  await expect(page.getByTestId('deck-B-sync')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('deck-A-master')).toBeVisible()
  await expect(page.getByTestId('deck-B-tempo')).toHaveText(/^\+3\.[23]%$/) // 128 / 124 = 1.0323
  await expect(page.getByTestId('deck-B-bpm')).toHaveText('128.0')
  expect(Math.abs(await phaseErrorMs(page))).toBeLessThan(2)

  // Still together a few seconds later.
  await page.waitForTimeout(2000)
  expect(Math.abs(await phaseErrorMs(page))).toBeLessThan(2)

  // The master's tempo moves; the synced deck follows and stays in phase.
  await page.locator('#tempo-A').fill('4')
  await expect(page.getByTestId('deck-B-bpm')).toHaveText('133.1') // 128 x 1.04
  await page.waitForTimeout(500)
  expect(Math.abs(await phaseErrorMs(page))).toBeLessThan(2)

  // Moving the synced deck's own tempo releases sync.
  await page.locator('#tempo-B').fill('0')
  await expect(page.getByTestId('deck-B-sync')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('deck-A-master')).toBeHidden()
})

test('KEY LOCK switches while playing without stopping the deck', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(drums128)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })
  await page.locator('#tempo-A').fill('6')
  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(400)

  await page.getByTestId('deck-A-keylock').click()
  await expect(page.getByTestId('deck-A-keylock')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.evaluate(() => (window as any).__opendeck.engine.decks.A.keyLock)).toBe(true)

  // Playback continues at 1.06x through the key-lock processor and is audible on the master meter.
  const p0 = await page.evaluate(() => (window as any).__opendeck.engine.decks.A.position)
  await page.waitForTimeout(1000)
  const p1 = await page.evaluate(() => (window as any).__opendeck.engine.decks.A.position)
  expect(p1 - p0).toBeGreaterThan(0.9)
  const db = await page.evaluate(() => (window as any).__opendeck.engine.readMasterDb())
  expect(db).toBeGreaterThan(-40)

  // The setting is remembered after a reload.
  await page.reload()
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('deck-A-keylock')).toHaveAttribute('aria-pressed', 'true')
})
