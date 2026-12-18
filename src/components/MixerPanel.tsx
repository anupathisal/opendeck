import { useRef } from 'react'
import { EQ_MAX_DB, EQ_MIN_DB, TRIM_MAX_DB, TRIM_MIN_DB } from '../audio/channelStrip'
import { peekEngine, type DeckId } from '../audio/engine'
import type { CrossfaderCurve } from '../audio/crossfader'
import { useAnimationFrame } from '../hooks/useAnimationFrame'
import { useApp } from '../state/store'
import { DECK_COLORS } from '../lib/deckColors'
import { Knob } from './Knob'

const fmtDb = (v: number) => (v <= EQ_MIN_DB + 0.5 ? 'kill' : `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`)
const fmtFilter = (v: number) => (Math.abs(v) < 0.02 ? 'off' : v < 0 ? `LP ${Math.round(-v * 100)}%` : `HP ${Math.round(v * 100)}%`)

function Channel({ deck }: { deck: DeckId }) {
  const c = useApp((s) => s.mixer.channels[deck])
  const setChannel = useApp((s) => s.setChannel)
  const color = DECK_COLORS[deck]
  return (
    <div className="flex flex-col items-center gap-2" data-testid={`channel-${deck}`}>
      <span className="text-xs font-bold" style={{ color }}>{deck}</span>
      <Knob label="Gain" value={c.trimDb} min={TRIM_MIN_DB} max={TRIM_MAX_DB} defaultValue={0} onChange={(v) => setChannel(deck, { trimDb: v })} format={fmtDb} color={color} size={40} />
      <Knob label="High" value={c.high} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={0} onChange={(v) => setChannel(deck, { high: v })} format={fmtDb} color={color} size={40} />
      <Knob label="Mid" value={c.mid} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={0} onChange={(v) => setChannel(deck, { mid: v })} format={fmtDb} color={color} size={40} />
      <Knob label="Low" value={c.low} min={EQ_MIN_DB} max={EQ_MAX_DB} defaultValue={0} onChange={(v) => setChannel(deck, { low: v })} format={fmtDb} color={color} size={40} />
      <Knob label="Filter" value={c.filter} min={-1} max={1} defaultValue={0} onChange={(v) => setChannel(deck, { filter: v })} format={fmtFilter} color={color} size={40} />
      <button
        aria-pressed={c.cue}
        onClick={() => setChannel(deck, { cue: !c.cue })}
        title="Headphone cue. Separate headphone output arrives with audio-device selection (Chromium only)."
        className={`rounded-md px-3 py-1 text-xs font-semibold ${c.cue ? 'bg-amber-400 text-ink-950' : 'border border-ink-600 text-ink-400'}`}
      >
        CUE
      </button>
      <input
        type="range"
        aria-label={`Deck ${deck} volume`}
        data-testid={`volume-${deck}`}
        className="od-range h-32! w-7!"
        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
        min={0}
        max={1}
        step={0.01}
        value={c.volume}
        onChange={(e) => setChannel(deck, { volume: Number(e.target.value) })}
        onDoubleClick={() => setChannel(deck, { volume: 0.8 })}
      />
    </div>
  )
}

function MasterMeter() {
  const bar = useRef<HTMLDivElement>(null)
  useAnimationFrame(() => {
    const e = peekEngine()
    const db = e ? e.readMasterDb() : -Infinity
    const pct = Number.isFinite(db) ? Math.min(100, Math.max(0, ((db + 60) / 60) * 100)) : 0
    if (bar.current) {
      bar.current.style.height = `${pct}%`
      bar.current.dataset.db = Number.isFinite(db) ? db.toFixed(1) : '-inf'
    }
  })
  return (
    <div className="relative h-32 w-2 overflow-hidden rounded bg-ink-700" title="Master level">
      <div ref={bar} data-testid="master-meter" className="absolute bottom-0 w-full bg-gradient-to-t from-emerald-500 via-yellow-400 to-red-500" style={{ height: 0 }} />
    </div>
  )
}

export function MixerPanel() {
  const m = useApp((s) => s.mixer)
  const { setCrossfader, setMaster, setCurve } = useApp.getState()
  return (
    <section aria-label="Mixer" data-testid="mixer" className="flex flex-col gap-4 rounded-2xl border border-ink-700 bg-ink-900 p-4">
      <div className="flex items-start justify-center gap-5">
        <Channel deck="A" />
        <div className="flex flex-col items-center gap-2 pt-6">
          <Knob label="Master" value={m.master} min={0} max={1.5} defaultValue={0.8} onChange={setMaster} format={(v) => `${Math.round(v * 100)}%`} bipolar={false} size={46} />
          <MasterMeter />
        </div>
        <Channel deck="B" />
      </div>
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-ink-400">
          <span style={{ color: DECK_COLORS.A }}>A</span>
          <label htmlFor="xfader">Crossfader</label>
          <span style={{ color: DECK_COLORS.B }}>B</span>
        </div>
        <input
          id="xfader"
          data-testid="crossfader"
          type="range"
          className="od-range"
          min={0}
          max={1}
          step={0.005}
          value={m.crossfader}
          onChange={(e) => setCrossfader(Number(e.target.value))}
          onDoubleClick={() => setCrossfader(0.5)}
          title="Crossfader (arrow keys; double-click to centre)"
        />
        <div className="mt-1 flex items-center justify-center gap-2 text-xs text-ink-400">
          <label htmlFor="curve">Curve</label>
          <select id="curve" className="rounded bg-ink-800 px-1 py-0.5 text-ink-200" value={m.curve} onChange={(e) => setCurve(e.target.value as CrossfaderCurve)}>
            <option value="smooth">Smooth (constant power)</option>
            <option value="linear">Linear</option>
            <option value="sharp">Sharp cut</option>
          </select>
        </div>
      </div>
    </section>
  )
}
