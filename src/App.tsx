import { useState } from 'react'
import { DeckPanel } from './components/DeckPanel'
import { DECK_COLORS } from './lib/deckColors'
import { LibraryPanel } from './components/LibraryPanel'
import { AudioSettings } from './components/AudioSettings'
import { MixerPanel } from './components/MixerPanel'
import { SHORTCUT_HELP, useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useApp, type MobileTab } from './state/store'
import { useYouTube } from './youtube/store'
import { YouTubeMode } from './components/YouTubeMode'
import { InstallButton, UpdateNotice } from './components/AppInstall'
import { tryResume, useAudioRunState, useWakeLock } from './audio/lifecycle'

function ModeSwitch() {
  const mode = useYouTube((s) => s.mode)
  const setMode = useYouTube((s) => s.setMode)
  const tab = (id: 'dj' | 'youtube', label: string, title: string) => (
    <button role="tab" aria-selected={mode === id} onClick={() => setMode(id)} data-testid={`mode-${id}`} title={title}
      className={`rounded-md px-2.5 py-1 ${mode === id ? 'bg-ink-600 font-semibold text-white' : 'text-ink-400 hover:text-white'}`}>
      {label}
    </button>
  )
  return (
    <div role="tablist" aria-label="Mode" className="ml-2 flex rounded-lg bg-ink-800 p-0.5 text-xs">
      {tab('dj', 'Full DJ', 'Full DJ Mode: your own music files, with mixing, sync and effects')}
      {tab('youtube', 'YouTube', 'YouTube Mode: two official YouTube players, no audio processing')}
    </div>
  )
}

function Header({ onHelp, onAudio }: { onHelp: () => void; onAudio: () => void }) {
  const ready = useApp((s) => s.audioReady)
  return (
    <header className="flex items-center gap-3 border-b border-ink-700 bg-ink-900 px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
      <div className="flex items-center gap-2">
        <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="11" cy="16" r="9" fill="none" stroke={DECK_COLORS.A} strokeWidth="3" />
          <circle cx="21" cy="16" r="9" fill="none" stroke={DECK_COLORS.B} strokeWidth="3" />
        </svg>
        <span className="hidden text-base font-bold tracking-tight text-white sm:inline">OpenDeck</span>
      </div>
      <ModeSwitch />
      <div className="flex-1" />
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-400" data-testid="audio-status">
        <span className={`h-2 w-2 rounded-full ${ready ? 'bg-emerald-400' : 'bg-ink-600'}`} />
        {ready ? 'Audio on' : 'Audio off'}
      </span>
      <button onClick={onAudio} disabled={!ready} data-testid="open-audio-settings" className="rounded-md border border-ink-600 px-2.5 py-1 text-xs text-ink-200 hover:bg-ink-700 disabled:opacity-40" title="Output devices and headphone cue">
        Audio
      </button>
      <InstallButton />
      <button onClick={onHelp} className="hidden rounded-md border border-ink-600 px-2.5 py-1 text-xs text-ink-200 hover:bg-ink-700 sm:inline-block" title="Keyboard shortcuts">
        Shortcuts
      </button>
    </header>
  )
}

function StartOverlay() {
  const ready = useApp((s) => s.audioReady)
  const err = useApp((s) => s.audioError)
  const start = useApp((s) => s.startAudio)
  const mode = useYouTube((s) => s.mode)
  if (ready || mode === 'youtube') return null
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-ink-950/85 p-6 backdrop-blur-sm">
      <div className="max-w-sm rounded-2xl border border-ink-700 bg-ink-900 p-6 text-center">
        <h1 className="text-xl font-bold text-white">Welcome to OpenDeck</h1>
        <p className="mt-2 text-sm text-ink-400">
          Browsers only allow sound after you tap, so start the audio engine first. Your music stays on this device.
        </p>
        <button data-testid="start-audio" onClick={() => void start()} className="mt-5 w-full rounded-xl bg-white py-3 text-base font-bold text-ink-950 hover:bg-ink-200">
          Start audio
        </button>
        {err && <p className="mt-3 text-sm text-red-400">{err}</p>}
        <button data-testid="start-youtube" onClick={() => useYouTube.getState().setMode('youtube')} className="mt-3 w-full rounded-xl border border-ink-600 py-2.5 text-sm font-semibold text-ink-200 hover:bg-ink-800">
          Use YouTube Mode instead
        </button>
        <p className="mt-4 text-xs text-ink-400">On iPhone, keep OpenDeck on screen: iOS pauses web audio in the background.</p>
      </div>
    </div>
  )
}

/** Shown when the phone paused the sound (a call, Siri, an alarm, another app). One tap restarts it. */
function AudioPaused() {
  const ready = useApp((s) => s.audioReady)
  const state = useAudioRunState()
  if (!ready || state === 'running' || state === 'none') return null
  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <button data-testid="audio-resume" onClick={() => void tryResume()}
        className="w-full max-w-md rounded-xl border border-amber-400/40 bg-amber-950 px-4 py-3 text-left text-sm text-amber-100 shadow-lg">
        <strong className="block text-white">Sound is paused</strong>
        Your device paused the audio (for example a call, Siri or another app). Tap here to continue.
      </button>
    </div>
  )
}

function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 flex w-[min(92vw,28rem)] -translate-x-1/2 flex-col gap-2 md:bottom-4" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} role="status" className={`pointer-events-auto flex items-start gap-3 rounded-lg border px-3 py-2 text-sm shadow-lg ${t.kind === 'error' ? 'border-red-500/40 bg-red-950 text-red-100' : 'border-ink-600 bg-ink-800 text-white'}`}>
          <span className="flex-1">{t.text}</span>
          <button onClick={() => dismiss(t.id)} className="text-xs opacity-70 hover:opacity-100" aria-label="Dismiss">Close</button>
        </div>
      ))}
    </div>
  )
}

function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className="w-full max-w-sm rounded-2xl border border-ink-700 bg-ink-900 p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white">Keyboard shortcuts</h2>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {SHORTCUT_HELP.map(([k, v]) => (
            <div key={k} className="contents"><dt className="font-mono text-white">{k}</dt><dd className="text-ink-400">{v}</dd></div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-ink-400" data-testid="about">
          OpenDeck {__APP_VERSION__} · MIT licence ·{' '}
          <a className="underline" href="https://github.com/anupathisal/opendeck" target="_blank" rel="noreferrer">Source code</a> ·{' '}
          <a className="underline" href={`${import.meta.env.BASE_URL}third-party-licenses.txt`} target="_blank" rel="noreferrer">Third-party licences</a>
        </p>
        <button onClick={onClose} className="mt-5 w-full rounded-lg bg-ink-700 py-2 text-sm text-white">Close</button>
      </div>
    </div>
  )
}

const MOBILE_TABS: { id: MobileTab; label: string }[] = [
  { id: 'A', label: 'Deck A' },
  { id: 'mixer', label: 'Mixer' },
  { id: 'B', label: 'Deck B' },
  { id: 'library', label: 'Library' },
]

export default function App() {
  useKeyboardShortcuts()
  const tab = useApp((s) => s.mobileTab)
  const setTab = useApp((s) => s.setMobileTab)
  const [help, setHelp] = useState(false)
  const [audio, setAudio] = useState(false)
  const desktop = useMediaQuery('(min-width: 1024px)')
  const show = (t: MobileTab) => (tab === t ? 'flex' : 'hidden')
  const mode = useYouTube((s) => s.mode)
  const anyPlaying = useApp((s) => s.decks.A.playing || s.decks.B.playing)
  // Keep the screen on while a deck plays: a locked iPhone stops web audio.
  useWakeLock(mode === 'dj' && anyPlaying)

  return (
    <div className="flex h-full flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <Header onHelp={() => setHelp(true)} onAudio={() => setAudio(true)} />
      {mode === 'youtube' ? (
        <YouTubeMode />
      ) : desktop ? (
        /* Desktop and tablet landscape: decks either side of the mixer, library below. */
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3" data-testid="layout-desktop">
          <div className="grid grid-cols-[1fr_auto_1fr] gap-3">
            <DeckPanel deck="A" />
            <MixerPanel />
            <DeckPanel deck="B" />
          </div>
          <LibraryPanel />
        </main>
      ) : (
        <>
          {/* Phones and narrow tablets: one panel at a time with bottom tabs. Decks stay mounted so playback state shows instantly. */}
          <main className="flex min-h-0 flex-1 flex-col overflow-auto p-3 pb-24" data-testid="layout-mobile">
            <div className={`${show('A')} flex-col`}><DeckPanel deck="A" /></div>
            <div className={`${show('mixer')} flex-col`}><MixerPanel /></div>
            <div className={`${show('B')} flex-col`}><DeckPanel deck="B" /></div>
            <div className={`${show('library')} flex-col`}><LibraryPanel /></div>
          </main>
          <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-ink-700 bg-ink-900 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]" aria-label="Panels">
            {MOBILE_TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                data-testid={`tab-${t.id}`}
                className={`py-4 text-sm font-semibold ${tab === t.id ? 'text-white' : 'text-ink-400'}`}
                style={tab === t.id && (t.id === 'A' || t.id === 'B') ? { color: DECK_COLORS[t.id] } : undefined}>
                {t.label}
              </button>
            ))}
          </nav>
        </>
      )}
      <StartOverlay />
      <AudioPaused />
      <Toasts />
      <UpdateNotice />
      {help && <HelpDialog onClose={() => setHelp(false)} />}
      {audio && <AudioSettings onClose={() => setAudio(false)} />}
    </div>
  )
}
