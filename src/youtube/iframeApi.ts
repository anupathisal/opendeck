/**
 * Loads YouTube's official IFrame Player API once. OpenDeck never touches
 * the audio of these players: it only uses the player's own controls
 * (play, pause, seek, volume) as YouTube documents them.
 */
export interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  stopVideo(): void
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void
  setVolume(v: number): void
  getVolume(): number
  getPlayerState(): number
  getCurrentTime(): number
  getDuration(): number
  getVideoData?(): { title?: string; author?: string; video_id?: string }
  destroy(): void
}

export interface YTNamespace {
  Player: new (el: HTMLElement | string, opts: {
    width?: number | string
    height?: number | string
    videoId?: string
    playerVars?: Record<string, string | number>
    events?: {
      onReady?: (e: { target: YTPlayer }) => void
      onStateChange?: (e: { data: number; target: YTPlayer }) => void
      onError?: (e: { data: number }) => void
    }
  }) => YTPlayer
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number }
}

declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

export const IFRAME_API_URL = 'https://www.youtube.com/iframe_api'
let loading: Promise<YTNamespace> | null = null

export function loadYouTubeIframeApi(timeoutMs = 15000): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (loading) return loading
  loading = new Promise<YTNamespace>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady
    const timer = window.setTimeout(() => {
      loading = null
      reject(new Error('The YouTube player could not be loaded. Check the internet connection or any content blocker.'))
    }, timeoutMs)
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer)
      prev?.()
      resolve(window.YT!)
    }
    const s = document.createElement('script')
    s.src = IFRAME_API_URL
    s.async = true
    s.onerror = () => {
      window.clearTimeout(timer)
      loading = null
      reject(new Error('The YouTube player could not be loaded. Check the internet connection or any content blocker.'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Player error codes from the IFrame API, in plain words. */
export function playerErrorMessage(code: number): string {
  switch (code) {
    case 2: return 'That YouTube link has an invalid video ID.'
    case 5: return 'This video cannot play in the browser\u2019s player.'
    case 100: return 'This video was not found. It may be private or removed.'
    case 101:
    case 150: return 'The owner of this video does not allow it to be played outside YouTube.'
    default: return 'The YouTube player reported an error.'
  }
}
