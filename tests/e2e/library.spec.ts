import { expect, test, type Page } from '@playwright/test'
import { drumLoop } from '../unit/synth'
import { encodeWav } from './wav'

const song = (name: string, bpm: number, seconds: number, offset = 0.1) =>
  ({ name, mimeType: 'audio/wav', buffer: encodeWav(drumLoop(bpm, seconds, offset)) })

async function start(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)
}

const rows = (page: Page) => page.getByTestId('library-list').getByTestId('track-row')

test('library, favourites and playlists are kept in this browser across reloads', async ({ page }) => {
  await start(page)
  await page.getByTestId('library-file').setInputFiles([song('alpha.wav', 120, 16), song('bravo.wav', 124, 16)])
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText('120.0 BPM', { timeout: 20000 })
  await expect(rows(page).nth(1)).toContainText('124.0 BPM', { timeout: 20000 })

  await page.getByRole('button', { name: 'Favourite bravo' }).click()
  await expect(page.getByRole('button', { name: 'Favourite bravo' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByTestId('library-tab-playlists').click()
  await page.getByTestId('playlist-name').fill('Warm up')
  await page.getByTestId('playlist-create').click()
  await page.getByTestId('library-tab-files').click()
  await page.getByLabel('Add alpha to playlist').selectOption({ label: 'Warm up' })

  await page.reload()
  await page.getByTestId('start-audio').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Favourite bravo' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('filter-favourites').click()
  await expect(rows(page)).toHaveCount(1)
  await page.getByTestId('library-tab-playlists').click()
  await expect(page.getByTestId('playlist-view')).toContainText('alpha')

  // A stored track still plays after the reload (its audio was kept on this device).
  await page.getByTestId('playlist-view').getByRole('button', { name: 'A', exact: true }).click()
  await expect(page.getByTestId('deck-A-title')).toHaveText('alpha')
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('120.0', { timeout: 15000 })
})

test('play history records finished and skipped songs', async ({ page }) => {
  await start(page)
  await page.getByTestId('deck-A-file').setInputFiles(song('short.wav', 120, 4))
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused')
  await page.getByTestId('deck-A-play').click()
  await expect(page.getByTestId('deck-A-status')).toHaveText('Paused', { timeout: 10000 }) // played to the end

  await page.getByTestId('deck-B-file').setInputFiles(song('long.wav', 124, 120))
  await expect(page.getByTestId('deck-B-status')).toHaveText('Paused')
  await page.getByTestId('deck-B-play').click()
  await page.waitForTimeout(3500)
  // Loading another song after a few seconds counts as a skip.
  await page.getByTestId('deck-B-file').setInputFiles(song('next.wav', 126, 10))

  await page.getByTestId('library-tab-history').click()
  const list = page.getByTestId('history-list')
  await expect(list.locator('li')).toHaveCount(2)
  await expect(list.locator('li').nth(0)).toContainText('long')
  await expect(list.locator('li').nth(0)).toContainText('skipped')
  await expect(list.locator('li').nth(1)).toContainText('short')
  await expect(list.locator('li').nth(1)).toContainText('finished')
})

test('Automix plays the Smart Queue and beatmatches each transition', async ({ page }) => {
  test.setTimeout(120000)
  await start(page)
  await page.getByTestId('library-file').setInputFiles([
    song('one.wav', 120, 24, 0.1), song('two.wav', 122, 24, 0.27), song('three.wav', 124, 24, 0.05),
  ])
  for (const bpm of ['120.0', '122.0', '124.0']) await expect(page.getByTestId('library-list')).toContainText(`${bpm} BPM`, { timeout: 30000 })

  await page.getByTestId('library-tab-automix').click()
  await expect(page.getByTestId('queue-list').locator('li')).toHaveCount(3)
  await page.getByTestId('automix-mode').selectOption('beatmatched')
  await page.getByTestId('automix-bars').selectOption('2')
  await page.getByTestId('automix-toggle').click()

  // The first queued song starts on deck A.
  await expect(page.getByTestId('deck-A-status')).toHaveText('Playing', { timeout: 15000 })
  const firstTitle = await page.getByTestId('deck-A-title').textContent()
  // Deck B gets the next song, and the status shows when the mix comes.
  await expect(page.getByTestId('deck-B-status')).toHaveText('Paused', { timeout: 15000 })
  await expect(page.getByTestId('automix-status')).toContainText('Next:', { timeout: 15000 })

  // Jump near the end of the first song, as a DJ would, so the test does not wait 20 s.
  await page.evaluate(async () => {
    const { useApp } = await import('/src/state/store.ts')
    useApp.getState().seek('A', 10)
  })
  await expect(page.getByTestId('automix-status')).toContainText('Mixing', { timeout: 15000 })
  await page.waitForTimeout(1500)

  // While both play, deck B is tempo-matched to deck A and on its beats.
  const r = await page.evaluate(async () => {
    const { useApp } = await import('/src/state/store.ts')
    const { phaseErrorMs } = await import('/src/audio/sync.ts')
    const e = (window as any).__opendeck.engine
    const s = useApp.getState().decks
    const t = e.ctx.currentTime
    return {
      both: e.decks.A.playing && e.decks.B.playing,
      bpmA: s.A.bpm * (1 + s.A.tempoPct / 100),
      bpmB: s.B.bpm * (1 + s.B.tempoPct / 100),
      // Both positions at one audio-clock instant (the clock moves in device-buffer steps).
      err: phaseErrorMs(e.decks.A.positionAt(t), { bpm: s.A.bpm, firstBeat: s.A.firstBeat }, e.decks.A.rate,
        e.decks.B.positionAt(t), { bpm: s.B.bpm, firstBeat: s.B.firstBeat }),
      xf: useApp.getState().mixer.crossfader,
    }
  })
  expect(r.both).toBe(true)
  expect(r.bpmB).toBeCloseTo(r.bpmA, 1)
  expect(Math.abs(r.err)).toBeLessThan(3)
  expect(r.xf).toBeGreaterThan(0)

  // After the mix, deck B carries on alone, the crossfader is on B, and deck A gets the third song.
  await expect(page.getByTestId('deck-A-status')).not.toHaveText('Playing', { timeout: 15000 })
  await expect(page.getByTestId('deck-B-status')).toHaveText('Playing')
  await expect.poll(async () => page.evaluate(async () => (await import('/src/state/store.ts')).useApp.getState().mixer.crossfader)).toBe(1)
  await expect(page.getByTestId('deck-A-title')).not.toHaveText(firstTitle!, { timeout: 15000 })

  await page.getByTestId('automix-toggle').click()
  await page.getByTestId('library-tab-history').click()
  await expect(page.getByTestId('history-list')).toContainText(firstTitle!)
  await expect(page.getByTestId('history-list').locator('li').first()).toContainText('finished')
})
