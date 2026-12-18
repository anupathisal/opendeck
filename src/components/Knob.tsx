import { useRef } from 'react'
import { useMediaQuery } from '../hooks/useMediaQuery'

interface KnobProps {
  label: string
  value: number
  min: number
  max: number
  defaultValue: number
  onChange: (v: number) => void
  format?: (v: number) => string
  color?: string
  size?: number
  bipolar?: boolean
}

/** Rotary knob: drag up/down, scroll, arrow keys; double-click resets. */
export function Knob({ label, value, min, max, defaultValue, onChange, format, color = '#e5e7eb', size: sizeProp = 44, bipolar = true }: KnobProps) {
  // Finger-sized on touch screens (Apple asks for at least 44 pt).
  const coarse = useMediaQuery('(pointer: coarse)')
  const size = coarse ? Math.max(sizeProp, 48) : sizeProp
  const drag = useRef<{ y: number; v: number } | null>(null)
  const span = max - min
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const norm = (value - min) / span
  const angle = -135 + norm * 270
  const r = size / 2 - 4
  const c = size / 2
  const arc = (a0: number, a1: number) => {
    const p = (a: number) => [c + r * Math.sin((a * Math.PI) / 180), c - r * Math.cos((a * Math.PI) / 180)]
    const [x0, y0] = p(a0)
    const [x1, y1] = p(a1)
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0
    const sweep = a1 > a0 ? 1 : 0
    return `M${x0} ${y0} A${r} ${r} 0 ${large} ${sweep} ${x1} ${y1}`
  }
  const zeroAngle = bipolar ? -135 + ((defaultValue - min) / span) * 270 : -135
  const text = format ? format(value) : value.toFixed(1)

  return (
    <div className="flex flex-col items-center gap-1 select-none" title={`${label}: ${text} (double-click to reset)`}>
      <div
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={text}
        tabIndex={0}
        className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-ns-resize"
        style={{ width: size, height: size, touchAction: 'none' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, v: value }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const dy = drag.current.y - e.clientY
          const fine = e.shiftKey ? 0.25 : 1
          onChange(clamp(drag.current.v + (dy / 160) * span * fine))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => onChange(defaultValue)}
        onWheel={(e) => onChange(clamp(value - Math.sign(e.deltaY) * span * 0.02))}
        onKeyDown={(e) => {
          const step = span * (e.shiftKey ? 0.01 : 0.05)
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { onChange(clamp(value + step)); e.preventDefault() }
          else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { onChange(clamp(value - step)); e.preventDefault() }
          else if (e.key === 'Home' || e.key === '0') { onChange(defaultValue); e.preventDefault() }
        }}
      >
        <svg width={size} height={size} aria-hidden="true">
          <circle cx={c} cy={c} r={r - 5} fill="#1f2430" stroke="#2c3342" />
          <path d={arc(-135, 135)} stroke="#2c3342" strokeWidth="3" fill="none" strokeLinecap="round" />
          {Math.abs(angle - zeroAngle) > 0.5 && (
            <path d={arc(Math.min(zeroAngle, angle), Math.max(zeroAngle, angle))} stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" />
          )}
          <line
            x1={c} y1={c}
            x2={c + (r - 7) * Math.sin((angle * Math.PI) / 180)}
            y2={c - (r - 7) * Math.cos((angle * Math.PI) / 180)}
            stroke="#f3f4f6" strokeWidth="2.5" strokeLinecap="round"
          />
        </svg>
      </div>
      <span className="text-[10px] uppercase tracking-wider text-ink-400">{label}</span>
    </div>
  )
}
