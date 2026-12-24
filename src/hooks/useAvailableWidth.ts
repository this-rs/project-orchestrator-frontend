import { useEffect, useState, type RefObject } from 'react'

/**
 * The width the PARENT of an element gives it, in px; 0 until measured. The chat panel can be
 * narrow in a wide window, so a chip cannot rely on the viewport's breakpoints. (No CSS
 * container query: in some engines it would become the containing block of the chip's menu.)
 */
export function useAvailableWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const parent = ref.current?.parentElement
    if (!parent || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(parent)
    return () => observer.disconnect()
  }, [ref])
  return width
}
