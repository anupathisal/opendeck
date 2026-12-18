import { useEffect, useRef } from 'react'
import { peekEngine, type DeckId } from '../audio/engine'
import { useAnimationFrame } from '../hooks/useAnimationFrame'
import { deckPeaks, useApp } from '../state/store'

/** Whole-track waveform with playhead and cue marker. Click or drag to seek. */
export function WaveformOverview({ deck, color }: { deck: DeckId; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const status = useApp((s) => s.decks[deck].status)
  const duration = useApp((s) => s.decks[deck].duration)
  const seek = useApp((s) => s.seek)
  const dragging = useRef(false)
  const last = useRef({ w: 0, h: 0, pos: -1, cue: -1, peaks: null as unknown })

  useEffect(() => {
    last.current.pos = -1 // force redraw on track change
  }, [status])

  useAnimationFrame(() => {
    const cv = canvas.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.round(cv.clientWidth * dpr))
    const h = Math.max(1, Math.round(cv.clientHeight * dpr))
    const d = peekEngine()?.decks[deck]
    const pos = d?.position ?? 0
    const cue = d?.cuePoint ?? 0
    const peaks = deckPeaks[deck]
    const L = last.current
    const px = duration > 0 ? Math.round((pos / duration) * w) : 0
    if (L.w === w && L.h === h && L.pos === px && L.cue === cue && L.peaks === peaks) return
    L.w = w; L.h = h; L.pos = px; L.cue = cue; L.peaks = peaks
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const g = cv.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, w, h)
    g.fillStyle = '#10131a'
    g.fillRect(0, 0, w, h)
    const mid = h / 2
    g.fillStyle = '#2c3342'
    g.fillRect(0, mid, w, 1)
    if (!peaks) return
    const n = peaks.max.length
    for (let x = 0; x < w; x++) {
      const i = Math.floor((x / w) * n)
      const top = mid - peaks.max[i] * mid * 0.95
      const bot = mid - peaks.min[i] * mid * 0.95
      g.fillStyle = x < px ? color : `${color}66`
      g.fillRect(x, top, 1, Math.max(1, bot - top))
    }
    if (duration > 0) {
      const cx = Math.round((cue / duration) * w)
      g.fillStyle = '#fbbf24'
      g.fillRect(cx, 0, Math.max(1, dpr), h)
      g.beginPath()
      g.moveTo(cx - 5 * dpr, 0); g.lineTo(cx + 5 * dpr, 0); g.lineTo(cx, 7 * dpr); g.closePath(); g.fill()
    }
    g.fillStyle = '#ffffff'
    g.fillRect(px - dpr, 0, 2 * dpr, h)
  })

  const seekFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    seek(deck, x * duration)
  }

  return (
    <canvas
      ref={canvas}
      data-testid={`waveform-${deck}`}
      aria-label={`Deck ${deck} waveform. Click to seek.`}
      className="h-20 w-full rounded-lg cursor-pointer"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        dragging.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        seekFromEvent(e)
      }}
      onPointerMove={(e) => dragging.current && seekFromEvent(e)}
      onPointerUp={() => (dragging.current = false)}
    />
  )
}
