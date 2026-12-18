import { expect, test, type Page } from '@playwright/test'
import { chords, drumLoop, triad } from '../unit/synth'
import { encodeWav } from './wav'

const drums128 = encodeWav(drumLoop(128, 20, 0.1))

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}

test('detects BPM, shows the effective BPM with tempo, and draws the scrolling waveform', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles({ name: 'drums-128.wav', mimeType: 'audio/wav', buffer: drums128 })
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })

  // The zoomed waveform has drawn real content (many distinct pixel colours, not a blank canvas).
  const colours = await page.getByTestId('zoom-waveform-A').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    const set = new Set<number>()
    for (let i = 0; i < d.length; i += 16) set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])
    return set.size
  })
  expect(colours).toBeGreaterThan(5)

  await page.locator('#tempo-A').fill('8')
  await expect(page.getByTestId('deck-A-bpm')).toHaveText(/^138\.[23]$/) // 128 x 1.08 = 138.24
})

test('BPM edits are saved per track and survive reloading the file', async ({ page }) => {
  await start(page)
  const file = { name: 'drums-128.wav', mimeType: 'audio/wav', buffer: drums128 }
  await page.getByTestId('deck-A-file').setInputFiles(file)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('128.0', { timeout: 15000 })
  await page.getByRole('button', { name: '/2' }).click()
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('64.0')

  // Load the same file into deck B: the edit comes back from on-device storage.
  await page.getByTestId('deck-B-file').setInputFiles({ ...file, name: 'renamed-copy.wav' })
  await expect(page.getByTestId('deck-B-bpm')).toHaveText('64.0', { timeout: 15000 })
  await page.getByTestId('grid-controls-B').getByRole('button', { name: 'Reset' }).click()
  await expect(page.getByTestId('deck-B-bpm')).toHaveText('128.0')

  const input = page.getByTestId('bpm-input-A')
  await input.fill('127.5')
  await input.press('Enter')
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('127.5')
})

test('estimates the key of a chord progression', async ({ page }) => {
  await start(page)
  const amin = chords([triad('A', true), triad('D', true), triad('E'), triad('A', true)], 1.5, 3)
  await page.getByTestId('deck-B-file').setInputFiles({ name: 'a-minor.wav', mimeType: 'audio/wav', buffer: encodeWav(amin) })
  await expect(page.getByTestId('deck-B-key')).toContainText('8A', { timeout: 15000 })
  await expect(page.getByTestId('deck-B-key')).toContainText('Am')
})
