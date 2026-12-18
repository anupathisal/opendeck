import { useEffect, useRef, useState } from 'react'
import { crossfaderGains } from '../audio/crossfader'
import { DECK_COLORS } from '../lib/deckColors'
import { formatTime } from '../lib/time'
import { searchVideos, getVideos, YouTubeApiError, type YouTubeVideo } from '../youtube/api'
import { loadYouTubeIframeApi, playerErrorMessage, type YTPlayer } from '../youtube/iframeApi'
import { parseYouTubeUrl } from '../youtube/parseUrl'
import { useYouTube, type YTDeckId } from '../youtube/store'

const PLAYING = 1

/** One official YouTube player, always visible (at least 200 x 200 px, as YouTube requires). */
function YouTubeDeck({ deck }: { deck: YTDeckId }) {
  const video = useYouTube((s) => s.decks[deck].video)
  const volume = useYouTube((s) => s.decks[deck].volume)
  const balance = useYouTube((s) => s.balance)
  const { setVolume, load } = useYouTube.getState()
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const currentId = useRef<string | null>(null)
  const [ready, setReady] = useState(false)
  const [state, setState] = useState(-1)
  const [error, setError] = useState<{ id: string | null; text: string } | null>(null)
  const color = DECK_COLORS[deck]

  useEffect(() => {
    let dead = false
    loadYouTubeIframeApi()
      .then((YT) => {
        if (dead || !host.current) return
        const el = document.createElement('div')
        host.current.appendChild(el)
        player.current = new YT.Player(el, {
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, enablejsapi: 1, origin: window.location.origin },
          events: {
            onReady: () => setReady(true),
            onStateChange: (e) => {
              setState(e.data)
              // Show the title the player reports for pasted links (nothing is stored).
              const d = player.current?.getVideoData?.()
              const v = useYouTube.getState().decks[deck].video
              if (v && d?.title && v.title === '' && d.video_id === v.id) load(deck, { ...v, title: d.title, channel: d.author ?? '' })
            },
            onError: (e) => setError({ id: currentId.current, text: playerErrorMessage(e.data) }),
          },
        })
      })
      .catch((e: Error) => setError({ id: null, text: e.message }))
    return () => {
      dead = true
      // Leaving YouTube Mode removes the players, so nothing plays in the background.
      player.current?.destroy()
      player.current = null
    }
  }, [deck, load])

  useEffect(() => {
    if (!ready || !video) return
    currentId.current = video.id
    player.current?.cueVideoById({ videoId: video.id })
  }, [ready, video?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return
    const g = crossfaderGains(balance, 'smooth')
    player.current?.setVolume(Math.round(volume * (deck === 'A' ? g.a : g.b) * 100))
  }, [ready, volume, balance, deck])

  const playing = state === PLAYING
  const shownError = error && (error.id === null || error.id === video?.id) ? error.text : null
  return (
    <section aria-label={`YouTube player ${deck}`} data-testid={`yt-deck-${deck}`}
      className="flex min-w-0 flex-col gap-2 rounded-2xl border bg-ink-900 p-3" style={{ borderColor: `${color}55` }}>
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-md text-sm font-bold text-ink-950" style={{ background: color }}>{deck}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white" data-testid={`yt-title-${deck}`}>{video ? video.title || 'YouTube video' : 'No video loaded'}</p>
          <p className="truncate text-xs text-ink-400">{video ? `${video.channel ? `${video.channel} \u00b7 ` : ''}on YouTube` : 'Search or paste a YouTube link below'}</p>
        </div>
      </div>
      <div ref={host} data-testid={`yt-player-${deck}`}
        className="relative aspect-video min-h-[200px] w-full min-w-[200px] overflow-hidden rounded-lg bg-black [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
      {shownError && <p className="text-xs text-red-300" role="alert">{shownError}</p>}
      <div className="flex items-center gap-3">
        <button disabled={!ready || !video} data-testid={`yt-play-${deck}`}
          onClick={() => (playing ? player.current?.pauseVideo() : player.current?.playVideo())}
          className="h-10 w-20 rounded-full border text-sm font-semibold disabled:opacity-30" style={{ borderColor: color, color }}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <label className="flex flex-1 items-center gap-2 text-xs text-ink-400">
          Volume
          <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(deck, Number(e.target.value))}
            className="od-range flex-1" aria-label={`Player ${deck} volume`} data-testid={`yt-volume-${deck}`} />
        </label>
      </div>
    </section>
  )
}

/** Moves the two players' own volume controls against each other. No audio is processed. */
function Balance() {
  const balance = useYouTube((s) => s.balance)
  const setBalance = useYouTube((s) => s.setBalance)
  const anim = useRef<number | null>(null)
  const fadeTo = (target: number, seconds = 4) => {
    if (anim.current) cancelAnimationFrame(anim.current)
    const from = useYouTube.getState().balance
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / (seconds * 1000))
      setBalance(from + (target - from) * p)
      anim.current = p < 1 ? requestAnimationFrame(step) : null
    }
    anim.current = requestAnimationFrame(step)
  }
  useEffect(() => () => { if (anim.current) cancelAnimationFrame(anim.current) }, [])
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-ink-700 bg-ink-900 p-3 lg:w-56 lg:justify-center">
      <span className="text-[10px] uppercase tracking-wider text-ink-400">Volume balance</span>
      <div className="flex w-full items-center gap-2">
        <span className="text-xs font-bold" style={{ color: DECK_COLORS.A }}>A</span>
        <input type="range" min={0} max={1} step={0.01} value={balance} onChange={(e) => setBalance(Number(e.target.value))}
          aria-label="Volume balance between player A and player B" data-testid="yt-balance" className="od-range flex-1" />
        <span className="text-xs font-bold" style={{ color: DECK_COLORS.B }}>B</span>
      </div>
      <div className="flex gap-2">
        <button onClick={() => fadeTo(0)} data-testid="yt-fade-A" className="rounded-md border border-ink-600 px-2 py-1 text-xs text-ink-200">Fade to A</button>
        <button onClick={() => fadeTo(1)} data-testid="yt-fade-B" className="rounded-md border border-ink-600 px-2 py-1 text-xs text-ink-200">Fade to B</button>
      </div>
      <p className="text-center text-[11px] leading-snug text-ink-400">
        Uses each YouTube player's own volume. There is no beat sync, EQ or effects in YouTube Mode.
      </p>
    </div>
  )
}

function VideoRow({ v, onSave, saved }: { v: YouTubeVideo; onSave?: () => void; saved?: boolean }) {
  const load = useYouTube((s) => s.load)
  return (
    <li className="flex items-center gap-3 py-2" data-testid="yt-result">
      {v.thumbnail && <img src={v.thumbnail} alt="" width={96} height={54} loading="lazy" className="h-[54px] w-24 shrink-0 rounded object-cover" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-white" title={v.title}>{v.title}</p>
        <p className="truncate text-xs text-ink-400">{v.channel}{v.duration > 0 ? ` \u00b7 ${formatTime(v.duration).replace(/\.\d$/, '')}` : ''}</p>
      </div>
      {onSave && (
        <button onClick={onSave} className="rounded-md px-2 py-1 text-xs text-ink-400 hover:text-white" aria-label={saved ? `Remove ${v.title} from saved` : `Save ${v.title}`}>
          {saved ? 'Saved' : 'Save'}
        </button>
      )}
      {(['A', 'B'] as const).map((d) => (
        <button key={d} onClick={() => load(d, v)} className="rounded-md border px-2.5 py-1 text-xs font-semibold"
          style={{ borderColor: DECK_COLORS[d], color: DECK_COLORS[d] }} title={`Load into player ${d}`}>
          {d}
        </button>
      ))}
    </li>
  )
}

function ApiKeyForm() {
  const apiKey = useYouTube((s) => s.apiKey)
  const setApiKey = useYouTube((s) => s.setApiKey)
  const [draft, setDraft] = useState('')
  if (apiKey) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
        Your YouTube API key is saved in this browser only ({`\u2026${apiKey.slice(-4)}`}).
        <button onClick={() => setApiKey('')} className="text-ink-200 underline" data-testid="yt-key-remove">Remove key</button>
      </p>
    )
  }
  return (
    <form className="flex flex-col gap-2 rounded-lg border border-ink-700 bg-ink-850 p-3" onSubmit={(e) => { e.preventDefault(); setApiKey(draft); setDraft('') }}>
      <p className="text-sm text-white">Search needs your own free YouTube API key.</p>
      <p className="text-xs text-ink-400">
        It is stored only in this browser and sent only to Google. Restrict it to this website in Google Cloud.{' '}
        <a className="underline" href="https://github.com/anupathisal/opendeck/blob/main/docs/youtube-api-key.md" target="_blank" rel="noreferrer">How to get a key</a>.
        Pasting a YouTube link works without a key.
      </p>
      <div className="flex gap-2">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Paste your API key" aria-label="YouTube API key" data-testid="yt-key-input"
          autoComplete="off" spellCheck={false} className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-900 px-2 py-1.5 font-mono text-sm text-white" />
        <button type="submit" disabled={!draft.trim()} data-testid="yt-key-save" className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-ink-950 disabled:opacity-40">Save key</button>
      </div>
    </form>
  )
}

function YouTubeLibrary() {
  const apiKey = useYouTube((s) => s.apiKey)
  const savedList = useYouTube((s) => s.saved)
  const { save, unsave, load } = useYouTube.getState()
  const [q, setQ] = useState('')
  const [url, setUrl] = useState('')
  const [results, setResults] = useState<YouTubeVideo[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const isSaved = (id: string) => savedList.some((v) => v.id === id)

  const search = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await searchVideos(apiKey, q)
      setResults(r)
      if (!r.length) setMsg('No embeddable videos found.')
    } catch (e) {
      setMsg(e instanceof YouTubeApiError ? e.message : 'Search failed.')
    } finally {
      setBusy(false)
    }
  }

  const loadUrl = async (deck: YTDeckId) => {
    const p = parseYouTubeUrl(url)
    if (!p.ok) {
      setMsg(p.reason === 'not-youtube' ? 'That is not a YouTube link.' : 'Could not find a video in that link.')
      return
    }
    setMsg(null)
    let v: YouTubeVideo = { id: p.videoId, title: '', channel: '', thumbnail: '', duration: 0, fetchedAt: Date.now() }
    if (apiKey) {
      try {
        v = (await getVideos(apiKey, [p.videoId]))[0] ?? v
      } catch {
        /* the player still loads the video and shows its title */
      }
    }
    load(deck, v)
    setUrl('')
  }

  return (
    <section aria-label="YouTube search" className="flex flex-col gap-3 rounded-2xl border border-ink-700 bg-ink-900 p-4" data-testid="yt-library">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault() }}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube link" aria-label="YouTube link" data-testid="yt-url-input"
          className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white placeholder:text-ink-400" />
        {(['A', 'B'] as const).map((d) => (
          <button key={d} type="button" disabled={!url.trim()} onClick={() => void loadUrl(d)} data-testid={`yt-url-${d}`}
            className="rounded-md border px-3 py-1.5 text-sm font-semibold disabled:opacity-30" style={{ borderColor: DECK_COLORS[d], color: DECK_COLORS[d] }}>
            Load {d}
          </button>
        ))}
      </form>
      <ApiKeyForm />
      {apiKey && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search YouTube" aria-label="Search YouTube" data-testid="yt-search-input"
            className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white placeholder:text-ink-400" />
          <button type="submit" disabled={busy || !q.trim()} data-testid="yt-search-btn" className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-ink-950 disabled:opacity-40">
            {busy ? 'Searching\u2026' : 'Search'}
          </button>
        </form>
      )}
      {msg && <p className="text-sm text-amber-200" role="status" data-testid="yt-message">{msg}</p>}
      {results.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-400">Results from YouTube</h3>
          <ul className="flex max-h-96 flex-col divide-y divide-ink-700 overflow-auto" data-testid="yt-results">
            {results.map((v) => <VideoRow key={v.id} v={v} saved={isSaved(v.id)} onSave={() => (isSaved(v.id) ? unsave(v.id) : save(v))} />)}
          </ul>
        </div>
      )}
      {savedList.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-400">Saved from YouTube <span className="normal-case">(kept 30 days, as YouTube requires)</span></h3>
          <ul className="flex max-h-72 flex-col divide-y divide-ink-700 overflow-auto" data-testid="yt-saved">
            {savedList.map((v) => <VideoRow key={v.id} v={v} saved onSave={() => unsave(v.id)} />)}
          </ul>
        </div>
      )}
    </section>
  )
}

/**
 * YouTube Mode: two official YouTube players side by side. This mode is a
 * player, not a mixer: YouTube's terms do not allow separating or modifying
 * the audio of its videos, so Full DJ features are not available here.
 */
export function YouTubeMode() {
  useEffect(() => {
    void useYouTube.getState().refreshSaved()
  }, [])
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3" data-testid="layout-youtube">
      <div className="rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-ink-200" data-testid="yt-notice">
        <strong className="text-white">YouTube Mode</strong> plays videos in YouTube's own players. OpenDeck does not touch their audio:
        no EQ, effects, beat sync, key lock, Automix or recording. For those, use <strong className="text-white">Full DJ Mode</strong> with your own music files.{' '}
        By using YouTube Mode you agree to the{' '}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer" className="underline">YouTube Terms of Service</a>; see the{' '}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="underline">Google Privacy Policy</a>.
      </div>
      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="min-w-0 flex-1"><YouTubeDeck deck="A" /></div>
        <Balance />
        <div className="min-w-0 flex-1"><YouTubeDeck deck="B" /></div>
      </div>
      <YouTubeLibrary />
    </main>
  )
}
