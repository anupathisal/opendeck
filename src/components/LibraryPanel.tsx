import { useEffect, useRef, useState } from 'react'
import { useApp } from '../state/store'
import { useLibrary, type LibraryEntry } from '../state/library'
import { DECK_COLORS } from '../lib/deckColors'
import { formatTime } from '../lib/time'
import { AutomixPanel } from './AutomixPanel'
import { isIOS, isStandalone } from '../pwa/install'

type Tab = 'files' | 'automix' | 'playlists' | 'history'

function TrackRow({ t, children }: { t: LibraryEntry; children?: React.ReactNode }) {
  const { loadTrack } = useApp.getState()
  const { toggleFavourite, enqueue, addToPlaylist } = useLibrary.getState()
  const playlists = useLibrary((s) => s.playlists)
  return (
    <li draggable onDragStart={(e) => e.dataTransfer.setData('application/x-opendeck-track', t.id)}
      className="flex items-center gap-2 py-2" data-testid="track-row">
      <button onClick={() => toggleFavourite(t.id)} aria-pressed={t.favourite} aria-label={`Favourite ${t.name}`}
        title={t.favourite ? 'Favourite (Smart Queue prefers it)' : 'Mark as favourite'}
        className={`w-6 text-base ${t.favourite ? 'text-amber-300' : 'text-ink-600 hover:text-ink-200'}`}>
        {t.favourite ? '\u2605' : '\u2606'}
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-white" title={t.name}>{t.name}</div>
        <div className="flex gap-2 font-mono text-[11px] text-ink-400">
          <span>{t.analysed ? (t.bpm > 0 ? `${t.bpm.toFixed(1)} BPM` : 'no BPM') : 'analysing…'}</span>
          {t.camelot && <span>{t.camelot}</span>}
          {t.duration > 0 && <span>{formatTime(t.duration)}</span>}
          {t.plays > 0 && <span title={`${t.skips} skipped`}>{t.plays} play{t.plays > 1 ? 's' : ''}</span>}
        </div>
      </div>
      {children}
      <button onClick={() => enqueue(t.id)} title="Add to the Automix queue" aria-label={`Queue ${t.name}`}
        className="rounded-md border border-ink-600 px-2 py-1 text-xs text-ink-200 hover:bg-ink-700">+Q</button>
      {playlists.length > 0 && (
        <select aria-label={`Add ${t.name} to playlist`} value="" onChange={(e) => { if (e.target.value) addToPlaylist(e.target.value, t.id) }}
          className="hidden w-8 rounded-md border border-ink-600 bg-ink-850 py-1 text-xs text-ink-200 sm:block" title="Add to playlist">
          <option value="">+P</option>
          {playlists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      {(['A', 'B'] as const).map((d) => (
        <button key={d} onClick={() => void loadTrack(d, t.id)}
          className="rounded-md border px-2.5 py-1 text-xs font-semibold"
          style={{ borderColor: DECK_COLORS[d], color: DECK_COLORS[d] }}
          title={`Load into deck ${d}`}>
          {d}
        </button>
      ))}
    </li>
  )
}

function Tracks() {
  const tracks = useLibrary((s) => s.tracks)
  const { remove } = useLibrary.getState()
  const [filter, setFilter] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const shown = tracks.filter((t) => (!favOnly || t.favourite) && t.name.toLowerCase().includes(filter.toLowerCase()))
  if (tracks.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-ink-600 p-6 text-center text-sm text-ink-400">
        Add audio files from this device, or drop them here. Files are read and kept in this browser only. They are never uploaded.
      </p>
    )
  }
  return (
    <>
      <div className="flex items-center gap-2">
        <input type="search" placeholder="Filter tracks" aria-label="Filter tracks" value={filter} onChange={(e) => setFilter(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white placeholder:text-ink-400" />
        <button onClick={() => setFavOnly(!favOnly)} aria-pressed={favOnly} data-testid="filter-favourites"
          className={`rounded-md border px-2 py-1.5 text-xs ${favOnly ? 'border-amber-300 text-amber-300' : 'border-ink-600 text-ink-400'}`}>
          {'\u2605'} Favourites
        </button>
      </div>
      <ul className="flex max-h-96 flex-col divide-y divide-ink-700 overflow-auto" data-testid="library-list">
        {shown.map((t) => (
          <TrackRow key={t.id} t={t}>
            <button onClick={() => void remove(t.id)} className="px-1 text-xs text-ink-400 hover:text-red-400" title="Remove from the library and delete the stored copy">
              Remove
            </button>
          </TrackRow>
        ))}
      </ul>
    </>
  )
}

function Playlists() {
  const playlists = useLibrary((s) => s.playlists)
  const tracks = useLibrary((s) => s.tracks)
  const { createPlaylist, deletePlaylist, removeFromPlaylist, queuePlaylist } = useLibrary.getState()
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const current = playlists.find((p) => p.id === open) ?? playlists[0]
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { setOpen(createPlaylist(name)); setName('') } }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" aria-label="New playlist name" data-testid="playlist-name"
          className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white placeholder:text-ink-400" />
        <button type="submit" data-testid="playlist-create" className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-ink-950">Create</button>
      </form>
      {playlists.length === 0 ? (
        <p className="p-4 text-center text-sm text-ink-400">No playlists yet. Create one, then add songs from Tracks with the +P menu.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Playlists">
            {playlists.map((p) => (
              <button key={p.id} role="tab" aria-selected={current?.id === p.id} onClick={() => setOpen(p.id)}
                className={`rounded-md px-2 py-1 text-xs ${current?.id === p.id ? 'bg-ink-700 text-white' : 'text-ink-400'}`}>
                {p.name} <span className="text-ink-400">({p.trackIds.length})</span>
              </button>
            ))}
          </div>
          {current && (
            <div className="flex min-h-0 flex-col gap-2" data-testid="playlist-view">
              <div className="flex gap-2">
                <button onClick={() => queuePlaylist(current.id)} disabled={!current.trackIds.length} data-testid="playlist-queue"
                  className="rounded-md border border-ink-600 px-2 py-1 text-xs text-ink-200 disabled:opacity-30">Play with Automix (replace queue)</button>
                <button onClick={() => deletePlaylist(current.id)} className="rounded-md px-2 py-1 text-xs text-ink-400 hover:text-red-400">Delete playlist</button>
              </div>
              <ol className="flex max-h-96 flex-col divide-y divide-ink-700 overflow-auto">
                {current.trackIds.map((id, i) => {
                  const t = tracks.find((x) => x.id === id)
                  return t ? (
                    <TrackRow key={`${id}-${i}`} t={t}>
                      <button onClick={() => removeFromPlaylist(current.id, i)} className="px-1 text-xs text-ink-400 hover:text-red-400" title="Remove from this playlist">Remove</button>
                    </TrackRow>
                  ) : null
                })}
              </ol>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function History() {
  const history = useLibrary((s) => s.history)
  if (!history.length) return <p className="p-6 text-center text-sm text-ink-400">Songs you play show up here. Nothing has been played yet.</p>
  return (
    <ul className="flex max-h-96 flex-col divide-y divide-ink-700 overflow-auto" data-testid="history-list">
      {history.slice(0, 100).map((h, i) => (
        <li key={`${h.at}-${i}`} className="flex items-center gap-3 py-2 text-sm">
          <span className="w-14 font-mono text-xs text-ink-400">{new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          <span className="min-w-0 flex-1 truncate text-white">{h.name}</span>
          <span className="font-mono text-xs text-ink-400">{formatTime(h.seconds)}</span>
          <span className={`w-16 text-right text-xs ${h.skipped ? 'text-red-300' : 'text-emerald-300'}`}>{h.completed ? 'finished' : h.skipped ? 'skipped' : 'played'}</span>
        </li>
      ))}
    </ul>
  )
}

export function LibraryPanel() {
  const [ios] = useState(() => isIOS())
  const [installed] = useState(() => isStandalone())
  const { addFiles } = useApp.getState()
  const warning = useLibrary((s) => s.storageWarning)
  const automixOn = useLibrary((s) => s.automix.on)
  const [tab, setTab] = useState<Tab>('files')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void useLibrary.getState().init()
  }, [])

  const tabBtn = (id: Tab, label: string, note?: string) => (
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-testid={`library-tab-${id}`}
      className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? 'bg-ink-700 text-white' : 'text-ink-400 hover:text-white'}`}>
      {label}
      {note && <span className="ml-1 text-[10px] text-ink-400">{note}</span>}
    </button>
  )

  return (
    <section aria-label="Library" data-testid="library" className="flex min-h-72 shrink-0 flex-col gap-3 rounded-2xl border border-ink-700 bg-ink-900 p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files) }}
    >
      <div className="flex flex-wrap items-center gap-1" role="tablist">
        {tabBtn('files', 'Tracks')}
        {tabBtn('automix', 'Automix', automixOn ? 'on' : undefined)}
        {tabBtn('playlists', 'Playlists')}
        {tabBtn('history', 'History')}
        <div className="flex-1" />
        <input ref={input} type="file" multiple accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus" className="hidden" data-testid="library-file"
          onChange={(e) => { if (e.target.files) void addFiles(Array.from(e.target.files)); e.target.value = '' }} />
        <button onClick={() => input.current?.click()} className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-ink-950 hover:bg-ink-200">
          Add files
        </button>
      </div>
      {ios && !installed && (
        <p className="rounded-md bg-ink-850 px-3 py-2 text-xs text-ink-400" data-testid="ios-storage-tip">
          On iPhone and iPad, tap <strong className="text-ink-200">Install</strong> at the top to add OpenDeck to your Home Screen.
          Safari may clear a website&rsquo;s saved songs after about a week without a visit; installed apps keep them.
          Songs bought or downloaded in Apple Music can&rsquo;t be used (they are copy-protected): add files from the Files app.
        </p>
      )}
      {warning && <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{warning}</p>}

      {tab === 'files' && <Tracks />}
      {tab === 'automix' && <AutomixPanel />}
      {tab === 'playlists' && <Playlists />}
      {tab === 'history' && <History />}
    </section>
  )
}
