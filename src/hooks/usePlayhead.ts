import { useState } from 'react'
import { peekEngine, type DeckId } from '../audio/engine'
import { useAnimationFrame } from './useAnimationFrame'

/** Deck position in seconds, refreshed per frame but only re-rendering on 0.1 s changes. */
export function usePlayhead(deck: DeckId): number {
  const [pos, setPos] = useState(0)
  useAnimationFrame(() => {
    const p = peekEngine()?.decks[deck].position ?? 0
    const rounded = Math.floor(p * 10) / 10
    setPos((prev) => (prev === rounded ? prev : rounded))
  })
  return pos
}
