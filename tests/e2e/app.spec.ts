import { expect, test, type Page } from '@playwright/test'
import { makeWav } from './wav'

const toDb = (s: string | null) => (s === null || s === '-inf' ? -Infinity : Number(s))

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}

test('loads a local file, plays it through the engine and shows the time', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 'tone-440.wav', mimeType: 'audio/wav', buffer: makeWav(3) })
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  await expect(page.getByTestId('deck-A-title')).toHaveText('tone-440')
  await expect(page.getByTestId('deck-A-duration')).toHaveText('0:03.0')

  await page.getByTestId('deck-A-play').click()
  await expect(page.getByTestId('deck-A-status')).toHaveText('Playing')
  await expect.poll(async () => Number((await page.getByTestId('deck-A-elapsed').textContent())!.split(':')[1]), { timeout: 5000 }).toBeGreaterThan(0.5)

  // Real-time output: the master meter must show signal (sine at -6 dBFS, -3 dB crossfader centre, 0.8 fader and master).
  await expect.poll(async () => toDb(await page.getByTestId('master-meter').getAttribute('data-db')), { timeout: 3000 }).toBeGreaterThan(-25)

  await page.getByTestId('deck-A-play').click()
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  const pausedAt = await page.getByTestId('deck-A-elapsed').textContent()
  await page.waitForTimeout(400)
  await expect(page.getByTestId('deck-A-elapsed')).toHaveText(pausedAt!)
  await expect.poll(async () => toDb(await page.getByTestId('master-meter').getAttribute('data-db')), { timeout: 3000 }).toBeLessThan(-80)
})

test('both decks load different files independently', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: makeWav(2, 300) })
  await page.getByTestId('deck-B-file').setInputFiles({ name: 'b.wav', mimeType: 'audio/wav', buffer: makeWav(4, 600) })
  await expect(page.getByTestId('deck-A-duration')).toHaveText('0:02.0')
  await expect(page.getByTestId('deck-B-duration')).toHaveText('0:04.0')
  await page.getByTestId('deck-B-play').click()
  await expect(page.getByTestId('deck-B-status')).toHaveText('Playing')
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
})

test('the library loads tracks into either deck', async ({ page }) => {
  await start(page)
  await page.getByTestId('library-file').setInputFiles([
    { name: 'first.wav', mimeType: 'audio/wav', buffer: makeWav(1) },
    { name: 'second.wav', mimeType: 'audio/wav', buffer: makeWav(2) },
    { name: 'readme.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
  ])
  const rows = page.getByTestId('library-list').locator('li')
  await expect(rows).toHaveCount(2)
  await expect(page.getByText('1 file was skipped: not audio.')).toBeVisible()
  await rows.nth(1).getByRole('button', { name: 'B', exact: true }).click()
  await expect(page.getByTestId('deck-B-title')).toHaveText('second')
})

test('a damaged audio file shows a clear error and the deck recovers', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not an mp3 file at all') })
  await expect(page.getByTestId('deck-A-status')).toContainText('could not decode')
  await expect(page.getByTestId('deck-A-play')).toBeDisabled()
  await page.getByTestId('deck-A-file').setInputFiles({ name: 'ok.wav', mimeType: 'audio/wav', buffer: makeWav(1) })
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
})

test('cue sets a point while paused and returns to it while playing', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 't.wav', mimeType: 'audio/wav', buffer: makeWav(10) })
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  // Seek to the middle by clicking the waveform, then set the cue there.
  const wf = page.getByTestId('waveform-A')
  const box = (await wf.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByTestId('deck-A-elapsed')).toHaveText(/0:0[45]\.\d/)
  await page.getByTestId('deck-A-cue').click()
  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(600)
  await page.getByTestId('deck-A-cue').click()
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  await expect(page.getByTestId('deck-A-elapsed')).toHaveText(/0:0[45]\.\d/)
})

test('keyboard shortcuts drive transport and crossfader, and mixer settings persist', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 't.wav', mimeType: 'audio/wav', buffer: makeWav(5) })
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('q')
  await expect(page.getByTestId('deck-A-status')).toHaveText('Playing')
  await page.keyboard.press('q')
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(page.getByTestId('crossfader')).toHaveValue('1')
  await page.reload()
  await expect(page.getByTestId('crossfader')).toHaveValue('1')
})
