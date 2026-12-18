import { useState } from 'react'
import type { DeckId } from '../audio/engine'
import { useApp } from '../state/store'

/** BPM and beat-grid correction: type a BPM, halve/double, nudge, anchor at playhead, reset. */
export function GridControls({ deck }: { deck: DeckId }) {
  const d = useApp((s) => s.decks[deck])
  const { setBpm, nudgeGrid, setGridHere, resetGrid } = useApp.getState()
  // While the field is being edited it holds a draft; otherwise it shows the deck's BPM.
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (d.bpm > 0 ? d.bpm.toFixed(2) : '')
  const ready = d.status === 'ready' && d.analysis !== 'analysing'
  const btn = 'rounded border border-ink-600 px-2 py-1 text-xs text-ink-200 enabled:hover:bg-ink-700 disabled:opacity-30'

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={`grid-controls-${deck}`}>
      <label className="text-[10px] uppercase tracking-wider text-ink-400" htmlFor={`bpm-${deck}`}>BPM</label>
      <input
        id={`bpm-${deck}`}
        data-testid={`bpm-input-${deck}`}
        inputMode="decimal"
        className="w-20 rounded border border-ink-600 bg-ink-850 px-1.5 py-1 font-mono text-xs text-white"
        value={text}
        disabled={!ready}
        onFocus={() => setDraft(text)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { const v = Number(draft); if (draft !== null && v > 0 && v !== d.bpm) setBpm(deck, v); setDraft(null) }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      <button className={btn} disabled={!ready || !d.bpm} onClick={() => setBpm(deck, d.bpm / 2)} title="Halve the BPM">/2</button>
      <button className={btn} disabled={!ready || !d.bpm} onClick={() => setBpm(deck, d.bpm * 2)} title="Double the BPM">x2</button>
      <span className="mx-1 h-4 w-px bg-ink-600" />
      <button className={btn} disabled={!ready || !d.bpm} onClick={() => nudgeGrid(deck, -0.01)} title="Move the grid 10 ms earlier" aria-label="Grid earlier">&lt; grid</button>
      <button className={btn} disabled={!ready || !d.bpm} onClick={() => nudgeGrid(deck, 0.01)} title="Move the grid 10 ms later" aria-label="Grid later">grid &gt;</button>
      <button className={btn} disabled={!ready || !d.bpm} onClick={() => setGridHere(deck)} title="Put a downbeat exactly at the playhead" data-testid={`grid-here-${deck}`}>Beat here</button>
      {d.gridEdited && (
        <button className={btn} disabled={!ready} onClick={() => resetGrid(deck)} title="Go back to the detected BPM and grid">Reset</button>
      )}
    </div>
  )
}
