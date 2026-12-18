import { useRef, useState } from 'react'
import { peekEngine, type DeckId } from '../audio/engine'
import { beatsInRange } from '../analysis/grid'
import { useAnimationFrame } from '../hooks/useAnimationFrame'
import { deckBands, useApp } from '../state/store'
import { HOT_CUE_COLORS } from '../lib/deckColors'

const ZOOMS = [2, 4, 8, 16, 32] // seconds visible

/**
 * Zoomed waveform that scrolls past a fixed centre playhead. Three bands
 * (low, mid, high), beat and bar markers, cue point. Drag to scrub.
 */
export function ScrollingWaveform({ deck, color }: { deck: DeckId; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoomIdx, setZoomIdx] = useState(2)
  const drag = useRef<{ x: number; t: number } | null>(null)
  const span = ZOOMS[zoomIdx]

  useAnimationFrame(() => {
    const cv = canvas.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.round(cv.clientWidth * dpr))
    const h = Math.max(1, Math.round(cv.clientHeight * dpr))
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const g = cv.getContext('2d')
    if (!g) return
    const st = useApp.getState().decks[deck]
    const player = peekEngine()?.decks[deck]
    const pos = player?.position ?? 0
    const bands = deckBands[deck]
    const mid = h / 2
    const t0 = pos - span / 2
    const pxPerSec = w / span

    g.fillStyle = '#0d1016'
    g.fillRect(0, 0, w, h)

    // Loop region.
    const loop = player?.loop
    if (loop && st.status === 'ready') {
      const lx = (loop.start - t0) * pxPerSec, rx = (loop.end - t0) * pxPerSec
      g.fillStyle = loop.active ? 'rgba(52,211,153,0.18)' : 'rgba(52,211,153,0.07)'
      g.fillRect(lx, 0, rx - lx, h)
      g.fillStyle = 'rgba(52,211,153,0.9)'
      g.fillRect(lx, 0, 2 * dpr, h)
      g.fillRect(rx - 2 * dpr, 0, 2 * dpr, h)
    }

    // Beat grid behind the waveform.
    if (st.bpm > 0 && st.status === 'ready') {
      g.font = `${10 * dpr}px ui-monospace, monospace`
      for (const b of beatsInRange({ bpm: st.bpm, firstBeat: st.firstBeat }, Math.max(0, t0), Math.min(st.duration, t0 + span))) {
        const x = Math.round((b.time - t0) * pxPerSec)
        const bar = ((b.beat % 4) + 4) % 4 === 0
        g.fillStyle = bar ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)'
        g.fillRect(x, 0, bar ? 2 * dpr : dpr, h)
        if (bar && span <= 16) {
          g.fillStyle = 'rgba(255,255,255,0.55)'
          g.fillText(String(Math.floor(b.beat / 4) + 1), x + 3 * dpr, 11 * dpr)
        }
      }
    }

    if (bands) {
      const n = bands.low.length
      for (let x = 0; x < w; x++) {
        const t = t0 + x / pxPerSec
        if (t < 0 || t >= st.duration) continue
        const i = Math.min(n - 1, Math.floor(t * bands.rate))
        const lo = bands.low[i], mi = bands.mid[i], hi = bands.high[i]
        const hl = lo * mid * 0.95, hm = mi * mid * 0.8, hh = hi * mid * 0.6
        const past = t < pos
        g.globalAlpha = past ? 0.55 : 1
        g.fillStyle = color
        g.fillRect(x, mid - hl, 1, hl * 2)
        g.fillStyle = 'rgba(199,210,254,0.85)'
        g.fillRect(x, mid - hm, 1, hm * 2)
        g.fillStyle = 'rgba(255,255,255,0.9)'
        g.fillRect(x, mid - hh, 1, hh * 2)
      }
      g.globalAlpha = 1
    } else if (st.status === 'ready') {
      g.fillStyle = 'rgba(255,255,255,0.5)'
      g.font = `${12 * dpr}px system-ui, sans-serif`
      g.fillText(st.analysis === 'failed' ? 'Waveform unavailable' : 'Analysing...', 10 * dpr, mid + 4 * dpr)
    }

    // Cue point.
    if (st.status === 'ready') {
      const cx = Math.round((st.cuePoint - t0) * pxPerSec)
      if (cx >= 0 && cx <= w) {
        g.fillStyle = '#fbbf24'
        g.fillRect(cx, 0, 2 * dpr, h)
        g.beginPath(); g.moveTo(cx - 6 * dpr, h); g.lineTo(cx + 6 * dpr, h); g.lineTo(cx, h - 8 * dpr); g.closePath(); g.fill()
      }
    }
    // Hot cues.
    st.hotCues.forEach((hc, i) => {
      if (hc === null || st.status !== 'ready') return
      const x = Math.round((hc - t0) * pxPerSec)
      if (x < -20 || x > w) return
      g.fillStyle = HOT_CUE_COLORS[i]
      g.fillRect(x, 0, 2 * dpr, h)
      g.fillRect(x, 0, 14 * dpr, 13 * dpr)
      g.fillStyle = '#000'
      g.font = `bold ${10 * dpr}px system-ui, sans-serif`
      g.fillText(String(i + 1), x + 4 * dpr, 10 * dpr)
    })
    // Fixed playhead.
    g.fillStyle = '#ffffff'
    g.fillRect(Math.round(w / 2) - dpr, 0, 2 * dpr, h)
  })

  return (
    <div className="relative">
      <canvas
        ref={canvas}
        data-testid={`zoom-waveform-${deck}`}
        aria-label={`Deck ${deck} zoomed waveform. Drag to scrub.`}
        className="h-28 w-full cursor-grab rounded-lg active:cursor-grabbing"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          const p = peekEngine()?.decks[deck]
          if (!p?.buffer) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, t: p.position }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const dt = ((drag.current.x - e.clientX) / e.currentTarget.clientWidth) * span
          useApp.getState().seek(deck, drag.current.t + dt)
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <div className="absolute right-1.5 top-1.5 flex gap-1">
        <button aria-label="Zoom in" title="Zoom in" disabled={zoomIdx === 0} onClick={() => setZoomIdx(zoomIdx - 1)}
          className="h-6 w-6 rounded bg-black/50 text-sm text-white disabled:opacity-30">+</button>
        <button aria-label="Zoom out" title="Zoom out" disabled={zoomIdx === ZOOMS.length - 1} onClick={() => setZoomIdx(zoomIdx + 1)}
          className="h-6 w-6 rounded bg-black/50 text-sm text-white disabled:opacity-30">-</button>
      </div>
    </div>
  )
}
