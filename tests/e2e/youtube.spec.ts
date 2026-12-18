/**
 * YouTube Mode in a real browser. youtube.com cannot be reached from the test
 * machine, so these tests serve a stand-in for YouTube's iframe_api script
 * (a player that records the official API calls OpenDeck makes) and answer
 * the Data API requests with recorded-shape responses. The app code under
 * test is the real code; live YouTube must still be checked by hand with a
 * real key (see docs/youtube-api-key.md).
 */
import { expect, test, type Page, type Request } from '@playwright/test'

const FAKE_IFRAME_API = `
(() => {
  const log = (window.__ytLog = window.__ytLog || [])
  let n = 0
  class Player {
    constructor(el, opts) {
      this.id = ++n
      this.opts = opts
      this.state = -1
      this.videoId = null
      const frame = document.createElement('iframe')
      frame.title = 'YouTube video player'
      frame.dataset.fakeYt = String(this.id)
      frame.srcdoc = '<body style="margin:0;background:#111;color:#fff;font:14px sans-serif">fake YouTube player</body>'
      el.replaceWith(frame)
      this.frame = frame
      log.push({ p: this.id, call: 'new', vars: opts.playerVars })
      setTimeout(() => opts.events?.onReady?.({ target: this }), 10)
    }
    emit(s) { this.state = s; this.opts.events?.onStateChange?.({ target: this, data: s }) }
    cueVideoById(a) {
      this.videoId = typeof a === 'string' ? a : a.videoId
      log.push({ p: this.id, call: 'cue', id: this.videoId })
      if (this.videoId === 'brokenvideo') setTimeout(() => this.opts.events?.onError?.({ target: this, data: 150 }), 10)
      else setTimeout(() => this.emit(5), 10)
    }
    loadVideoById(a) { this.cueVideoById(a) }
    playVideo() { log.push({ p: this.id, call: 'play' }); setTimeout(() => this.emit(1), 10) }
    pauseVideo() { log.push({ p: this.id, call: 'pause' }); setTimeout(() => this.emit(2), 10) }
    stopVideo() {}
    setVolume(v) { log.push({ p: this.id, call: 'volume', v }) }
    getVolume() { return 100 }
    getCurrentTime() { return 0 }
    getDuration() { return 0 }
    getPlayerState() { return this.state }
    getVideoData() { return { video_id: this.videoId, title: this.videoId === 'dQw4w9WgXcQ' ? 'Pasted Song' : '', author: 'Some Artist' } }
    getIframe() { return this.frame }
    destroy() { log.push({ p: this.id, call: 'destroy' }); this.frame.remove() }
  }
  window.YT = { Player, PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } }
  setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 0)
})()
`

const KEY = 'AIzaTEST_key_0123456789abcd'

const apiVideo = (id: string, title: string, embeddable = true) => ({
  id,
  snippet: { title, channelTitle: `${title} Channel`, thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } } },
  contentDetails: { duration: 'PT4M5S' },
  status: { embeddable },
})

interface Ctx { requests: Request[]; searches: URL[] }

async function setup(page: Page, opts: { searchStatus?: number; searchBody?: unknown } = {}): Promise<Ctx> {
  const ctx: Ctx = { requests: [], searches: [] }
  page.on('request', (r) => ctx.requests.push(r))
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_IFRAME_API }))
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204, body: '' }))
  await page.route('https://www.googleapis.com/youtube/v3/**', (r) => {
    const url = new URL(r.request().url())
    if (url.pathname.endsWith('/search')) {
      ctx.searches.push(url)
      if (opts.searchStatus) return r.fulfill({ status: opts.searchStatus, json: opts.searchBody ?? {} })
      return r.fulfill({ json: { items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: 'bbbbbbbbbbb' } }, { id: { videoId: 'nnnnnnnnnnn' } }] } })
    }
    const ids = (url.searchParams.get('id') ?? '').split(',')
    const all: Record<string, ReturnType<typeof apiVideo>> = {
      aaaaaaaaaaa: apiVideo('aaaaaaaaaaa', 'Sunrise Mix'),
      bbbbbbbbbbb: apiVideo('bbbbbbbbbbb', 'Night Drive'),
      nnnnnnnnnnn: apiVideo('nnnnnnnnnnn', 'Not Embeddable', false),
    }
    return r.fulfill({ json: { items: ids.map((i) => all[i]).filter(Boolean) } })
  })
  return ctx
}

const ytLog = (page: Page) => page.evaluate(() => (window as unknown as { __ytLog: { p: number; call: string; id?: string; v?: number; vars?: Record<string, unknown> }[] }).__ytLog ?? [])

async function openYouTubeMode(page: Page) {
  await page.goto('/')
  await page.getByTestId('start-youtube').click()
  await expect(page.getByTestId('layout-youtube')).toBeVisible()
  await expect.poll(async () => (await ytLog(page)).filter((e) => e.call === 'new').length).toBe(2)
}

test('YouTube Mode is clearly separate from Full DJ Mode and offers no audio processing', async ({ page }) => {
  await setup(page)
  await openYouTubeMode(page)
  const notice = page.getByTestId('yt-notice')
  await expect(notice).toContainText('does not touch their audio')
  await expect(notice.getByRole('link', { name: 'YouTube Terms of Service' })).toHaveAttribute('href', 'https://www.youtube.com/t/terms')
  await expect(notice.getByRole('link', { name: 'Google Privacy Policy' })).toHaveAttribute('href', 'https://policies.google.com/privacy')
  await expect(page.getByTestId('mode-youtube')).toHaveAttribute('aria-selected', 'true')
  // None of the Full DJ controls exist in this mode.
  for (const id of ['deck-A', 'deck-B', 'mixer', 'crossfader', 'library-list']) await expect(page.getByTestId(id)).toHaveCount(0)
  for (const name of [/^EQ/i, /^SYNC$/, /KEY LOCK/i, /Echo/i, /Reverb/i, /Automix/i]) await expect(page.getByRole('button', { name })).toHaveCount(0)
  // Official player parameters: inline playback on iPhone, the JS API on, no audio-only tricks.
  const created = (await ytLog(page)).filter((e) => e.call === 'new')
  for (const c of created) expect(c.vars).toMatchObject({ playsinline: 1, enablejsapi: 1 })
})

test('a pasted YouTube link loads without an API key and nothing is sent to Google', async ({ page }) => {
  const ctx = await setup(page)
  await openYouTubeMode(page)
  await page.getByTestId('yt-url-input').fill('https://youtu.be/dQw4w9WgXcQ?t=42')
  await page.getByTestId('yt-url-A').click()
  await expect.poll(async () => (await ytLog(page)).filter((e) => e.call === 'cue').map((e) => e.id)).toEqual(['dQw4w9WgXcQ'])
  // The title comes from the player itself.
  await expect(page.getByTestId('yt-title-A')).toHaveText('Pasted Song')
  await page.getByTestId('yt-play-A').click()
  await expect(page.getByTestId('yt-play-A')).toHaveText('Pause')
  await page.getByTestId('yt-play-A').click()
  await expect(page.getByTestId('yt-play-A')).toHaveText('Play')
  expect(ctx.requests.filter((r) => r.url().includes('googleapis.com'))).toHaveLength(0)

  await page.getByTestId('yt-url-input').fill('https://example.com/watch?v=dQw4w9WgXcQ')
  await page.getByTestId('yt-url-B').click()
  await expect(page.getByTestId('yt-message')).toHaveText('That is not a YouTube link.')
})

test('search with the user\'s own key: key stays in this browser and goes only to googleapis.com', async ({ page }) => {
  const ctx = await setup(page)
  await openYouTubeMode(page)
  await expect(page.getByTestId('yt-search-input')).toHaveCount(0)
  await page.getByTestId('yt-key-input').fill(KEY)
  await page.getByTestId('yt-key-save').click()
  await expect(page.getByTestId('yt-library')).toContainText('\u2026abcd')
  await expect(page.getByTestId('yt-library')).not.toContainText(KEY)

  const typed = 'Daft Punk – One More Time (live) '
  await page.getByTestId('yt-search-input').fill(typed)
  await page.getByTestId('yt-search-btn').click()
  const results = page.getByTestId('yt-results').getByTestId('yt-result')
  await expect(results).toHaveCount(2) // the non-embeddable video is left out
  await expect(page.getByText('Results from YouTube')).toBeVisible()
  await expect(results.first()).toContainText('Sunrise Mix')
  await expect(results.first()).toContainText('4:05')
  expect(ctx.searches).toHaveLength(1)
  expect(ctx.searches[0].searchParams.get('q')).toBe(typed)
  expect(ctx.searches[0].searchParams.get('videoEmbeddable')).toBe('true')

  // The key is never sent anywhere except Google's API.
  const withKey = ctx.requests.filter((r) => r.url().includes(KEY) || JSON.stringify(r.headers()).includes(KEY) || (r.postData() ?? '').includes(KEY))
  expect(withKey.length).toBeGreaterThan(0)
  for (const r of withKey) expect(new URL(r.url()).host).toBe('www.googleapis.com')

  // Load results into both players.
  await results.first().getByTitle('Load into player A').click()
  await results.nth(1).getByTitle('Load into player B').click()
  await expect(page.getByTestId('yt-title-A')).toHaveText('Sunrise Mix')
  await expect(page.getByTestId('yt-title-B')).toHaveText('Night Drive')
  const cues = (await ytLog(page)).filter((e) => e.call === 'cue')
  expect(cues.map((e) => e.id)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb'])

  // Save one; it survives a reload with the key, and the key can be removed.
  await results.first().getByRole('button', { name: 'Save Sunrise Mix' }).click()
  await page.reload()
  await expect(page.getByTestId('layout-youtube')).toBeVisible()
  await expect(page.getByTestId('yt-saved').getByTestId('yt-result')).toHaveCount(1)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('opendeck.youtube.v1') ?? '{}'))
  expect(stored.state.apiKey).toBe(KEY)
  expect(Object.keys(stored.state.saved[0]).sort()).toEqual(['channel', 'duration', 'fetchedAt', 'id', 'thumbnail', 'title'])
  await page.getByTestId('yt-key-remove').click()
  await expect(page.getByTestId('yt-key-input')).toBeVisible()
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('opendeck.youtube.v1') ?? '{}'))
  expect(after.state.apiKey).toBe('')
})

test('API errors are explained in plain words', async ({ page }) => {
  await setup(page, { searchStatus: 403, searchBody: { error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } } })
  await openYouTubeMode(page)
  await page.getByTestId('yt-key-input').fill(KEY)
  await page.getByTestId('yt-key-save').click()
  await page.getByTestId('yt-search-input').fill('house')
  await page.getByTestId('yt-search-btn').click()
  await expect(page.getByTestId('yt-message')).toContainText('used up its daily YouTube quota')
})

test('an invalid key is reported', async ({ page }) => {
  await setup(page, { searchStatus: 400, searchBody: { error: { code: 400, errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } } })
  await openYouTubeMode(page)
  await page.getByTestId('yt-key-input').fill('wrong')
  await page.getByTestId('yt-key-save').click()
  await page.getByTestId('yt-search-input').fill('house')
  await page.getByTestId('yt-search-btn').click()
  await expect(page.getByTestId('yt-message')).toContainText('did not accept this API key')
})

test('player errors (embedding not allowed) are shown on that player', async ({ page }) => {
  await setup(page)
  await openYouTubeMode(page)
  await page.getByTestId('yt-url-input').fill('https://www.youtube.com/watch?v=brokenvideo')
  await page.getByTestId('yt-url-B').click()
  await expect(page.getByTestId('yt-deck-B').getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('yt-deck-A').getByRole('alert')).toHaveCount(0)
})

test('the balance fades by each player\'s own volume control', async ({ page }) => {
  await setup(page)
  await openYouTubeMode(page)
  const vol = async (p: number) => (await ytLog(page)).filter((e) => e.call === 'volume' && e.p === p).at(-1)?.v
  // Centre: equal-power, so both players sit at about 71% (-3 dB) and the total loudness stays even.
  await expect.poll(() => vol(1)).toBe(71)
  await expect.poll(() => vol(2)).toBe(71)
  await page.getByTestId('yt-balance').fill('0')
  await expect.poll(() => vol(1)).toBe(100)
  await expect.poll(() => vol(2)).toBe(0)
  await page.getByTestId('yt-volume-A').fill('0.5')
  await expect.poll(() => vol(1)).toBe(50)
  // A 4-second fade to B passes through the middle and ends with only B audible.
  await page.getByTestId('yt-fade-B').click()
  await expect.poll(() => vol(2), { timeout: 3000 }).toBeGreaterThan(20)
  await expect.poll(() => vol(1), { timeout: 8000 }).toBe(0)
  await expect.poll(() => vol(2)).toBe(100)
})

test('leaving YouTube Mode removes both players, so nothing plays hidden in the background', async ({ page }) => {
  await setup(page)
  await openYouTubeMode(page)
  await page.getByTestId('yt-url-input').fill('dQw4w9WgXcQ')
  await page.getByTestId('yt-url-A').click()
  await page.getByTestId('yt-play-A').click()
  await expect(page.getByTestId('yt-play-A')).toHaveText('Pause')
  await page.getByTestId('mode-dj').click()
  await expect(page.locator('iframe[data-fake-yt]')).toHaveCount(0)
  expect((await ytLog(page)).filter((e) => e.call === 'destroy').map((e) => e.p).sort()).toEqual([1, 2])
  await expect(page.getByTestId('start-audio')).toBeVisible()
})

for (const vp of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
  test(`players stay visible and at least 200 x 200 px on ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await setup(page)
    await openYouTubeMode(page)
    for (const d of ['A', 'B']) {
      const frame = page.getByTestId(`yt-player-${d}`).locator('iframe')
      await frame.scrollIntoViewIfNeeded()
      await expect(frame).toBeVisible()
      const box = await frame.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(200)
      expect(box!.height).toBeGreaterThanOrEqual(200)
      const hidden = await frame.evaluate((el) => {
        for (let n: Element | null = el; n; n = n.parentElement) {
          const s = getComputedStyle(n)
          if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 1) return true
        }
        return false
      })
      expect(hidden).toBe(false)
    }
  })
}
