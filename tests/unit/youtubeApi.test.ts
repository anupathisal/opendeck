import { describe, expect, it, vi, afterEach } from 'vitest'
import { getVideos, isExpired, mapApiError, MAX_METADATA_AGE_MS, parseIsoDuration, searchVideos, YouTubeApiError, type YouTubeVideo } from '../../src/youtube/api'

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

const video = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  snippet: { title: `Title ${id}`, channelTitle: 'Chan', thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } } },
  contentDetails: { duration: 'PT3M25S' },
  status: { embeddable: true },
  ...extra,
})

describe('parseIsoDuration', () => {
  it('reads YouTube durations', () => {
    expect(parseIsoDuration('PT3M25S')).toBe(205)
    expect(parseIsoDuration('PT1H0M2S')).toBe(3602)
    expect(parseIsoDuration('P1DT1S')).toBe(86401)
    expect(parseIsoDuration('P0D')).toBe(0)
    expect(parseIsoDuration('nonsense')).toBe(0)
    expect(parseIsoDuration(undefined)).toBe(0)
  })
})

describe('mapApiError', () => {
  it('explains invalid keys, quota and refused requests', () => {
    expect(mapApiError(400, { error: { errors: [{ reason: 'keyInvalid' }] } }).code).toBe('key-invalid')
    expect(mapApiError(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }).code).toBe('key-invalid')
    expect(mapApiError(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }).code).toBe('quota')
    expect(mapApiError(403, { error: { errors: [{ reason: 'forbidden' }] } }).code).toBe('forbidden')
    expect(mapApiError(500, null).code).toBe('other')
    expect(mapApiError(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }).message).toMatch(/daily YouTube quota/)
  })
})

describe('Data API calls', () => {
  it('needs a key and makes no request without one', async () => {
    const f = vi.fn()
    await expect(searchVideos('', 'house', f)).rejects.toMatchObject({ code: 'no-key' })
    expect(f).not.toHaveBeenCalled()
  })

  it('sends the query exactly as typed, only to googleapis, and keeps only embeddable videos', async () => {
    const urls: string[] = []
    const f = vi.fn((u: string) => {
      urls.push(u)
      const url = new URL(u)
      if (url.pathname.endsWith('/search')) return json(200, { items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: 'bbbbbbbbbbb' } }, { id: { kind: 'channel' } }] })
      return json(200, { items: [video('bbbbbbbbbbb', { status: { embeddable: false } }), video('aaaaaaaaaaa')] })
    }) as unknown as typeof fetch
    const res = await searchVideos('KEY123', '  Daft Punk – One More Time & live ', f)
    expect(urls).toHaveLength(2)
    for (const u of urls) expect(new URL(u).origin).toBe('https://www.googleapis.com')
    const s = new URL(urls[0])
    expect(s.searchParams.get('q')).toBe('  Daft Punk – One More Time & live ')
    expect(s.searchParams.get('type')).toBe('video')
    expect(s.searchParams.get('videoEmbeddable')).toBe('true')
    expect(s.searchParams.get('key')).toBe('KEY123')
    expect(new URL(urls[1]).searchParams.get('id')).toBe('aaaaaaaaaaa,bbbbbbbbbbb')
    expect(res).toHaveLength(1)
    expect(res[0]).toMatchObject({ id: 'aaaaaaaaaaa', title: 'Title aaaaaaaaaaa', channel: 'Chan', duration: 205 })
    expect(Date.now() - res[0].fetchedAt).toBeLessThan(5000)
  })

  it('turns HTTP errors and network failures into clear errors', async () => {
    const quota = vi.fn(() => json(403, { error: { errors: [{ reason: 'quotaExceeded' }] } })) as unknown as typeof fetch
    await expect(getVideos('K', ['aaaaaaaaaaa'], quota)).rejects.toBeInstanceOf(YouTubeApiError)
    await expect(getVideos('K', ['aaaaaaaaaaa'], quota)).rejects.toMatchObject({ code: 'quota' })
    const offline = vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
    await expect(getVideos('K', ['aaaaaaaaaaa'], offline)).rejects.toMatchObject({ code: 'network' })
  })
})

describe('30-day limit on stored YouTube data', () => {
  const v = (age: number): YouTubeVideo => ({ id: 'x', title: '', channel: '', thumbnail: '', duration: 0, fetchedAt: Date.now() - age })
  it('expires data older than 30 days', () => {
    expect(isExpired(v(MAX_METADATA_AGE_MS - 1000))).toBe(false)
    expect(isExpired(v(MAX_METADATA_AGE_MS + 1000))).toBe(true)
  })
})

describe('saved video refresh', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('refreshes ageing entries with the key and drops expired ones it cannot refresh', async () => {
    const { useYouTube } = await import('../../src/youtube/store')
    const day = 24 * 3600 * 1000
    const mk = (id: string, ageDays: number): YouTubeVideo => ({ id, title: `old ${id}`, channel: '', thumbnail: '', duration: 0, fetchedAt: Date.now() - ageDays * day })
    // Without a key: ageing entries stay until day 30, then go.
    useYouTube.setState({ apiKey: '', saved: [mk('fresh000000', 1), mk('ageing00000', 27), mk('expired0000', 31)] })
    await useYouTube.getState().refreshSaved()
    expect(useYouTube.getState().saved.map((x) => x.id)).toEqual(['fresh000000', 'ageing00000'])
    // With a key: ageing and expired entries are fetched again; ones YouTube no longer returns are dropped.
    const f = vi.fn(() => json(200, { items: [video('ageing00000')] }))
    vi.stubGlobal('fetch', f)
    useYouTube.setState({ apiKey: 'K', saved: [mk('fresh000000', 1), mk('ageing00000', 27), mk('expired0000', 31)] })
    await useYouTube.getState().refreshSaved()
    expect(f).toHaveBeenCalledTimes(1)
    expect(new URL(f.mock.calls[0][0] as unknown as string).searchParams.get('id')).toBe('ageing00000,expired0000')
    const saved = useYouTube.getState().saved
    expect(saved.map((x) => x.id)).toEqual(['fresh000000', 'ageing00000'])
    expect(saved[1].title).toBe('Title ageing00000')
    expect(isExpired(saved[1])).toBe(false)
  })
})
