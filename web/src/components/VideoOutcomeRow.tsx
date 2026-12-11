import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import type { RouteDecisionSummary, RunType, VideoOutcome } from '../types'
import { WatchOnYouTube } from './SourceAttribution'
import { Badge } from './Badge'
import { formatDuration } from '../lib/outcome'
import { currentLocalText, currentLocalUnavailableLabel, heldText } from '../lib/current-local-metadata'
import { routeLabel, type Piece } from '../lib/route-line'
import { moreRoutes, outcomeUnknownLine, rowReason, type RowReason } from '../lib/video-row'

// One compact row per video on a haul's "Video outcomes" list (admin design,
// "Run Detail — Simplified Video Outcomes List"). The title is the row's only
// link and is stretched over the row; only the No entry disclosure sits above
// it. Route-by-route results, IDs and Observed at live on the Journey.

// Symbols (=, <, >, –) are hidden from assistive technology and replaced by
// the spoken form.
function Spoken({ piece }: { piece: Piece }) {
  if (piece.visible === piece.spoken) return <>{piece.visible}</>
  return <>
    <span aria-hidden="true">{piece.visible}</span>
    <span className="sr-only">{piece.spoken}</span>
  </>
}

// The route name with its muted short ID; the label text is the accepted
// route-identity form ({name} ({id8}), current name, or unavailable).
function RouteName({ decision }: { decision: RouteDecisionSummary }) {
  const label = routeLabel(decision)
  const cut = label.lastIndexOf(' (')
  return <span className="haul-row__route">
    {label.slice(0, cut)} <span className="haul-row__sid">{label.slice(cut + 1)}</span>
  </span>
}

function Reason({ reason, title }: { reason: RowReason; title: string }) {
  const [open, setOpen] = useState(false)
  const regionId = useId()
  switch (reason.kind) {
    case 'text':
      return <span className={reason.muted ? 'haul-row__reason haul-row__reason--muted' : 'haul-row__reason'}>{reason.text}</span>
    case 'routes':
      return <span className="haul-row__reason">
        {reason.prefix}{' '}
        {reason.routes.map((d, i) => <span key={d.route_id}>{i > 0 && ', '}<RouteName decision={d} /></span>)}
        {reason.more > 0 && <span className="haul-row__sid"> +{reason.more} more</span>}
        {reason.suffix}
      </span>
    case 'exclusion': {
      const first = reason.all[0]
      const total = reason.all.length
      return <>
        <span className="haul-row__reason">
          <RouteName decision={first.decision} />: <Spoken piece={first.rule} />
          {reason.more > 0 && <span className="haul-row__sid"> {moreRoutes(reason.more)}</span>}
        </span>
        {reason.more > 0 && <div className="haul-row__disclosure">
          <button
            type="button"
            className="haul-row__toggle"
            aria-expanded={open}
            aria-controls={regionId}
            aria-label={`Show all ${total} route exclusions for ${title}`}
            onClick={() => setOpen((o) => !o)}
          >
            Show all {total} route exclusions
          </button>
          <ul id={regionId} hidden={!open} className="haul-row__exclusions">
            {reason.all.map((line) => (
              <li key={line.decision.route_id}>
                <RouteName decision={line.decision} /> — excluded: <Spoken piece={line.rule} />
              </li>
            ))}
          </ul>
        </div>}
      </>
    }
  }
}

function metaLine(v: VideoOutcome): string {
  const local = v.current_local_metadata
  const name = heldText(local, 'channel_name')
  const availability = local?.channel_name_availability
  const channel = name
    ?? (!availability || availability === 'unknown' ? `Channel ID ${v.channel_id}` : currentLocalUnavailableLabel('channel_name', availability))
  const duration = local?.duration_availability === 'current_local' && local.duration_seconds != null
    ? ` · ${formatDuration(local.duration_seconds)}`
    : ''
  return channel + duration
}

export function VideoOutcomeRow({ video, runId, runType, simulation, repeatedTitle }: {
  video: VideoOutcome
  runId: number
  runType: RunType
  simulation: boolean
  /** Another row on this page shows the same title. */
  repeatedTitle: boolean
}) {
  const title = currentLocalText(video.current_local_metadata, 'title')
  const showId = repeatedTitle || !heldText(video.current_local_metadata, 'title')
  const reason = rowReason(video, { simulation })
  return (
    <tr className="haul-row">
      <td data-label="Video" className="haul-row__video">
        <Link
          className="haul-row__title"
          to={`/runs/${runId}/video/${video.video_id}`}
          aria-label={showId ? `${title}, video ID ${video.video_id}` : undefined}
        >
          {title}
        </Link>
        {showId && <span className="haul-row__sid"> {`· Video ID ${video.video_id}`}</span>}
        <div className="haul-row__meta">
          <span>{metaLine(video)}</span> · <WatchOnYouTube videoId={video.video_id} title={heldText(video.current_local_metadata, 'title')} />
        </div>
      </td>
      <td data-label="What happened" className="haul-row__out">
        <Badge state={video.processing_state} finalOutcome={video.final_outcome} mode={runType} />{' '}
        {reason && <Reason reason={reason} title={title} />}
        {outcomeUnknownLine(video) && <div className="haul-row__unknown"><span aria-hidden="true">⚠ </span>Playlist outcome unknown</div>}
        <span className="haul-row__chevron" aria-hidden="true">›</span>
      </td>
    </tr>
  )
}
