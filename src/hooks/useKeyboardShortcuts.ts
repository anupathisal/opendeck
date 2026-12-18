import { useEffect } from 'react'
import { useApp } from '../state/store'

export const SHORTCUT_HELP: [string, string][] = [
  ['Q / W', 'Deck A play-pause / cue'],
  ['P / O', 'Deck B play-pause / cue'],
  ['Left / Right', 'Crossfader towards A / B'],
  ['Shift + Left / Right', 'Crossfader fully to A / B'],
  ['Down', 'Centre the crossfader'],
  ['1 2 3 4', 'Deck A hot cues 1 to 4'],
  ['7 8 9 0', 'Deck B hot cues 1 to 4'],
  ['A / L', 'Deck A / B loop on or off'],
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
        case '1': case '2': case '3': case '4': s.hotCue('A', Number(e.key) - 1); break
        case '7': case '8': case '9': s.hotCue('B', Number(e.key) - 7); break
        case '0': s.hotCue('B', 3); break
        case 'a': s.toggleLoop('A'); break
        case 'l': s.toggleLoop('B'); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
