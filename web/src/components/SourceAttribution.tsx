import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

// YouTube attribution (BR-048; admin design, "YouTube Attribution — Source
// Label and Watch on YouTube", DD-30). Plain text only: no YouTube logo, and
// "YouTube" is never styled differently from the words around it.

type Mode = 'closed' | 'hover' | 'focus' | 'pinned'

// Only one popover is open at a time: opening one closes the one before.
let closeOpen: (() => void) | null = null

const HOVER_OPEN_MS = 150
const HOVER_CLOSE_MS = 300

/**
 * The muted source label ("from YouTube ⓘ") for a section heading row. The
 * words are always visible; the ⓘ button opens the details on hover, focus,
 * click or tap, and keeps them until dismissed (SC 1.4.13).
 */
export function SourceLabel({ text, details, resetKey }: {
  text: string
  details: string
  /** Changes when the section shows a new page, filter or period; an open popover then closes. */
  resetKey?: string | number | object
}) {
  const [mode, setMode] = useState<Mode>('closed')
  const [above, setAbove] = useState(false)
  const id = useId()
  const rootRef = useRef<HTMLSpanElement>(null)
  const popRef = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // A new page, filter or period closes the popover, even a pinned one.
  const [shownKey, setShownKey] = useState(resetKey)
  if (shownKey !== resetKey) {
    setShownKey(resetKey)
    setMode('closed')
  }
  const open = mode !== 'closed'
  const modeRef = useRef(mode)
  useEffect(() => { modeRef.current = mode }, [mode])

  const close = useCallback(() => setMode('closed'), [])
  const show = useCallback((next: Mode) => {
    if (closeOpen && closeOpen !== close) closeOpen()
    closeOpen = close
    setMode(next)
  }, [close])

  useEffect(() => () => {
    clearTimeout(timer.current)
    if (closeOpen === close) closeOpen = null
  }, [close])

  // Escape and an outside tap close it, in any mode.
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close()
    }, { signal: controller.signal })
    document.addEventListener('pointerdown', (e) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }, { signal: controller.signal })
    return () => controller.abort()
  }, [open, close])

  // Below the button, flipped above when there is no room below.
  useLayoutEffect(() => {
    if (!open || !popRef.current) return
    const rect = popRef.current.getBoundingClientRect()
    if (!above && rect.bottom > window.innerHeight && rect.height > 0) setAbove(true)
    else if (above && rect.top < 0) setAbove(false)
  }, [open, above])

  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(fn, ms)
  }
  // Timers act only on the hover state, so a pending hover never undoes a
  // focus or a pin that happened meanwhile.
  const onEnter = () => {
    clearTimeout(timer.current)
    if (mode === 'closed') later(() => { if (modeRef.current === 'closed') show('hover') }, HOVER_OPEN_MS)
  }
  const onLeave = () => {
    clearTimeout(timer.current)
    if (mode === 'hover') later(() => { if (modeRef.current === 'hover') close() }, HOVER_CLOSE_MS)
  }

  return (
    <span className="source-label" ref={rootRef} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <span>{text}</span>
      <button
        type="button"
        className="source-label__button"
        aria-label="About the sources"
        aria-expanded={open}
        aria-describedby={id}
        onFocus={() => { if (mode === 'closed') show('focus') }}
        onBlur={() => { if (mode !== 'pinned') close() }}
        onClick={() => {
          clearTimeout(timer.current)
          if (mode === 'pinned') close()
          else show('pinned')
        }}
      >
        <span aria-hidden="true">ⓘ</span>
      </button>
      <span
        id={id}
        className={`source-label__popover${above ? ' source-label__popover--above' : ''}`}
        ref={popRef}
        hidden={!open}
      >
        {details}
      </span>
    </span>
  )
}

/**
 * "Watch on YouTube ↗" for one video: a new tab, named after its visible words
 * and the title (SC 2.5.3), or the video ID when no title is held.
 */
export function WatchOnYouTube({ videoId, title }: { videoId: string; title?: string | null }) {
  return (
    <a
      className="watch-yt"
      href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Watch on YouTube: ${title ?? `video ${videoId}`} (opens in a new tab)`}
    >
      Watch on YouTube <span aria-hidden="true">↗</span>
    </a>
  )
}
