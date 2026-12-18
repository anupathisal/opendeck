/** YouTube video IDs are 11 characters of A-Z a-z 0-9 - _ */
const ID_RE = /^[A-Za-z0-9_-]{11}$/

const HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be',
])

export function isValidVideoId(id: string): boolean {
  return ID_RE.test(id)
}

export type ParseResult =
  | { ok: true; videoId: string; startSeconds?: number }
  | { ok: false; reason: 'empty' | 'not-youtube' | 'no-video-id' | 'invalid-id' | 'malformed' }

function parseStart(v: string | null): number | undefined {
  if (!v) return undefined
  if (/^\d+$/.test(v)) return Number(v)
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

/**
 * Extracts a video ID from a YouTube URL or a bare 11-character ID.
 * Supports watch, youtu.be, shorts, embed, live, v/, music and mobile hosts.
 */
export function parseYouTubeUrl(input: string): ParseResult {
  const raw = input.trim()
  if (!raw) return { ok: false, reason: 'empty' }
  if (isValidVideoId(raw)) return { ok: true, videoId: raw }

  // Any other scheme (javascript:, data:, file:, ...) is never a YouTube link.
  const scheme = raw.match(/^([a-z][a-z0-9+.-]*):(?!\d)/i)?.[1]?.toLowerCase()
  if (scheme && scheme !== 'http' && scheme !== 'https') return { ok: false, reason: 'not-youtube' }

  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: 'not-youtube' }
  const host = url.hostname.toLowerCase()
  if (!HOSTS.has(host)) return { ok: false, reason: 'not-youtube' }

  const start = parseStart(url.searchParams.get('t') ?? url.searchParams.get('start'))
  let candidate: string | null = null
  const parts = url.pathname.split('/').filter(Boolean)

  if (host.endsWith('youtu.be')) {
    candidate = parts[0] ?? null
  } else if (parts[0] === 'watch') {
    candidate = url.searchParams.get('v')
  } else if (['shorts', 'embed', 'live', 'v', 'e'].includes(parts[0] ?? '')) {
    candidate = parts[1] ?? null
  } else if (parts.length === 0 || parts[0] === 'playlist') {
    candidate = url.searchParams.get('v')
  }

  if (!candidate) return { ok: false, reason: 'no-video-id' }
  if (!isValidVideoId(candidate)) return { ok: false, reason: 'invalid-id' }
  return start !== undefined ? { ok: true, videoId: candidate, startSeconds: start } : { ok: true, videoId: candidate }
}
