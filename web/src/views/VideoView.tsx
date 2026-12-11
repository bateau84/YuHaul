import { SourceLabel, WatchOnYouTube } from '../components/SourceAttribution'
import { sourceSentence } from '../lib/source-sentence'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getVideo } from '../api/client'
import { ApiError } from '../api/core'
import { OutcomeBadge, RunLink } from '../components/VideoParts'
import { channelLabel, echo, formatWhen, mutedStyle, reasonLabel, runLabel, titleUnavailableLabel } from '../lib/video-copy'
import type { RunType, VideoLatestOutcome, VideoQueueState, VideoRunEntry, VideoView as VideoViewData } from '../types'
import { YuStage } from '../components/ui'

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const RUNS_SHOWN = 10

const simulationLabels: Partial<Record<RunType, string>> = {
  dry_run: 'Test drive (simulation)',
  replay: 'Replay (simulation)',
  backtest: 'Backtest (simulation)',
}

const initiatorLabels = {
  run_now: 'Haul Now',
  schedule: 'Scheduled',
  queue_retry: 'Queue retry',
} as const

// Production runs are labelled from initiated_by only. A null initiator
// (runs before migration 024) is never guessed from run_type.
function modeLabel(run: VideoRunEntry): string {
  if (run.mode === 'simulation') return simulationLabels[run.run_type] ?? run.run_type
  return (run.initiated_by && initiatorLabels[run.initiated_by]) || 'Production haul'
}

type Load =
  | { phase: 'loading' }
  | { phase: 'ready'; video: VideoViewData }
  | { phase: 'unknown' }
  | { phase: 'failed' }

function LatestOutcome({ outcome }: { outcome: VideoLatestOutcome }) {
  switch (outcome.state) {
    case 'committed': {
      const when = formatWhen(outcome.committed_at)
      return (
        <p>
          <OutcomeBadge outcome={outcome.outcome} />{' '}
          {outcome.run_id !== null ? (
            <>
              Committed in <RunLink id={outcome.run_id} />
            </>
          ) : (
            <>Committed</>
          )}
          {when ? ` on ${when}.` : '.'}
        </p>
      )
    }
    case 'imported_reference':
      return <p>Imported duplicate reference. YuHaul has never processed this video.</p>
    case 'simulation_only':
      return <p>Simulation only. No production haul has decided this video, so there is no production outcome.</p>
    default:
      return <p>Not yet evaluated. No production haul has committed an outcome for this video.</p>
  }
}

function QueueState({ state }: { state: VideoQueueState }) {
  switch (state.state) {
    case 'deferred_pending':
      return (
        <p>
          In the deferred queue — pending. Reason: {reasonLabel(state.reason)}. <Link to="/errors">View deferred queue</Link>
        </p>
      )
    case 'deferred_claimed':
      return (
        <p>
          In the deferred queue — claimed by haul {state.claiming_run_id ?? 'unknown'}. Reason: {reasonLabel(state.reason)}.{' '}
          {state.claiming_run_id !== null && <Link to={`/runs/${state.claiming_run_id}`}>View haul {state.claiming_run_id}</Link>}
        </p>
      )
    case 'errors_active':
      return (
        <p>
          In the Errors queue — active. <Link to="/errors">View Errors</Link>
        </p>
      )
    case 'errors_claimed':
      return (
        <p>
          In the Errors queue — claimed by haul {state.claiming_run_id ?? 'unknown'}.{' '}
          {state.claiming_run_id !== null && <Link to={`/runs/${state.claiming_run_id}`}>View haul {state.claiming_run_id}</Link>}
        </p>
      )
    case 'removed_by_user':
      return <p>Removed from a queue by you. It will not be retried.</p>
    default:
      return <p>Not in any queue.</p>
  }
}

// Designer decision 1 (b7e4a75): a continuation-only run row shows this text in
// place of the outcome badge, because the run made no decision of its own.
export const CONTINUED_LABEL = "Continued an earlier haul's decision"

function RunItem({ run }: { run: VideoRunEntry }) {
  const simulation = run.mode === 'simulation'
  const when = formatWhen(run.started_at)
  return (
    <li className="card u-mb-8 u-flex u-wrap u-center u-gap-8">
      <span>
        <RunLink id={run.run_id} /> · {modeLabel(run)} ·{' '}
        {run.continued_only ? (
          // The run made no decision of its own; it only sent additions that
          // finish an earlier run's decision (BR-039).
          CONTINUED_LABEL
        ) : (
          <OutcomeBadge outcome={run.outcome} mode={simulation ? run.run_type : undefined} />
        )}
        {when && <> · {when}</>}
      </span>
      <Link to={run.decision_detail_path} className="page-target">
        Open the journey for {runLabel(run.run_id).toLowerCase()}
      </Link>
    </li>
  )
}

export function VideoView() {
  const { videoId = '' } = useParams()
  const location = useLocation()
  const backTo = (location.state as { from?: string } | null)?.from ?? '/videos'
  const [load, setLoad] = useState<Load>({ phase: 'loading' })
  const [nonce, setNonce] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const valid = VIDEO_ID.test(videoId)

  useEffect(() => {
    document.title = 'Videos — YuHaul'
  }, [])

  useEffect(() => {
    if (!valid) return
    let cancelled = false
    setLoad({ phase: 'loading' })
    setShowAll(false)
    getVideo(videoId)
      .then((video) => {
        if (!cancelled) setLoad({ phase: 'ready', video })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoad(err instanceof ApiError && err.status === 404 ? { phase: 'unknown' } : { phase: 'failed' })
      })
    return () => {
      cancelled = true
    }
  }, [videoId, valid, nonce])

  // After opening a video, focus goes to its H1 (SC 2.4.3).
  useEffect(() => {
    if (load.phase === 'ready') headingRef.current?.focus()
  }, [load])

  const retry = useCallback(() => setNonce((n) => n + 1), [])
  const back = (
    <p>
      <Link to={backTo}>Back to search</Link>
    </p>
  )

  if (!valid) {
    return (
      <div>
        {back}
        <h1 className="page-title" tabIndex={-1}>
          Video
        </h1>
        <YuStage prop="magnifier" />
        <p role="alert" className="form-error">
          “{echo(videoId)}” is not a valid video ID. A video ID has 11 characters: letters, digits, - or _.
        </p>
      </div>
    )
  }
  if (load.phase === 'loading') {
    return (
      <div>
        {back}
        <h1 className="page-title" tabIndex={-1}>
          Video {videoId}
        </h1>
        <YuStage prop="magnifier" />
        <p role="status">Loading…</p>
      </div>
    )
  }
  if (load.phase === 'failed') {
    return (
      <div>
        {back}
        <h1 className="page-title" tabIndex={-1}>
          Video {videoId}
        </h1>
        <YuStage prop="magnifier" offline onRetry={retry} />
        <div className="card u-flex u-col u-start u-gap-12" role="alert">
          <p className="u-m-0">Could not load this video. Nothing was changed.</p>
          <button type="button" className="button" onClick={retry}>
            Retry
          </button>
        </div>
      </div>
    )
  }
  if (load.phase === 'unknown') {
    return (
      <div>
        <h1 className="page-title" tabIndex={-1}>
          Video {videoId}
        </h1>
        <YuStage prop="magnifier" />
        <p role="status">YuHaul knows no video with the ID {videoId}.</p>
        {back}
      </div>
    )
  }

  const { video } = load
  const title = video.title.text
  const runs = video.runs
  const visible = showAll ? runs : runs.slice(0, RUNS_SHOWN)
  const hidden = runs.length - visible.length
  const sources = sourceSentence({ titles: !!title, channelNames: !!video.channel.name })
  const hasSimulation = runs.some((r) => r.mode === 'simulation')

  return (
    <div>
      {back}
      <div className="source-row">
        <h1 className="page-title" tabIndex={-1} ref={headingRef}>
          {title ?? `Video ${video.video_id}`}
        </h1>
        {sources && <SourceLabel text="from YouTube" details={sources} />}
      </div>
      <YuStage prop="magnifier" />
      <p style={mutedStyle}>Video ID: {video.video_id}</p>
      <p style={mutedStyle}>Shown from YuHaul's own records. YouTube was not asked.</p>

      <section className="card u-mb-16">
        {title ? (
          <p className="u-m-0">Current/local information — not necessarily the information evaluated by any haul.</p>
        ) : (
          <p className="u-m-0">{titleUnavailableLabel(video.title.availability)}</p>
        )}
        <p className="u-m-0 u-mt-8">
          {channelLabel(video.channel)}
          {video.channel.name && <span style={mutedStyle}> Current/local information</span>}
        </p>
        <p className="u-m-0 u-mt-8"><WatchOnYouTube videoId={video.video_id} title={title} /></p>
      </section>

      <section aria-labelledby="video-latest">
        <h2 id="video-latest" className="section-title">
          Latest production outcome
        </h2>
        <LatestOutcome outcome={video.latest_outcome} />
      </section>

      <section aria-labelledby="video-queue">
        <h2 id="video-queue" className="section-title">
          Queue state
        </h2>
        <QueueState state={video.queue_state} />
      </section>

      <section aria-labelledby="video-runs">
        <h2 id="video-runs" className="section-title">
          Hauls that decided this video
        </h2>
        {runs.length === 0 ? (
          <p>No haul has recorded a decision for this video.</p>
        ) : (
          <>
            {hasSimulation && <p>Simulation hauls are what-if results. They never change the latest outcome or the queue state.</p>}
            <ul className="page-list">
              {visible.map((r) => (
                <RunItem key={r.run_id} run={r} />
              ))}
            </ul>
            {hidden > 0 && (
              <button type="button" className="button page-tall" onClick={() => setShowAll(true)}>
                Show {hidden} more hauls
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
