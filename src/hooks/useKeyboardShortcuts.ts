import { useEffect } from 'react'
import { useApp } from '../state/store'

export const SHORTCUT_HELP: [string, string][] = [
  ['Q / W', 'Deck A play-pause / cue'],
  ['P / O', 'Deck B play-pause / cue'],
  ['Left / Right', 'Crossfader towards A / B'],
  ['Shift + Left / Right', 'Crossfader fully to A / B'],
  ['Down', 'Centre the crossfader'],
]

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable || el.getAttribute('role') === 'slider')) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const s = useApp.getState()
      const x = s.mixer.crossfader
      switch (e.key.toLowerCase()) {
        case 'q': s.togglePlay('A'); break
        case 'w': s.cue('A'); break
        case 'p': s.togglePlay('B'); break
        case 'o': s.cue('B'); break
        case 'arrowleft': s.setCrossfader(e.shiftKey ? 0 : Math.max(0, x - 0.05)); break
        case 'arrowright': s.setCrossfader(e.shiftKey ? 1 : Math.min(1, x + 0.05)); break
        case 'arrowdown': s.setCrossfader(0.5); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
