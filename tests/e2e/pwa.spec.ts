/**
 * Milestone 8: the installable app, tested against a production build
 * (vite preview), because the service worker only exists there.
 */
import { expect, test, type Page } from '@playwright/test'
import { drumLoop } from '../unit/synth'
import { encodeWav } from './wav'

const drums = { name: 'drums-126.wav', mimeType: 'audio/wav', buffer: encodeWav(drumLoop(126, 20, 0.1)) }

async function waitForServiceWorker(page: Page) {
  await page.goto('/')
  // The first visit installs the worker; it takes control of the page from the next load on.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true)
}

test('the web app manifest meets the install requirements, with real icons', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBeTruthy()
  const res = await request.get(new URL(href!, page.url()).toString())
  expect(res.ok()).toBe(true)
  const m = await res.json()
  expect(m).toMatchObject({ name: 'OpenDeck', short_name: 'OpenDeck', start_url: '/', display: 'standalone', id: '/' })
  expect(m.prefer_related_applications ?? false).toBe(false)
  const sizes = new Set<string>(m.icons.map((i: { sizes: string }) => i.sizes))
  expect(sizes.has('192x192') && sizes.has('512x512')).toBe(true)
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true)
  // Each icon is a real PNG of the size it claims.
  for (const icon of m.icons as { src: string; sizes: string }[]) {
    const dims = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      return `${img.naturalWidth}x${img.naturalHeight}`
    }, new URL(icon.src, page.url()).toString())
    expect(dims).toBe(icon.sizes)
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png')
  expect((await request.get('/apple-touch-icon.png')).ok()).toBe(true)
})

test('after one visit the app opens and plays local music with no internet', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 15000 })
  await waitForServiceWorker(page)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByTestId('start-audio')).toBeVisible()
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('audio-status')).toHaveText(/Audio on/)

  // The analysis worker and the key-lock audio worklet both come from the offline cache.
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('126.0', { timeout: 20000 })
  await page.getByTestId('deck-A-keylock').click()
  await expect.poll(() => page.evaluate(() => (window as any).__opendeck.engine.decks.A.keyLock)).toBe(true)
  await page.getByTestId('deck-A-play').click()
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => (window as any).__opendeck.engine.readMasterDb())).toBeGreaterThan(-40)
  expect(await page.evaluate(() => (window as any).__opendeck.engine.decks.A.position)).toBeGreaterThan(0.4)
})

test('the service worker never stores YouTube or Google API traffic', async ({ page }) => {
  await waitForServiceWorker(page)
  const cached = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      const c = await caches.open(name)
      for (const r of await c.keys()) urls.push(r.url)
    }
    return urls
  })
  expect(cached.length).toBeGreaterThan(5)
  for (const u of cached) expect(new URL(u).origin).toBe(new URL(page.url()).origin)
  expect(cached.some((u) => /keylock\.worklet-.*\.js/.test(u))).toBe(true)
  expect(cached.some((u) => /worker-.*\.js/.test(u))).toBe(true)
})

test('Install opens the browser\'s own install dialog when it is offered', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await expect(page.getByTestId('install-app')).toHaveCount(0)
  // Chrome fires beforeinstallprompt once its own install criteria are met; simulate that moment.
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt') as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
    ;(window as any).__prompted = 0
    e.prompt = async () => { (window as any).__prompted++ }
    e.userChoice = Promise.resolve({ outcome: 'accepted' })
    window.dispatchEvent(e)
  })
  await page.getByTestId('install-app').click()
  expect(await page.evaluate(() => (window as any).__prompted)).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByTestId('install-app')).toHaveCount(0)
})

test('songs added to the library ask the browser to keep them', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).__persistCalls = 0
    const s = navigator.storage
    s.persisted = async () => false
    s.persist = async () => { (window as any).__persistCalls++; return true }
  })
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await page.getByTestId('library-file').setInputFiles([drums])
  await expect.poll(() => page.evaluate(() => (window as any).__persistCalls)).toBeGreaterThan(0)
})

test.describe('on iPhone', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  test('Install shows the Add to Home Screen steps', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('start-audio').click()
    await page.getByTestId('install-app').click()
    const help = page.getByTestId('ios-install-help')
    await expect(help).toContainText('Add to Home Screen')
    await expect(help).toContainText('Share')
    const box = await help.boundingBox()
    expect(box!.width).toBeLessThanOrEqual(390)
    await help.getByRole('button', { name: 'Close' }).click()
    await expect(help).toHaveCount(0)
  })
})

test('the Content Security Policy allows everything OpenDeck does, and nothing else', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).__csp = []
    document.addEventListener('securitypolicyviolation', (e) => (window as any).__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  // Stand-ins for YouTube's player script and the Data API (the test machine cannot reach them).
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body:
    `window.YT={Player:class{constructor(el,o){const f=document.createElement('iframe');f.src='https://www.youtube.com/embed/x';el.replaceWith(f);this.f=f;setTimeout(()=>o.events.onReady(),5)}cueVideoById(){}setVolume(){}playVideo(){}pauseVideo(){}destroy(){this.f.remove()}getVideoData(){return{}}}};setTimeout(()=>onYouTubeIframeAPIReady(),0)` }))
  await page.route('https://www.youtube.com/embed/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>player</p>' }))
  await page.route('https://www.googleapis.com/youtube/v3/**', (r) => r.fulfill({ json: { items: [] } }))
  await page.goto('/')
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(csp).toContain("script-src 'self' https://www.youtube.com")
  expect(csp).toContain("object-src 'none'")

  // Full DJ Mode: analysis worker, key-lock worklet, playback.
  await page.getByTestId('start-audio').click()
  await page.getByTestId('deck-A-file').setInputFiles(drums)
  await expect(page.getByTestId('deck-A-bpm')).toHaveText('126.0', { timeout: 20000 })
  await page.getByTestId('deck-A-keylock').click()
  await expect.poll(() => page.evaluate(() => (window as any).__opendeck.engine.decks.A.keyLock)).toBe(true)
  await page.getByTestId('deck-A-play').click()
  // YouTube Mode: the player script, its iframes and a Data API search.
  await page.getByTestId('mode-youtube').click()
  await expect(page.locator('iframe[src^="https://www.youtube.com/embed/"]')).toHaveCount(2)
  await page.getByTestId('yt-key-input').fill('AIzaTEST')
  await page.getByTestId('yt-key-save').click()
  await page.getByTestId('yt-search-input').fill('house')
  await page.getByTestId('yt-search-btn').click()
  await expect(page.getByTestId('yt-message')).toHaveText('No embeddable videos found.')
  expect(await page.evaluate(() => (window as any).__csp)).toEqual([])

  // Anything else is refused: an outside script cannot be loaded.
  const blocked = await page.evaluate(() => new Promise<boolean>((resolve) => {
    const s = document.createElement('script')
    s.src = 'https://example.com/evil.js'
    s.onerror = () => resolve(true)
    s.onload = () => resolve(false)
    document.head.appendChild(s)
  }))
  expect(blocked).toBe(true)
  expect((await page.evaluate(() => (window as any).__csp)).join()).toContain('script-src')
})

test('the app shows its version and serves the licences of the code it includes', async ({ page, request }) => {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  await page.getByRole('button', { name: 'Shortcuts' }).click()
  const about = page.getByTestId('about')
  await expect(about).toContainText('OpenDeck 1.0.0')
  const href = await about.getByRole('link', { name: 'Third-party licences' }).getAttribute('href')
  const res = await request.get(href!)
  expect(res.ok()).toBe(true)
  const text = await res.text()
  for (const pkg of ['react', 'zustand', 'idb', 'workbox-window']) expect(text).toContain(`| ${pkg} |`)
  expect(text).toContain('Permission is hereby granted')
})
