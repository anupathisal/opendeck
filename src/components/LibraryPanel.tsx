import { useRef, useState } from 'react'
import { useApp } from '../state/store'
import { DECK_COLORS } from '../lib/deckColors'

type Tab = 'files' | 'playlists' | 'youtube'

export function LibraryPanel() {
  const library = useApp((s) => s.library)
  const { addFiles, loadTrack, removeTrack } = useApp.getState()
  const [tab, setTab] = useState<Tab>('files')
  const [filter, setFilter] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const shown = library.filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()))

  const tabBtn = (id: Tab, label: string, note?: string) => (
    <button
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? 'bg-ink-700 text-white' : 'text-ink-400 hover:text-white'}`}
    >
      {label}
      {note && <span className="ml-1 text-[10px] text-ink-400">{note}</span>}
    </button>
  )

  return (
    <section aria-label="Library" data-testid="library" className="flex min-h-0 flex-col gap-3 rounded-2xl border border-ink-700 bg-ink-900 p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files) }}
    >
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {tabBtn('files', 'Local files')}
        {tabBtn('playlists', 'Playlists', 'M6')}
        {tabBtn('youtube', 'YouTube', 'M7')}
        <div className="flex-1" />
        {tab === 'files' && (
          <>
            <input
              type="search"
              placeholder="Filter tracks"
              aria-label="Filter tracks"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-40 rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white placeholder:text-ink-400"
            />
            <input ref={input} type="file" multiple accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus" className="hidden" data-testid="library-file"
              onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} />
            <button onClick={() => input.current?.click()} className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-ink-950 hover:bg-ink-200">
              Add files
            </button>
          </>
        )}
      </div>

      {tab === 'files' && (
        library.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ink-600 p-6 text-center text-sm text-ink-400">
            Add audio files from this device, or drop them here. Files are read in your browser and never uploaded.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-ink-700 overflow-auto" data-testid="library-list">
            {shown.map((t) => (
              <li key={t.id} draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-opendeck-track', t.id)}
                className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-white" title={t.name}>{t.name}</span>
                <span className="hidden text-xs text-ink-400 sm:inline">{(t.size / 1048576).toFixed(1)} MB</span>
                {(['A', 'B'] as const).map((d) => (
                  <button key={d} onClick={() => void loadTrack(d, t.id)}
                    className="rounded-md border px-2.5 py-1 text-xs font-semibold"
                    style={{ borderColor: DECK_COLORS[d], color: DECK_COLORS[d] }}
                    title={`Load into deck ${d}`}>
                    {d}
                  </button>
                ))}
                <button onClick={() => removeTrack(t.id)} className="px-1 text-xs text-ink-400 hover:text-red-400" title="Remove from list">
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {tab === 'playlists' && (
        <p className="p-6 text-center text-sm text-ink-400">Playlists, history, favourites and Smart Queue are built in Milestone 6.</p>
      )}
      {tab === 'youtube' && (
        <p className="p-6 text-center text-sm text-ink-400">
          YouTube search and URL loading are built in Milestone 7. YouTube Mode is a player, not a mixer:
          YouTube's policies do not allow EQ, effects or beat sync on its audio.
        </p>
      )}
    </section>
  )
}
