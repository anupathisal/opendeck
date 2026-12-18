import { useRef, useState } from 'react'
import type { DeckId } from '../audio/engine'
import { usePlayhead } from '../hooks/usePlayhead'
import { formatTime } from '../lib/time'
import { useApp } from '../state/store'
import { WaveformOverview } from './WaveformOverview'
import { ScrollingWaveform } from './ScrollingWaveform'
import { GridControls } from './GridControls'
import { PerformancePads } from './PerformancePads'
import { DECK_COLORS } from '../lib/deckColors'


const SHORTCUTS: Record<DeckId, { play: string; cue: string }> = {
  A: { play: 'Q', cue: 'W' },
  B: { play: 'P', cue: 'O' },
}

export function DeckPanel({ deck }: { deck: DeckId }) {
  const d = useApp((s) => s.decks[deck])
  const { togglePlay, cue, stop, setTempo, setTempoRange, loadFile, eject, bend, brake, toggleSync, setKeyLock } = useApp.getState()
  const keyLock = useApp((s) => s.mixer.keyLock[deck])
  const isMaster = useApp((s) => s.decks[deck === 'A' ? 'B' : 'A'].sync)
  const pos = usePlayhead(deck)
  const color = DECK_COLORS[deck]
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const loaded = d.status === 'ready'
  const bpmFactor = 1 + d.tempoPct / 100

  return (
    <section
      aria-label={`Deck ${deck}`}
      data-testid={`deck-${deck}`}
      className={`flex flex-col gap-3 rounded-2xl border bg-ink-900 p-4 transition-colors ${dragOver ? 'border-white/60' : 'border-ink-700'}`}
      style={{ boxShadow: `inset 0 2px 0 ${color}` }}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const id = e.dataTransfer.getData('application/x-opendeck-track')
        if (id) { void useApp.getState().loadTrack(deck, id); return }
        const f = e.dataTransfer.files?.[0]
        if (f) void loadFile(deck, f)
      }}
    >
      <header className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-lg font-bold text-ink-950" style={{ background: color }}>
          {deck}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white" data-testid={`deck-${deck}-title`}>
            {d.status === 'empty' ? 'No track loaded' : d.title}
          </p>
          <p className="text-xs text-ink-400" data-testid={`deck-${deck}-status`}>
            {d.status === 'empty' && 'Drop a file here or use Load'}
            {d.status === 'loading' && 'Loading and decoding...'}
            {d.status === 'ready' && (d.playing ? 'Playing' : 'Paused')}
            {d.status === 'error' && <span className="text-red-400">{d.error}</span>}
          </p>
        </div>
        {loaded && (
          <div className="flex shrink-0 items-center gap-2 text-right">
            <div title={d.bpm > 0 ? `Track BPM ${d.bpm.toFixed(2)}${d.gridEdited ? ' (edited)' : ''}. Confidence ${Math.round(d.bpmConfidence * 100)}%` : 'BPM unknown'}>
              <div className="font-mono text-lg font-bold leading-none text-white tabular-nums" data-testid={`deck-${deck}-bpm`}>
                {d.analysis === 'analysing' ? '...' : d.bpm > 0 ? (d.bpm * bpmFactor).toFixed(1) : '--'}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-400">
                BPM{d.bpm > 0 && d.bpmConfidence < 0.25 && !d.gridEdited ? ' ?' : ''}
              </div>
            </div>
            {d.camelot && (
              <div className="rounded-md bg-ink-700 px-1.5 py-1 text-center leading-none" title={`Estimated key ${d.keyName} (Camelot ${d.camelot}). Key estimates can be wrong.`} data-testid={`deck-${deck}-key`}>
                <div className="font-mono text-sm font-bold text-white">{d.camelot}</div>
                <div className="text-[10px] text-ink-400">{d.keyName}</div>
              </div>
            )}
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus"
          className="hidden"
          data-testid={`deck-${deck}-file`}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void loadFile(deck, f)
            e.target.value = ''
          }}
        />
        <button
          className="rounded-md border border-ink-600 px-3 py-1.5 text-xs font-medium text-ink-200 hover:bg-ink-700"
          onClick={() => fileInput.current?.click()}
          title="Load an audio file from this device"
        >
          Load
        </button>
        {d.status !== 'empty' && (
          <button className="rounded-md px-2 py-1.5 text-xs text-ink-400 hover:text-white" onClick={() => eject(deck)} title="Eject track">
            Eject
          </button>
        )}
      </header>

      <ScrollingWaveform deck={deck} color={color} />
      <div className="relative">
        <WaveformOverview deck={deck} color={color} />
        {d.status === 'loading' && (
          <div className="absolute inset-0 grid place-items-center rounded-lg bg-ink-900/70 text-xs text-ink-200">
            <span className="animate-pulse">Analysing audio...</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 font-mono text-sm tabular-nums">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-ink-400">Elapsed</div>
          <div className="text-white" data-testid={`deck-${deck}-elapsed`}>{formatTime(loaded ? pos : 0)}</div>
        </div>
        <div className="text-center">
          <div className="text-[10px] uppercase tracking-wider text-ink-400">Remaining</div>
          <div className="text-white">{formatTime(loaded ? -(Math.max(0, d.duration - pos) / bpmFactor) : 0)}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-ink-400">Length</div>
          <div className="text-white" data-testid={`deck-${deck}-duration`}>{formatTime(d.duration)}</div>
        </div>
      </div>

      {loaded && <GridControls deck={deck} />}

      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:gap-4">
        <div className="flex gap-2">
          <button
            disabled={!loaded}
            onClick={() => cue(deck)}
            data-testid={`deck-${deck}-cue`}
            title={`Cue (${SHORTCUTS[deck].cue}). Paused: set cue point. Playing: return to cue point.`}
            className="h-16 w-16 rounded-full border-2 border-amber-400 text-sm font-bold text-amber-300 enabled:hover:bg-amber-400/10 enabled:active:scale-95 disabled:opacity-30 sm:h-14 sm:w-14"
          >
            CUE
          </button>
          <button
            disabled={!loaded}
            onClick={() => togglePlay(deck)}
            data-testid={`deck-${deck}-play`}
            aria-pressed={d.playing}
            title={`Play or pause (${SHORTCUTS[deck].play})`}
            className="grid h-16 w-16 place-items-center rounded-full border-2 text-white enabled:active:scale-95 disabled:opacity-30 sm:h-14 sm:w-14"
            style={{ borderColor: color, background: d.playing ? `${color}33` : 'transparent' }}
          >
            {d.playing ? (
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1" fill="currentColor" /><rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" /></svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>
            )}
            <span className="sr-only">{d.playing ? 'Pause' : 'Play'}</span>
          </button>
          <button
            disabled={!loaded}
            onClick={() => stop(deck)}
            data-testid={`deck-${deck}-stop`}
            title="Stop and return to the start"
            className="grid h-12 w-12 place-items-center self-center rounded-full border border-ink-600 text-ink-200 enabled:hover:bg-ink-700 disabled:opacity-30"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" /></svg>
            <span className="sr-only">Stop</span>
          </button>
          <button
            disabled={!loaded || !d.playing}
            onClick={(e) => brake(deck, e.shiftKey ? 0.35 : 1.2)}
            data-testid={`deck-${deck}-brake`}
            title="Brake: slow to a stop like a turntable (shift-click for a quick vinyl stop)"
            className="h-12 self-center rounded-full border border-ink-600 px-3 text-[11px] font-semibold text-ink-200 enabled:hover:bg-ink-700 disabled:opacity-30"
          >
            BRAKE
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-ink-400">
            <span className="flex items-center gap-2">
              <label htmlFor={`tempo-${deck}`}>Tempo</label>
              {isMaster && <span className="rounded bg-ink-700 px-1.5 py-0.5 text-[9px] font-bold text-white" data-testid={`deck-${deck}-master`} title="The other deck is synced to this one">MASTER</span>}
            </span>
            <span className="font-mono text-xs normal-case text-white tabular-nums" data-testid={`deck-${deck}-tempo`}>
              {d.tempoPct > 0 ? '+' : ''}{d.tempoPct.toFixed(1)}%
            </span>
          </div>
          <input
            id={`tempo-${deck}`}
            type="range"
            className="od-range"
            min={-d.tempoRange}
            max={d.tempoRange}
            step={0.05}
            value={d.tempoPct}
            disabled={!loaded}
            onChange={(e) => setTempo(deck, Number(e.target.value))}
            onDoubleClick={() => setTempo(deck, 0)}
            title={keyLock ? 'Tempo (double-click to reset). Key lock is on: the pitch stays the same.' : 'Tempo (double-click to reset). Speed and pitch change together; turn on KEY to keep the pitch.'}
          />
          <div className="flex items-center justify-between gap-2">
            <select
              aria-label="Tempo range"
              className="rounded bg-ink-800 px-1 py-0.5 text-xs text-ink-200"
              value={d.tempoRange}
              onChange={(e) => setTempoRange(deck, Number(e.target.value))}
            >
              {[4, 8, 16, 50].map((r) => <option key={r} value={r}>{`\u00b1${r}%`}</option>)}
            </select>
            <div className="flex items-center gap-1">
              {([['-', -0.04, 'slower'], ['+', 0.04, 'faster']] as const).map(([label, amt, word]) => (
                <button key={label} disabled={!loaded}
                  aria-label={`Pitch bend ${word}`}
                  title={`Hold to nudge ${word} (pitch bend)`}
                  data-testid={`bend-${deck}-${word}`}
                  className="h-8 w-9 rounded border border-ink-600 font-mono text-sm text-ink-200 active:bg-ink-600 disabled:opacity-30"
                  style={{ touchAction: 'none' }}
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); bend(deck, amt) }}
                  onPointerUp={() => bend(deck, 0)}
                  onPointerCancel={() => bend(deck, 0)}
                >{label}</button>
              ))}
              <button className="ml-1 text-xs text-ink-400 hover:text-white" onClick={() => setTempo(deck, 0)} disabled={!loaded}>
                Reset
              </button>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-1">
            <button
              disabled={!loaded}
              onClick={() => toggleSync(deck)}
              aria-pressed={d.sync}
              data-testid={`deck-${deck}-sync`}
              title={d.sync ? 'Synced to the other deck: tempo and beats follow it. Click to release.' : 'Sync: match the other deck\'s tempo and line up the beats'}
              className="h-8 flex-1 rounded-md border text-xs font-bold disabled:opacity-30"
              style={d.sync ? { background: color, borderColor: color, color: '#07090d' } : { borderColor: '#2c3342', color: '#c4cad6' }}
            >
              SYNC
            </button>
            <button
              onClick={() => void setKeyLock(deck, !keyLock)}
              aria-pressed={keyLock}
              data-testid={`deck-${deck}-keylock`}
              title={keyLock ? 'Key lock on: tempo changes keep the original pitch' : 'Key lock off: tempo changes also change the pitch'}
              className="h-8 flex-1 rounded-md border text-xs font-bold"
              style={keyLock ? { background: color, borderColor: color, color: '#07090d' } : { borderColor: '#2c3342', color: '#c4cad6' }}
            >
              KEY LOCK
            </button>
          </div>
        </div>
      </div>
      <PerformancePads deck={deck} color={color} />
    </section>
  )
}
