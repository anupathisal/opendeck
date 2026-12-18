/**
 * YouTube Data API v3 client (search and video details). Requests go
 * straight from the browser to Google with the user's own API key; OpenDeck
 * has no server. Only the fields shown in the UI are kept.
 */
export const YT_API_BASE = 'https://www.googleapis.com/youtube/v3'

export interface YouTubeVideo {
  id: string
  title: string
  channel: string
  thumbnail: string
  /** Seconds; 0 if unknown (live streams). */
  duration: number
  /** When this metadata was fetched (ms). YouTube allows keeping it for at most 30 days. */
  fetchedAt: number
}

export type YouTubeErrorCode = 'no-key' | 'key-invalid' | 'quota' | 'forbidden' | 'network' | 'other'

export class YouTubeApiError extends Error {
  readonly code: YouTubeErrorCode
  constructor(code: YouTubeErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const MESSAGES: Record<YouTubeErrorCode, string> = {
  'no-key': 'Add your YouTube API key to search. Pasting a YouTube link works without one.',
  'key-invalid': 'YouTube did not accept this API key. Check that it was copied in full and that the YouTube Data API v3 is enabled for it.',
  quota: 'This API key has used up its daily YouTube quota (about 100 searches a day). It resets at midnight Pacific Time. Pasting links still works.',
  forbidden: 'YouTube refused the request. If the key is restricted to certain websites, add this site\u2019s address to the key\u2019s allowed websites.',
  network: 'Could not reach YouTube. Check the internet connection.',
  other: 'YouTube returned an error. Try again in a moment.',
}

export function errorFor(code: YouTubeErrorCode): YouTubeApiError {
  return new YouTubeApiError(code, MESSAGES[code])
}

/** Maps a Data API error response to a clear message. */
export function mapApiError(status: number, body: unknown): YouTubeApiError {
  const err = (body as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } })?.error
  const reasons = [...(err?.errors ?? []), ...(err?.details ?? [])].map((e) => e.reason ?? '')
  if (reasons.some((r) => /keyInvalid|API_KEY_INVALID|badRequest/.test(r)) && status === 400) return errorFor('key-invalid')
  if (reasons.some((r) => /quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(r))) return errorFor('quota')
  if (status === 400) return errorFor('key-invalid')
  if (status === 403) return errorFor('forbidden')
  return errorFor('other')
}

/** ISO 8601 duration (PT1H2M3S) to seconds. */
export function parseIsoDuration(iso: string | undefined): number {
  const m = iso?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/)
  if (!m) return 0
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)
}

type Fetch = typeof fetch

async function call(path: string, params: Record<string, string>, key: string, f: Fetch): Promise<unknown> {
  if (!key) throw errorFor('no-key')
  const url = new URL(`${YT_API_BASE}/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set('key', key)
  let res: Response
  try {
    res = await f(url.toString(), { headers: { Accept: 'application/json' } })
  } catch {
    throw errorFor('network')
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw mapApiError(res.status, body)
  return body
}

interface VideoResource {
  id: string
  snippet?: { title?: string; channelTitle?: string; thumbnails?: Record<string, { url?: string }> }
  contentDetails?: { duration?: string }
  status?: { embeddable?: boolean }
}

/** Details for up to 50 videos. Videos that cannot be embedded are left out. */
export async function getVideos(key: string, ids: string[], f: Fetch = fetch): Promise<YouTubeVideo[]> {
  if (!ids.length) return []
  const body = (await call('videos', { part: 'snippet,contentDetails,status', id: ids.slice(0, 50).join(','), maxResults: '50' }, key, f)) as { items?: VideoResource[] }
  const now = Date.now()
  const byId = new Map((body.items ?? []).map((v) => [v.id, v]))
  const out: YouTubeVideo[] = []
  for (const id of ids) {
    const v = byId.get(id)
    if (!v || v.status?.embeddable === false) continue
    const th = v.snippet?.thumbnails ?? {}
    out.push({
      id,
      title: v.snippet?.title ?? '',
      channel: v.snippet?.channelTitle ?? '',
      thumbnail: th.medium?.url ?? th.default?.url ?? '',
      duration: parseIsoDuration(v.contentDetails?.duration),
      fetchedAt: now,
    })
  }
  return out
}

/** Searches YouTube for embeddable videos. The query is sent exactly as typed. */
export async function searchVideos(key: string, query: string, f: Fetch = fetch): Promise<YouTubeVideo[]> {
  if (!query.trim()) return []
  const body = (await call('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '15', q: query }, key, f)) as {
    items?: { id?: { videoId?: string } }[]
  }
  const ids = (body.items ?? []).map((i) => i.id?.videoId).filter((x): x is string => !!x)
  return getVideos(key, ids, f)
}

/** YouTube allows keeping API data for at most 30 days without refreshing it. */
export const MAX_METADATA_AGE_MS = 30 * 24 * 3600 * 1000
export const isExpired = (v: YouTubeVideo, now = Date.now()) => now - v.fetchedAt > MAX_METADATA_AGE_MS
