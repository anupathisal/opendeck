import { useRef, useState } from 'react'
import type { DeckId } from '../audio/engine'
import { FX_BEAT_CHOICES, type FxType } from '../audio/fx'
import { formatTime } from '../lib/time'
import { HOT_CUE_COUNT, LOOP_BEAT_CHOICES, useApp } from '../state/store'
import { Knob } from './Knob'
import { HOT_CUE_COLORS } from '../lib/deckColors'


const beatLabel = (b: number) => (b < 1 ? `1/${Math.round(1 / b)}` : String(b))
type Tab = 'cues' | 'loops' | 'fx'

function HotCuePad({ deck, slot }: { deck: DeckId; slot: number }) {
  const at = useApp((s) => s.decks[deck].hotCues[slot])
  const ready = useApp((s) => s.decks[deck].status === 'ready')
  const { hotCue, clearHotCue } = useApp.getState()
  const press = useRef<number | null>(null)
  const longPressed = useRef(false)
  const set = at !== null && at !== undefined
  const color = HOT_CUE_COLORS[slot]
  return (
    <button
      disabled={!ready}
      data-testid={`hotcue-${deck}-${slot + 1}`}
      title={set ? `Hot cue ${slot + 1} at ${formatTime(at)}. Click to jump; right-click or hold to delete.` : `Empty hot cue ${slot + 1}. Click to set it at the playhead.`}
      className="relative h-12 rounded-lg border text-left text-xs font-semibold transition-colors disabled:opacity-30 sm:h-11"
      style={set ? { background: `${color}33`, borderColor: color, color: '#fff' } : { borderColor: '#2c3342', color: '#6b7587' }}
      onPointerDown={() => {
        longPressed.current = false
        if (set) press.current = window.setTimeout(() => { longPressed.current = true; clearHotCue(deck, slot) }, 650)
      }}
      onPointerUp={() => { if (press.current) clearTimeout(press.current); press.current = null }}
      onPointerLeave={() => { if (press.current) clearTimeout(press.current); press.current = null }}
      onClick={(e) => {
        if (longPressed.current) return
        if (e.ctrlKey || e.metaKey) clearHotCue(deck, slot)
        else hotCue(deck, slot)
      }}
      onContextMenu={(e) => { e.preventDefault(); if (set) clearHotCue(deck, slot) }}
    >
      <span className="absolute left-2 top-1.5">{slot + 1}</span>
      {set && <span className="absolute bottom-1.5 left-2 font-mono text-[10px] font-normal opacity-80">{formatTime(at)}</span>}
    </button>
  )
}

function Loops({ deck }: { deck: DeckId }) {
  const d = useApp((s) => s.decks[deck])
  const { beatLoop, loopIn, loopOut, toggleLoop, resizeLoop } = useApp.getState()
  const ready = d.status === 'ready'
  const active = !!d.loop?.active
  const btn = 'h-10 rounded-md border text-xs font-semibold disabled:opacity-30'
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-8 gap-1">
        {LOOP_BEAT_CHOICES.map((b) => {
          const on = active && Math.abs(d.loopBeats - b) < 1e-6
          return (
            <button key={b} disabled={!ready || !(d.bpm > 0)} onClick={() => (on ? toggleLoop(deck) : beatLoop(deck, b))}
              data-testid={`loop-${deck}-${beatLabel(b)}`}
              title={`${beatLabel(b)} beat loop`}
              className={`${btn} ${on ? 'border-emerald-400 bg-emerald-400/20 text-white' : 'border-ink-600 text-ink-200'}`}>
              {beatLabel(b)}
            </button>
          )
        })}
      </div>
      <div className="grid grid-cols-5 gap-1">
        <button disabled={!ready} onClick={() => loopIn(deck)} className={`${btn} ${d.loopInPoint !== null ? 'border-emerald-400 text-emerald-300' : 'border-ink-600 text-ink-200'}`} title="Loop in (snaps to the beat grid)">IN</button>
        <button disabled={!ready || d.loopInPoint === null} onClick={() => loopOut(deck)} className={`${btn} border-ink-600 text-ink-200`} title="Loop out: starts the loop">OUT</button>
        <button disabled={!ready || (!d.loop && !(d.bpm > 0))} onClick={() => toggleLoop(deck)} data-testid={`loop-toggle-${deck}`}
          className={`${btn} ${active ? 'border-emerald-400 bg-emerald-400 text-ink-950' : 'border-ink-600 text-ink-200'}`}
          title={active ? 'Exit loop' : d.loop ? 'Reloop: jump back into the last loop' : 'Start a beat loop'}>
          {active ? 'EXIT' : d.loop ? 'RELOOP' : 'LOOP'}
        </button>
        <button disabled={!ready || !d.loop} onClick={() => resizeLoop(deck, 0.5)} className={`${btn} border-ink-600 text-ink-200`} title="Halve the loop">1/2</button>
        <button disabled={!ready || !d.loop} onClick={() => resizeLoop(deck, 2)} className={`${btn} border-ink-600 text-ink-200`} title="Double the loop">x2</button>
      </div>
      <p className="text-[11px] text-ink-400" data-testid={`loop-status-${deck}`}>
        {d.loop ? `${active ? 'Looping' : 'Loop ready'}: ${formatTime(d.loop.start)} to ${formatTime(d.loop.end)}` : d.loopInPoint !== null ? `Loop in at ${formatTime(d.loopInPoint)}, press OUT` : d.bpm > 0 ? 'Pick a beat length to loop from the last beat.' : 'Beat loops need a BPM.'}
      </p>
    </div>
  )
}

const FX_LABELS: Record<FxType, { name: string; param: string; beats: string }> = {
  echo: { name: 'Echo', param: 'Feedback', beats: 'Time' },
  reverb: { name: 'Reverb', param: 'Size', beats: '' },
  filter: { name: 'Filter', param: 'Reso', beats: 'Sweep' },
}

function Fx({ deck, color }: { deck: DeckId; color: string }) {
  const fx = useApp((s) => s.mixer.fx[deck])
  const setFx = useApp((s) => s.setFx)
  const L = FX_LABELS[fx.type]
  return (
    <div className="flex flex-col gap-2" data-testid={`fx-${deck}`}>
      <div className="flex gap-1">
        {(Object.keys(FX_LABELS) as FxType[]).map((t) => (
          <button key={t} onClick={() => setFx(deck, { type: t })} aria-pressed={fx.type === t}
            className={`h-9 flex-1 rounded-md border text-xs font-semibold ${fx.type === t ? 'border-white/60 bg-ink-700 text-white' : 'border-ink-600 text-ink-400'}`}>
            {FX_LABELS[t].name}
          </button>
        ))}
        <button onClick={() => setFx(deck, { on: !fx.on })} aria-pressed={fx.on} data-testid={`fx-on-${deck}`}
          className="h-9 w-16 rounded-md border text-xs font-bold"
          style={fx.on ? { background: color, borderColor: color, color: '#07090d' } : { borderColor: '#2c3342', color: '#c4cad6' }}>
          {fx.on ? 'ON' : 'OFF'}
        </button>
      </div>
      <div className="flex items-start justify-around">
        <Knob label="Mix" value={fx.mix} min={0} max={1} defaultValue={0.5} bipolar={false} onChange={(v) => setFx(deck, { mix: v })} format={(v) => `${Math.round(v * 100)}%`} color={color} size={40} />
        <Knob label={L.param} value={fx.param} min={0} max={1} defaultValue={0.45} bipolar={false} onChange={(v) => setFx(deck, { param: v })} format={(v) => `${Math.round(v * 100)}%`} color={color} size={40} />
        {L.beats && (
          <label className="flex flex-col items-center gap-1 text-[10px] uppercase tracking-wider text-ink-400">
            <select value={fx.beats} onChange={(e) => setFx(deck, { beats: Number(e.target.value) })}
              className="h-10 rounded bg-ink-800 px-1 font-mono text-xs normal-case text-white">
              {FX_BEAT_CHOICES.map((b) => <option key={b} value={b}>{b === 0.75 ? '3/4' : beatLabel(b)} beat</option>)}
            </select>
            {L.beats}
          </label>
        )}
      </div>
    </div>
  )
}

/** Tabbed pad section under each deck: hot cues, loops and effects. */
export function PerformancePads({ deck, color }: { deck: DeckId; color: string }) {
  const [tab, setTab] = useState<Tab>('cues')
  const fxOn = useApp((s) => s.mixer.fx[deck].on)
  const looping = useApp((s) => !!s.decks[deck].loop?.active)
  const tabBtn = (id: Tab, label: string, lit: boolean) => (
    <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-testid={`pads-${deck}-${id}`}
      className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold ${tab === id ? 'bg-ink-700 text-white' : 'text-ink-400 hover:text-white'}`}>
      {label}{lit && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
    </button>
  )
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-ink-700 bg-ink-850 p-2">
      <div role="tablist" className="flex gap-1">
        {tabBtn('cues', 'Hot cues', false)}
        {tabBtn('loops', 'Loops', looping)}
        {tabBtn('fx', 'Effects', fxOn)}
      </div>
      {tab === 'cues' && (
        <div className="grid grid-cols-4 gap-1.5">
          {Array.from({ length: HOT_CUE_COUNT }, (_, i) => <HotCuePad key={i} deck={deck} slot={i} />)}
        </div>
      )}
      {tab === 'loops' && <Loops deck={deck} />}
      {tab === 'fx' && <Fx deck={deck} color={color} />}
    </div>
  )
}
