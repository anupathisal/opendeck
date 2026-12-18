import { automix, useAutomixStatus } from '../automix/controller'
import { AUTOMIX_MODES, type AutomixMode } from '../automix/plan'
import { useLibrary } from '../state/library'
import { formatTime } from '../lib/time'

void automix // the controller starts and stops with the Automix setting

const MODE_INFO: Record<AutomixMode, { name: string; help: string }> = {
  basic: { name: 'Basic', help: 'Smooth crossfade from the end of one song into the start of the next.' },
  beatmatched: { name: 'Beatmatched', help: 'Matches the tempo, starts the next song on the beat and swaps the bass half-way.' },
  intelligent: { name: 'Intelligent', help: 'Beatmatched, mixing out at the outro and into the intro, then easing back to the new song\u2019s own tempo.' },
}

export function AutomixPanel() {
  const a = useLibrary((s) => s.automix)
  const smart = useLibrary((s) => s.smartQueue)
  const queue = useLibrary((s) => s.queue)
  const reasons = useLibrary((s) => s.reasons)
  const tracks = useLibrary((s) => s.tracks)
  const status = useAutomixStatus()
  const { setAutomix, setSmartQueue, dequeue, clearQueue, refill } = useLibrary.getState()

  return (
    <div className="flex min-h-0 flex-col gap-3" data-testid="automix-panel">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setAutomix({ on: !a.on })} aria-pressed={a.on} data-testid="automix-toggle"
          className={`h-9 rounded-md px-4 text-sm font-bold ${a.on ? 'bg-emerald-400 text-ink-950' : 'border border-ink-600 text-white'}`}>
          {a.on ? 'Automix ON' : 'Start Automix'}
        </button>
        <label className="flex items-center gap-1 text-xs text-ink-400">
          Mode
          <select value={a.mode} onChange={(e) => setAutomix({ mode: e.target.value as AutomixMode })} data-testid="automix-mode"
            className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white">
            {AUTOMIX_MODES.map((m) => <option key={m} value={m}>{MODE_INFO[m].name}</option>)}
          </select>
        </label>
        {a.mode === 'basic' ? (
          <label className="flex items-center gap-1 text-xs text-ink-400">
            Fade
            <select value={a.seconds} onChange={(e) => setAutomix({ seconds: Number(e.target.value) })} data-testid="automix-seconds"
              className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white">
              {[2, 4, 6, 8, 12, 16].map((s) => <option key={s} value={s}>{s} s</option>)}
            </select>
          </label>
        ) : a.mode === 'beatmatched' ? (
          <label className="flex items-center gap-1 text-xs text-ink-400">
            Length
            <select value={a.bars} onChange={(e) => setAutomix({ bars: Number(e.target.value) })} data-testid="automix-bars"
              className="rounded-md border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-white">
              {[2, 4, 8, 16, 32].map((b) => <option key={b} value={b}>{b} bars</option>)}
            </select>
          </label>
        ) : null}
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-200">
          <input type="checkbox" checked={smart} onChange={(e) => setSmartQueue(e.target.checked)} data-testid="smart-queue-toggle" />
          Smart Queue
        </label>
      </div>
      <p className="text-xs text-ink-400">{MODE_INFO[a.mode].help}</p>
      {a.on && (
        <p className="rounded-md bg-ink-850 px-3 py-2 text-sm text-white" data-testid="automix-status" aria-live="polite">
          {status.text}
          {status.nextIn !== null && <span className="ml-2 font-mono text-ink-400">mix in {formatTime(status.nextIn)}</span>}
          {status.plan && <span className="ml-2 text-xs text-ink-400">({status.plan.note})</span>}
        </p>
      )}

      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-400">Up next</h3>
        <div className="flex gap-2">
          {smart && <button onClick={() => { clearQueue(); refill() }} className="text-xs text-ink-400 hover:text-white">Shuffle picks</button>}
          <button onClick={clearQueue} className="text-xs text-ink-400 hover:text-white">Clear</button>
        </div>
      </div>
      {queue.length === 0 ? (
        <p className="text-center text-sm text-ink-400">
          {smart ? 'Smart Queue fills this from your library once songs are added and analysed.' : 'Add songs with +Q in Tracks, or queue a playlist.'}
        </p>
      ) : (
        <ol className="flex max-h-96 flex-col divide-y divide-ink-700 overflow-auto" data-testid="queue-list">
          {queue.map((id, i) => {
            const t = tracks.find((x) => x.id === id)
            if (!t) return null
            return (
              <li key={id} className="flex items-center gap-2 py-2">
                <span className="w-5 font-mono text-xs text-ink-400">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{t.favourite && <span className="text-amber-300">{'\u2605'} </span>}{t.name}</div>
                  <div className="truncate text-[11px] text-ink-400">
                    {[t.bpm > 0 ? `${t.bpm.toFixed(0)} BPM` : null, t.camelot, ...(reasons[id] ?? [])].filter(Boolean).join(' \u00b7 ')}
                  </div>
                </div>
                <button onClick={() => dequeue(i)} className="px-1 text-xs text-ink-400 hover:text-red-400" aria-label={`Remove ${t.name} from the queue`}>Remove</button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
