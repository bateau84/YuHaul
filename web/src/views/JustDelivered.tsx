// Just delivered: the postcard stack (Depot Board design §9.1, owner's
// choice 2026-12-11). One postcard at a time with Yu cover art, flipped with
// Previous and Next; the section's height never depends on the count.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Panel } from '../components/ui'
import { SourceLabel, WatchOnYouTube } from '../components/SourceAttribution'
import { currentLocalText, heldText } from '../lib/current-local-metadata'
import { rowReason } from '../lib/video-row'
import { shortRouteId } from '../lib/route-line'
import type { Outfit } from '../yu/calendar'
import type { MotionLevel, YuLook } from '../yu/prefs'
import { CoverArt } from '../yu/cover/CoverArt'
import { composeCover } from '../yu/cover/compose'
import { coverInputFor, succeededRoutes } from '../yu/cover/input'
import type { RouteDecisionSummary, VideoOutcome } from '../types'

const CONFETTI_KEY = 'yuhaul.yu.confetti-run'

// Lively only: confetti once when a haul's deliveries are first shown (§8).
function useConfettiOnce(runId: number, show: boolean): boolean {
  // Decided once per haul while shown (like useProud): remembered at once so
  // the next visit does not repeat it.
  const [decidedFor, setDecidedFor] = useState<number | null>(null)
  const [burstFor, setBurstFor] = useState<number | null>(null)
  if (show && decidedFor !== runId) {
    setDecidedFor(runId)
    let seen = true
    try {
      seen = localStorage.getItem(CONFETTI_KEY) === String(runId)
    } catch {
      // Storage unavailable: no confetti.
    }
    setBurstFor(seen ? null : runId)
  }
  useEffect(() => {
    if (burstFor === null) return
    try {
      localStorage.setItem(CONFETTI_KEY, String(burstFor))
    } catch {
      // Storage unavailable: nothing to remember.
    }
  }, [burstFor])
  return show && burstFor === runId
}

// The season's stamp motif on the card's paper margin (decorative).
const stampMotif: Record<Outfit, string> = {
  christmas: '🎄',
  lucia: '🕯️',
  'new-year': '⭐',
  'deep-winter': '❄️',
  spring: '🌸',
  easter: '🐣',
  may17: '🇳🇴',
  midsummer: '🌼',
  summer: '☀️',
  autumn: '🍂',
  halloween: '🎃',
}

function duration(v: VideoOutcome): string | undefined {
  const m = v.current_local_metadata
  if (m?.duration_availability !== 'current_local' || m.duration_seconds == null) return undefined
  const s = m.duration_seconds
  const hh = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return hh > 0 ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}

function routeName(d: RouteDecisionSummary, numbers: Map<string, string>): string {
  const nn = numbers.get(d.route_id) ?? shortRouteId(d)
  return d.route_name ? `route ${nn} · ${d.route_name}` : `route ${nn}`
}

// "→ route {nn} · {name}" per route whose addition succeeded (after two,
// "+{n} more"), or the haul list's other Delivered reasons, as they read there.
function routeLine(v: VideoOutcome, numbers: Map<string, string>): { text: string; muted: boolean } {
  const reason = rowReason(v, { simulation: false })
  if (reason?.kind === 'routes') {
    return { text: `→ ${reason.routes.map((d) => routeName(d, numbers)).join(', ')}${reason.more ? ` +${reason.more} more` : ''}`, muted: false }
  }
  if (reason?.kind === 'text') return { text: reason.text, muted: Boolean(reason.muted) }
  return { text: '', muted: true }
}

// The postmark: the first succeeded route's board number (else its short
// ID), "HAUL {N}" for a continued decision, or "DELIVERED".
function postmark(v: VideoOutcome, numbers: Map<string, string>): string {
  const continued = v.continued_decision_run_ids ?? []
  if (continued.length > 0) return `HAUL ${continued[0]}`
  const first = succeededRoutes(v)[0]
  if (!first) return 'DELIVERED'
  return `ROUTE ${numbers.get(first.route_id) ?? shortRouteId(first)}`
}

export interface JustDeliveredProps {
  runId: number
  // undefined while loading; null when the read fails.
  videos: VideoOutcome[] | null | undefined
  // Route id → number on today's departures board.
  routeNumbers: Map<string, string>
  // When the haul finished, for the postmark's date.
  finishedAt?: string
  motion: MotionLevel
  look: YuLook
  // The season's outfit while Seasonal outfits is on, else null.
  outfit: Outfit | null
}

const journey = (runId: number, v: VideoOutcome) => `/runs/${runId}/video/${encodeURIComponent(v.video_id)}`

function titleOf(v: VideoOutcome): string {
  const held = heldText(v.current_local_metadata, 'title')
  return held ?? `${currentLocalText(v.current_local_metadata, 'title')} · Video ID ${v.video_id}`
}

export function JustDelivered({ runId, videos, routeNumbers, finishedAt, motion, look, outfit }: JustDeliveredProps) {
  const list = useMemo(() => videos ?? [], [videos])
  const n = list.length
  const confetti = useConfettiOnce(runId, motion === 'lively' && n > 0)
  // The current card is page state: a reload or coming back starts at 1.
  const [index, setIndex] = useState(0)
  const [leaving, setLeaving] = useState<{ from: number; dir: 1 | -1 } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  // The leaving copy goes when its slide ends, or after 300 ms at most (a
  // browser that skips the animation never sends animationend).
  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(() => setLeaving(null), 300)
    return () => window.clearTimeout(t)
  }, [leaving])
  const at = Math.min(index, Math.max(0, n - 1))
  const animated = motion !== 'still'
  // Still, Pause and reduced motion swap at once (§9.1): a turn in progress is
  // cancelled rather than merely left unanimated, so no outgoing copy is
  // painted over the newly selected card and resuming inside its old 300 ms
  // cannot bring the slides back. Adjusting state while rendering, not in an
  // effect, so no frame shows the stale copy.
  if (!animated && leaving) setLeaving(null)

  const flip = (dir: 1 | -1) => {
    const next = at + dir
    if (next < 0 || next >= n) return
    if (animated) setLeaving({ from: at, dir })
    setIndex(next)
    setAnnouncement(`Postcard ${next + 1} of ${n}: ${titleOf(list[next])}`)
  }
  // Up next (desktop): bring a later card to the top. Focus goes to its title
  // link, and the status names only the position (the title is focused).
  const titleRef = useRef<HTMLAnchorElement>(null)
  const focusTitle = useRef(false)
  useEffect(() => {
    if (!focusTitle.current) return
    focusTitle.current = false
    titleRef.current?.focus()
  }, [at])
  const show = (i: number) => {
    if (animated) setLeaving({ from: at, dir: 1 })
    setIndex(i)
    setAnnouncement(`Postcard ${i + 1} of ${n}`)
    focusTitle.current = true
  }
  const upNextId = useId()
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      flip(e.key === 'ArrowRight' ? 1 : -1)
    }
  }

  const date = finishedAt ? new Date(finishedAt) : null
  const dateText = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }).toUpperCase() : ''

  // Art is chosen only for the cards drawn: the top card, up to three behind
  // it and the one sliding away (§9.1 "Performance"). Only the settled front
  // card's art may move (§9.1 "Yu After Hours"): not a card behind, not the
  // one sliding away, and not the new front card until the slide is over, so
  // a rapid change never leaves two running. `motion` is already Still under
  // reduced motion and Pause.
  const card = (i: number, className: string, live = false) => (
    <span className="postcard__paper">
      <span className="postcard__picture">
        <CoverArt cover={composeCover(coverInputFor(list[i]))} look={look} outfit={outfit} motion={live ? motion : 'still'} />
      </span>
      {className === 'postcard--top' && (
        <>
          {outfit && <span className="postcard__stamp" aria-hidden="true">{stampMotif[outfit]}</span>}
          {duration(list[i]) && <span className="postcard__duration" aria-hidden="true">{duration(list[i])}</span>}
          <span className="postcard__postmark" aria-hidden="true">
            <span>{postmark(list[i], routeNumbers)}</span>
            {dateText && <span>{dateText}</span>}
          </span>
        </>
      )}
    </span>
  )

  return (
    <Panel
      title="Just delivered"
      className="board-delivered"
      aria-label="Just delivered"
      // BR-048: titles and channel names are YouTube's, the pictures are
      // YuHaul's. A flip shows other items, so an open popover closes.
      label={n > 0 && (
        <>
          {/* At 480 px and narrower the counter shares the label's line, at its left
              (§9.1 "The phone fold", rule 7); wider, it sits beside the card. Only
              one of the two is displayed at a width. */}
          {n > 1 && <p className="postcards__counter--phone board-muted"><span aria-hidden="true">{at + 1} / {n}</span><span className="sr-only">Postcard {at + 1} of {n}</span></p>}
          <SourceLabel text="from YouTube · art by YuHaul" details="Titles and channel names come from YouTube. Cover art is drawn by YuHaul." resetKey={at} />
        </>
      )}
    >
      {confetti && (
        <div className="board-confetti" aria-hidden="true" data-testid="board-confetti">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="board-particle board-particle--confetti" style={{ left: `${8 + i * 11}%`, animationDelay: `${i * 0.1}s` }} />
          ))}
        </div>
      )}
      {videos === undefined ? (
        <p className="board-muted">Loading delivered videos…</p>
      ) : videos === null ? (
        <p className="board-muted">The delivered videos of haul {runId} could not be read.</p>
      ) : n === 0 ? (
        <p className="board-muted">Nothing delivered in haul {runId}.</p>
      ) : (
        <PostcardLayout
          motion={motion}
          stack={
            <div className="postcards__stack">
              {[3, 2, 1].map((k) =>
                at + k < n ? (
                  <span key={`behind-${at + k}`} className={`postcard postcard--behind postcard--behind-${k}`} aria-hidden="true">
                    {card(at + k, 'postcard--behind')}
                  </span>
                ) : null,
              )}
              {leaving && (
                <span
                  key={`leaving-${leaving.from}`}
                  className={`postcard postcard--leaving postcard--leaving-${leaving.dir > 0 ? 'next' : 'previous'}`}
                  aria-hidden="true"
                >
                  {card(leaving.from, 'postcard--top')}
                </span>
              )}
              {/* The card is part of the title's link: one tab stop, named by the title. */}
              <Link key={`top-${at}-${list[at].video_id}`} to={journey(runId, list[at])} className={`postcard postcard--top${leaving ? ' postcard--arriving' : ''}`} tabIndex={-1} aria-hidden="true">
                {card(at, 'postcard--top', !leaving)}
              </Link>
            </div>
          }
          info={
            <>
              {n > 1 && <p className="postcards__counter board-muted">Postcard {at + 1} of {n}</p>}
              <Link ref={titleRef} className="postcards__title" to={journey(runId, list[at])}>{titleOf(list[at])}</Link>
              <p className="board-muted postcards__meta">
                {[heldText(list[at].current_local_metadata, 'channel_name') ?? currentLocalText(list[at].current_local_metadata, 'channel_name'), duration(list[at])].filter(Boolean).join(' · ')}
              </p>
              {/* Top card only, after the channel and duration; it follows each flip (§9.1). */}
              <p className="postcards__watch">
                <WatchOnYouTube videoId={list[at].video_id} title={heldText(list[at].current_local_metadata, 'title') ?? null} />
              </p>
              {(() => {
                const r = routeLine(list[at], routeNumbers)
                return r.text ? <p className={`postcards__route${r.muted ? ' board-muted' : ''}`}>{r.text}</p> : null
              })()}
            </>
          }
          controls={
            n > 1 ? (
              <>
                <div className="postcards__buttons">
                  <button type="button" className="button postcards__button" aria-disabled={at === 0} onClick={() => flip(-1)} onKeyDown={onKeyDown}>
                    ‹ Previous
                  </button>
                  <button type="button" className="button postcards__button" aria-disabled={at === n - 1} onClick={() => flip(1)} onKeyDown={onKeyDown}>
                    Next ›
                  </button>
                </div>
                {at + 1 < n && (
                  <div className="postcards__next">
                    <p id={upNextId} className="board-muted postcards__next-label">Up next</p>
                    {/* Buttons, not links: an Up next title brings its card to the top and never opens the Journey (BR-048 AC4). */}
                    <ul aria-labelledby={upNextId}>
                      {list.slice(at + 1, at + 4).map((v, k) => (
                        <li key={v.video_id}>
                          <button type="button" className="postcards__next-button" aria-label={`Show postcard ${at + k + 2}: ${titleOf(v)}`} onClick={() => show(at + k + 1)}>
                            {titleOf(v)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Link className="postcards__all" to={`/runs/${runId}?outcome=accepted`}>All {n} in haul {runId} ›</Link>
              </>
            ) : null
          }
        />
      )}
      <p role="status" className="sr-only">{announcement}</p>
    </Panel>
  )
}

// Desktop: the stack left, the text and controls beside it. Phones: the
// controls on one full-width line under the card and its text (§9.1).
function PostcardLayout({ stack, info, controls, motion }: { stack: ReactNode; info: ReactNode; controls: ReactNode; motion: MotionLevel }) {
  return (
    <div className="postcards" data-motion={motion}>
      {stack}
      <div className="postcards__info">{info}</div>
      {controls && <div className="postcards__controls">{controls}</div>}
    </div>
  )
}
