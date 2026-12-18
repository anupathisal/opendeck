import { useEffect, useLayoutEffect, useRef } from 'react'

/** Calls fn on every animation frame while mounted. */
export function useAnimationFrame(fn: () => void): void {
  const ref = useRef(fn)
  useLayoutEffect(() => {
    ref.current = fn
  })
  useEffect(() => {
    let id = 0
    const tick = () => {
      ref.current()
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
}
