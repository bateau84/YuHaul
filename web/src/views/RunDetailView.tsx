import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import * as api from '../api/client'
import { Badge } from '../components/Badge'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { RouteResults } from '../components/RouteResults'
import { StopRunControl, StopRunMessage, type StopOutcome } from '../components/StopRunControl'
import { EndLegacyRunControl } from '../components/EndLegacyRunControl'
import { runEnding } from '../lib/run-ending'
import { DiscardRunControl } from '../components/DiscardRunControl'
import { discardReasonSentence } from '../lib/discard-reason'
import { useToast } from '../hooks/useToast'
import { FailureReason } from '../components/FailureReason'
import { ChannelCoverage } from '../components/ChannelCoverage'
import { handoffSentence } from '../lib/discovery-handoff'
import { parseDiag } from '../lib/failure-reason'
import { formatElapsed, simulationExplanation, simulationMode, unavailableNoRoutesRow, unavailableRowText, videoOutcomeLabels } from '../lib/outcome'
import { currentLocalObservedAt, currentLocalText } from '../lib/current-local-metadata'
import { canOfferStop, isStopping, type PublishedRange, type Run, type RunStatus, type VideoFinalOutcome, type VideoOutcome } from '../types'
import { Chip, CountStrip, YuStage, type ChipTone } from '../components/ui'
import { YuLoading } from '../components/ui/YuLoading'
import { HAUL_FAILED_HEADING_ID, haulDetailBubbles } from '../yu/hauls'
import { failureWhere, runFailureCase } from '../lib/run-failure'
import './hauls.css'

// The run videos endpoint caps page_size at 100 (internal/server/run_handlers.go).
// Request the maximum so one page holds as much of the run as possible; later
// pages are reached through the existing `page` parameter (ARS-001), so every
// video outcome of a large run stays inspectable.
const VIDEO_PAGE_SIZE = 100

// Persisted-status polling while the stored run status is `running`. SSE is
// best-effort, so the terminal display always follows the stored state
// (ARD-010): start acknowledgement and events never establish completion.
export const RUN_POLL_INTERVAL_MS = 5000

const runStatusLabels: Record<RunStatus, string> = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  interrupted: 'Interrupted',
  stopped: 'Stopped by user',
}


function phaseLabel(phase?: string): string | undefined {
  switch (phase) {
    case 'discovery': return 'Discovering videos'
    case 'exclusion': return 'Checking exclusions'
    case 'duplicate_detection': return 'Checking duplicates'
    case 'routing': return 'Evaluating routes'
    case 'action_execution': return 'Processing playlist actions'
    default: return undefined
  }
}

function progressAnnouncement(run: Run, readError: boolean): string {
  const label = phaseLabel(run.current_phase)
  if (isStopping(run)) {
    return label ? `Stopping — ${label}. Haul ${run.id} has been told to stop and is saving its work.` : `Stopping. Haul ${run.id} has been told to stop and is saving its work.`
  }
  if (run.status === 'running') {
    const phasePrefix = readError ? 'Last known phase' : 'Current phase'
    return label ? `Haul in progress — ${phasePrefix}: ${label}` : 'Haul in progress — Current phase unavailable.'
  }
  return label ? `Last recorded phase: ${label}` : 'Last recorded phase unavailable.'
}

// Run-level failure text (ARD-010; admin design “Run Detail — Why a Haul
// Failed”). The server sends `interrupt_reason` only when the stored text
// passed safe vetting, and sets `failure_reason_unavailable` both when a reason
// was withheld and for an admitted unknown_error (no cause detail, ARS-019), so
// the reason decides first. Missing evidence never invents a reason.
function failureExplanation(run: Run): ReactNode {
  const failed = run.status === 'failed'
  const c = runFailureCase(run)
  const where = c.kind === 'specific' || c.kind === 'unidentified' ? failureWhere(c.message) : undefined
  const then = where ? `It ${failed ? 'failed' : 'stopped'} while ${where}.` : undefined
  switch (c.kind) {
    case 'specific':
      return <FailureReason message={c.message} subject={`haul ${run.id}`} run={{ kind: 'own' }} then={then} />
    case 'unidentified':
      return (
        <FailureReason
          message={c.message}
          subject={`haul ${run.id}`}
          run={{ kind: 'own' }}
          sentence={failed ? undefined : "YuHaul didn't identify why this haul stopped."}
          then={then}
        />
      )
    case 'withheld':
      return "A reason was recorded for this haul, but it can't be shown safely."
    case 'none':
      return failed ? 'No failure reason was recorded for this haul.' : 'No interruption reason was recorded for this haul.'
  }
}

// What the person can do after a failure they did not cause themselves. Each
// sentence only when true; nothing says the problem is fixed or will recur.
function failureNextSteps(run: Run): ReactNode {
  const kind = runFailureCase(run).kind
  return (
    <>
      <p style={{ margin: '8px 0 0' }}>YuHaul won't resume this haul. The next scheduled haul or Haul Now starts a new one.</p>
      {run.videos_failed > 0 && (
        <p style={{ margin: '8px 0 0' }}>
          {run.videos_failed} of its videos failed. Any still waiting are in Errors. <Link to="/errors">Open errors</Link>
        </p>
      )}
      {(kind === 'specific' || kind === 'unidentified') && (
        <p style={{ margin: '8px 0 0' }}>If this keeps happening, the support code under Technical details helps when reporting it.</p>
      )}
    </>
  )
}

// Shown when a run completed with its channel scan cut short. A completed run
// is cut short only by the daily quota (ARS-012 section 5), so the sentence is
// true whether the scan never began or stopped part-way. The terminal status for
// this case is pending the user's decision (ARS-012 Q-1) and the copy is a
// placeholder pending the designer; change both here only.
const QUOTA_STOPPED_EARLY_COPY =
  'Discovery stopped early because the daily YouTube quota was used up. It continues after the quota resets.'

function stoppedEarlyForQuota(run: Run): boolean {
  return run.status === 'completed' && run.discovery_scan === 'cut_short'
}

function terminalStatusLine(status: RunStatus): string {
  switch (status) {
    case 'stopped':
      return 'Haul stopped by user'
    case 'completed':
      return 'Haul completed'
    case 'failed':
      return 'Haul failed'
    case 'interrupted':
      return 'Haul interrupted'
    default:
      // Unknown/running statuses never claim a terminal result; the raw value
      // is shown instead of crashing on an unmapped label.
      return `Haul status: ${runStatusLabels[status] ?? status}`
  }
}

type RunNowAdmission = 'started' | 'resumed' | 'accepted'

// The acknowledgement line of this Run Now press only. It comes from
// navigation state, because the server keeps no "was resumed" fact.
function admissionFromState(state: unknown): RunNowAdmission | null {
  const value = (state as { runNowAdmission?: unknown } | null)?.runNowAdmission
  return value === 'started' || value === 'resumed' || value === 'accepted' ? value : null
}

function admissionLine(admission: RunNowAdmission, runId: number): string {
  switch (admission) {
    case 'resumed': return `Haul ${runId} resumed. It continues from where it stopped. No new haul was started.`
    case 'started': return `Haul ${runId} started.`
    default: return `Haul ${runId} accepted.`
  }
}

// A manual Run Now run the server says stopped at its time limit. Anything
// else (shutdown, unknown cause, scheduled, legacy, failed, simulation) keeps
// the generic interrupted copy and makes no resume promise.
function stoppedAtTimeLimit(run: Run): boolean {
  return run.run_type === 'manual' && run.status === 'interrupted'
    && run.initiated_by === 'run_now' && run.interrupt_cause === 'time_limit'
}

function statusText(run: Run): string {
  return isStopping(run) ? 'Stopping' : run.status
}

const outcomeOptions = Object.entries(videoOutcomeLabels) as [VideoFinalOutcome, string][]

function currentMetadata(value: VideoOutcome['current_local_metadata'], field: 'title' | 'channel_name' | 'duration_seconds'): string {
  return currentLocalText(value, field)
}

// The range saved with a Backtest/Replay run. Days are shown exactly as stored
// (UTC calendar days); a missing bound is "none".
function describePublishedRange(range: PublishedRange): string {
  if (range.from === null && range.to === null) return 'Published date filter: none. No date filter was applied.'
  return `Published date filter (UTC days, both included): from ${range.from ?? 'none'} to ${range.to ?? 'none'}.`
}

const haulTypeWords: Record<string, string> = {
  scheduled: 'Scheduled',
  manual: 'Manual',
  dry_run: 'Test drive',
  replay: 'Replay',
  backtest: 'Backtest',
}

const haulStatusTone: Partial<Record<RunStatus, ChipTone>> = { completed: 'ok', running: 'warn', failed: 'bad', interrupted: 'warn' }

function timeText(iso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString()
}

function statusChipText(run: Run): string {
  if (isStopping(run)) return 'Stopping'
  return run.status.charAt(0).toUpperCase() + run.status.slice(1)
}

// The haul header line (design §9.3): type, times, duration, quota and status.
function HaulHeaderMeta({ run }: { run: Run }) {
  const started = timeText(run.started_at)
  const ended = timeText(run.completed_at)
  const parts = [
    haulTypeWords[run.run_type] ?? run.run_type,
    started && (ended ? `${started} – ${ended}` : `started ${started}`),
    run.duration_seconds != null ? `took ${formatElapsed(run.duration_seconds)}` : null,
    `used ${run.quota_cost} quota`,
  ].filter(Boolean)
  return (
    <p className="haul-meta" data-testid="haul-meta">
      {parts.join(' · ')}{' '}
      <Chip tone={haulStatusTone[run.status] ?? 'neutral'}>{statusChipText(run)}</Chip>
    </p>
  )
}

export function RunDetailView() {
  const { id } = useParams<{ id: string }>()
  return <RunDetailContent key={id} id={id} />
}

function RunDetailContent({ id }: { id?: string }) {
  const navigate = useNavigate()
  const { addToast } = useToast()
  const location = useLocation()
  const runId = Number(id)
  // Read once, then drop it from history state so a reload shows ordinary
  // saved status without the transient line.
  const [admission] = useState(() => admissionFromState(location.state))
  const [run, setRun] = useState<Run | null>(null)
  const [runNotFound, setRunNotFound] = useState(false)
  const [runReadError, setRunReadError] = useState(false)
  const [runContextError, setRunContextError] = useState(false)
  const [runRetrying, setRunRetrying] = useState(false)
  const [stopOutcome, setStopOutcome] = useState<StopOutcome | null>(null)
  const stopMessageRef = useRef<HTMLDivElement>(null)
  const [endAttempted, setEndAttempted] = useState(false)
  const [discardAttempted, setDiscardAttempted] = useState(false)
  const [statusCheckedAt, setStatusCheckedAt] = useState<Date | null>(null)
  const [videos, setVideos] = useState<VideoOutcome[]>([])
  const [videoTotal, setVideoTotal] = useState(0)
  const [videoPageCount, setVideoPageCount] = useState(1)
  const [page, setPage] = useState(1)
  const [videosError, setVideosError] = useState(false)
  const [videosLoading, setVideosLoading] = useState(true)
  // The Board's rows link here with ?outcome= (design §9.1); anything outside
  // the closed set is ignored.
  const [outcomeFilter, setOutcomeFilter] = useState<VideoFinalOutcome | ''>(() => {
    const q = new URLSearchParams(location.search).get('outcome')
    return q && q in videoOutcomeLabels ? (q as VideoFinalOutcome) : ''
  })
  const headingRef = useRef<HTMLHeadingElement>(null)
  const statusRetryRef = useRef<HTMLButtonElement>(null)
  const runStatusRef = useRef<RunStatus | undefined>(undefined)
  const runReadRequestRef = useRef(0)
  const runReadInFlightRef = useRef<Promise<void> | null>(null)
  const loaded = run !== null

  useEffect(() => {
    if (admission) navigate(location.pathname + location.search, { replace: true, state: null })
    // Run once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Focus the run heading once the run has loaded (or re-loaded through a
  // status retry).
  useEffect(() => {
    if (loaded) headingRef.current?.focus()
  }, [loaded])

  // A failed *initial* status read leaves the run state unknown: show the
  // retry region instead of "Loading run..." forever, and never imply a
  // terminal result.
  useEffect(() => {
    if ((runReadError || runContextError) && !run && !runRetrying) statusRetryRef.current?.focus()
  }, [runReadError, runContextError, run, runRetrying])

  // BR-032 AC5: the outcome filter is applied server-side, so the empty state
  // and the shown total reflect the whole run for the selected category, not
  // just a pre-filtered page. Only the latest request may update the list, so
  // a slow response for an earlier filter selection cannot overwrite it.
  const videosRequestRef = useRef(0)
  const loadVideos = useCallback(() => {
    const requestId = ++videosRequestRef.current
    setVideosLoading(true)
    return api
      .getRunVideos(runId, { outcome: outcomeFilter || undefined, pageSize: VIDEO_PAGE_SIZE, page })
      .then((result) => {
        if (requestId !== videosRequestRef.current) return
        const totalPages = Math.max(1, result.totalPages ?? 1)
        // The current page can fall outside the server-side page count (the
        // run changed under us). Clamp to the last available page instead of
        // showing a false empty list; the `totalPages < page` guard keeps a
        // contradictory server answer from looping.
        if (result.videos.length === 0 && page > 1 && totalPages < page) {
          setPage(totalPages)
          return
        }
        setVideos(result.videos)
        setVideoTotal(result.total)
        setVideoPageCount(totalPages)
        setVideosError(false)
        setVideosLoading(false)
      })
      .catch(() => {
        if (requestId !== videosRequestRef.current) return
        setVideos([])
        setVideoTotal(0)
        setVideosError(true)
        setVideosLoading(false)
      })
  }, [runId, outcomeFilter, page])

  useEffect(() => {
    loadVideos()
  }, [loadVideos])

  // Refresh the videos through the current filter/page without tearing down
  // the run-completion subscription on every filter change.
  const loadVideosRef = useRef(loadVideos)
  useEffect(() => {
    loadVideosRef.current = loadVideos
  }, [loadVideos])

  // The single persisted-state read used by initial load, retries, the
  // running-status poll, and visibility refreshes. Terminal transitions
  // observed through this read reload the video evidence and toast success
  // only when the *stored* status is completed (ARD-010: a status-read error
  // is never converted into a success claim). State updates live in the
  // promise handlers, so nothing runs synchronously inside the caller effect.
  const loadRun = useCallback((): Promise<void> => {
    // Poll, visibility refresh, and explicit retry share one read. A newer
    // request must not invalidate a successful terminal response that is
    // still in flight (the API can take longer than the poll interval).
    if (runReadInFlightRef.current) return runReadInFlightRef.current
    const requestId = ++runReadRequestRef.current
    const request = api.getRun(runId).then(
      (next) => {
        if (requestId !== runReadRequestRef.current) return
        setRunReadError(false)
        if (next === undefined) {
          setRunContextError(false)
          setRunNotFound(true)
          setRun(null)
          runStatusRef.current = undefined
          return
        }
        setRunNotFound(false)
        if (!['manual', 'scheduled', 'dry_run', 'replay', 'backtest'].includes(next.run_type)) {
          setRunContextError(true)
          setRun(null)
          runStatusRef.current = undefined
          return
        }
        setRunContextError(false)
        const previous = runStatusRef.current
        if (previous === 'completed' || previous === 'failed' || previous === 'stopped') return
        runStatusRef.current = next.status
        setRun(next)
        setStatusCheckedAt(new Date())
        if (previous === 'running' && next.status !== 'running') {
          loadVideosRef.current()
        }
        if (previous === 'running' && next.status === 'completed') {
          addToast('Haul completed', 'success')
        }
      },
      () => {
        if (requestId !== runReadRequestRef.current) return
        setRunReadError(true)
      },
    ).finally(() => {
      if (runReadInFlightRef.current === request) runReadInFlightRef.current = null
    })
    runReadInFlightRef.current = request
    return request
  }, [runId, addToast])

  useEffect(() => {
    void loadRun()
  }, [loadRun])

  async function handleRunRetry() {
    setRunRetrying(true)
    setRunContextError(false)
    try {
      await loadRun()
    } finally {
      setRunRetrying(false)
    }
  }

  // While the stored status is running, keep re-reading it so a terminal
  // stored status replaces the progress display without user action.
  const runStatus = run?.status
  useEffect(() => {
    if (runNotFound || runStatus !== 'running') return
    const timer = window.setInterval(() => {
      loadRun()
    }, RUN_POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [runStatus, runNotFound, loadRun])

  useEffect(() => {
    if (runStatus !== 'running') return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadRun()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [runStatus, loadRun])

  // Acknowledgements take focus (the button was replaced); refusals do not.
  const stopKind = stopOutcome?.kind
  useEffect(() => {
    if (stopKind === 'accepted' || stopKind === 'already_stopping') stopMessageRef.current?.focus()
  }, [stopKind])

  function handleStopOutcome(outcome: StopOutcome) {
    setStopOutcome(outcome)
    void loadRun()
  }

  // A discard attempt can make the re-read run non-discardable; the control
  // stays mounted (button withdrawn via `available`) so its acknowledgement or
  // refusal message and focus survive that re-read.
  function handleDiscardAttempt() {
    setDiscardAttempted(true)
    void loadRun()
  }

  // An end attempt always re-reads the run; the control stays mounted (button
  // withdrawn via `available`) so its acknowledgement or refusal message and
  // focus survive that re-read.
  function handleEndSettled() {
    setEndAttempted(true)
    void loadRun()
  }

  function applyOutcomeFilter(value: VideoFinalOutcome | '') {
    setPage(1)
    setOutcomeFilter(value)
  }

  if (runNotFound) {
    return (
      <>
        <div className="page-header">
          <h1 className="page-title">Haul</h1>
          <button className="button" onClick={() => navigate('/runs')}>
            Back to hauls
          </button>
        </div>
        <div className="card empty-state">Haul {runId} was not found.</div>
      </>
    )
  }

  if (!run && runContextError) {
    return (
      <>
        <div className="page-header">
          <h1 className="page-title">Haul {runId}</h1>
          <button className="button" onClick={() => navigate('/runs')}>Back to hauls</button>
        </div>
        <YuStage prop="parcels" offline onRetry={handleRunRetry} />
        <p role="alert">Haul context unavailable. Results cannot be interpreted safely.</p>
        <button ref={statusRetryRef} type="button" className="button" onClick={handleRunRetry}>Retry</button>
      </>
    )
  }

  // A failed status read keeps the run state unknown with a visible retry;
  // it is not presented as completion or as an empty run.
  if (!run && runReadError) {
    return (
      <>
        <div className="page-header">
          <h1 className="page-title">Haul {runId}</h1>
          <button className="button" onClick={() => navigate('/runs')}>
            Back to hauls
          </button>
        </div>
        <YuStage prop="parcels" offline onRetry={handleRunRetry} />
        <FetchErrorRegion
          ref={statusRetryRef}
          message="Failed to load haul status. The haul's current state is unknown; check your connection and try again."
          onRetry={handleRunRetry}
          retrying={runRetrying}
        />
      </>
    )
  }

  if (!run && !admission) return <YuLoading>{`Loading haul ${runId} status…`}</YuLoading>
  if (!run) {
    return (
      <div className="empty-state">
        {admission && <p role="status">{admissionLine(admission, runId)} Checking progress…</p>}
        Loading haul {runId} status…
      </div>
    )
  }

  const mode = simulationMode(run.run_type)
  const recordedEmptyDryRunSelection = run.run_type === 'dry_run'
    && run.status === 'completed'
    && run.videos_selected === 0
    && run.videos_evaluated === 0
  const outcomeLabel = mode ? 'Hypothetical outcome' : 'Outcome'
  const isTerminal = run.status === 'failed' || run.status === 'interrupted'
  const timeLimited = stoppedAtTimeLimit(run)
  const stopped = run.status === 'stopped'
  const stopping = isStopping(run)
  // A stuck legacy run is saved as running or interrupted, but nothing executes
  // it. It replaces the progress and interrupted text (design: "Mark a Legacy
  // Run as Ended"); the UI never infers this from status, age or version.
  const endable = run.endable === true
  const ending = runEnding(run)
  const endedByUser = ending === 'ended_by_user'
  const failedStatusLine = endedByUser
    ? 'Haul failed — marked as ended by user (legacy haul).'
    : ending === 'discarded_by_user'
      ? 'Haul failed — discarded by user.'
      : terminalStatusLine(run.status)

  // While this haul is executing, the Hauling mood overrides (design §7).
  const executingNow = run.status === 'running' && run.executing === true
  const livePhase = phaseLabel(run.current_phase)
  return (
    <>
      <div className="page-header">
        <h1 className="page-title" ref={headingRef} tabIndex={-1}>{run.run_type === 'dry_run' ? `Test drive ${run.id} (dry run)` : `${mode ? `${mode} haul` : 'Haul'} ${run.id}`}</h1>
        <button className="button" onClick={() => navigate('/runs')}>
          Back to hauls
        </button>
      </div>
      <YuStage
        prop="parcels"
        ownHaulPage
        mood={executingNow ? 'hauling' : undefined}
        haulFailed={run.status === 'failed'}
        bubbles={haulDetailBubbles(run, executingNow, livePhase)}
      />
      <HaulHeaderMeta run={run} />
      {mode && <p role="status">{simulationExplanation}</p>}
      {run.published_range && (
        <p data-testid="published-range">{describePublishedRange(run.published_range)}</p>
      )}

      {/* A refresh failure after a successful load keeps the last stored
          status on screen and states that it may be out of date, with a
          visible retry instead of claiming the refresh succeeded. */}
      {runReadError && (
        <div
          className="card"
          role="alert"
          aria-live="assertive"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}
        >
          <p style={{ margin: 0, color: 'var(--bad-text)' }}>
            Could not refresh status. This haul may still be processing. Last known status: {statusText(run)}.
          </p>
          <button type="button" className="button" onClick={handleRunRetry} disabled={runRetrying}>
            {runRetrying ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {admission && (
        <div className="card" role="status" aria-live="polite" style={{ marginBottom: 16 }}>
          <p style={{ margin: 0 }}><strong>{admissionLine(admission, run.id)}</strong></p>
          {admission === 'resumed' && (
            <p style={{ margin: '8px 0 0' }}>Playlist additions already recorded as successful are not repeated. An addition whose earlier outcome could not be confirmed stays marked as unconfirmed.</p>
          )}
        </div>
      )}

      {stopOutcome && (
        <StopRunMessage ref={stopMessageRef} outcome={stopOutcome} onRunPage onDismiss={() => setStopOutcome(null)} />
      )}

      {(endable || endAttempted) && (
        <section className="card" aria-label="Mark haul as ended" style={{ marginBottom: 16 }}>
          {endable && (
            <>
              <p role="status" aria-live="polite" style={{ margin: 0 }}>
                <strong>{run.status === 'running' ? 'Marked as running — nothing is executing it.' : 'Haul interrupted.'}</strong>
              </p>
              <p style={{ margin: '8px 0 0' }}>
                Haul {run.id} was created by an older version of YuHaul and cannot be resumed. It will not end by itself.
                Last recorded phase: {phaseLabel(run.current_phase) ?? 'unavailable'}. Work saved so far is kept.
              </p>
              <p style={{ margin: '8px 0' }}>
                You can mark it as ended. That marks it failed and leaves its unfinished videos unprocessed.
              </p>
            </>
          )}
          <EndLegacyRunControl
            runId={run.id}
            savedStatus={run.status === 'running' ? 'running' : 'interrupted'}
            available={endable}
            onSettled={handleEndSettled}
          />
        </section>
      )}

      {!endable && (run.status === 'running' || isTerminal) && (
        <section className="card" role="region" aria-label="Haul progress" aria-live="off" style={{ marginBottom: 16 }}>
          <p role="status" aria-live="polite" style={{ margin: 0 }}>{progressAnnouncement(run, runReadError)}</p>
          {run.status === 'running' && !stopping && run.current_phase === 'discovery' && run.videos_selected == null && (
            <p style={{ margin: '8px 0 0' }}>{runReadError ? 'The last recorded phase was discovery. The input count is not available; there is no known completion total. Zero decision/counter values do not mean no videos were found.' : 'Discovery is in progress. The input count is not available yet; there is no known completion total. Zero decision/counter values do not mean no videos were found.'}</p>
          )}
          {run.status === 'running' && run.videos_selected != null && <p style={{ margin: '8px 0 0' }}>Selected inputs: {run.videos_selected}</p>}
          {run.status === 'running' && run.videos_selected == null && run.current_phase !== 'discovery' && <p style={{ margin: '8px 0 0' }}>Selected inputs: Unknown. The selected input count was not captured or is not available.</p>}
          <p style={{ margin: '8px 0 0' }}>Videos with recorded route decisions: {run.videos_evaluated ?? 'Unavailable'}. Counts reflect saved evidence, not overall completion.</p>
          <p style={{ margin: '8px 0 0' }}>Status checked at {statusCheckedAt?.toLocaleTimeString() ?? 'unknown'}.</p>
          {canOfferStop(run) && <StopRunControl run={run} onOutcome={handleStopOutcome} />}
        </section>
      )}

      {/* Terminal stored status, including run failure, is visible here on the
          run itself — independent of the Errors queue. */}
      {!endable && run.status !== 'running' && (
        <div className="card" role="status" aria-live="polite" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {/* The region's heading; Yu's [Read why] moves focus here. */}
            <h2 id={HAUL_FAILED_HEADING_ID} tabIndex={-1} style={{ margin: 0, fontSize: '1rem' }}>
              {stopped ? terminalStatusLine('stopped') : timeLimited ? 'Haul interrupted — time limit reached.' : failedStatusLine}
            </h2>
            {run.completed_at && (
              <span style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
                {new Date(run.completed_at).toLocaleString()}
              </span>
            )}
          </div>
          {stopped && (
            <>
              <p style={{ margin: '8px 0 0' }}>
                Last recorded phase: {phaseLabel(run.current_phase) ?? 'unavailable'}.
                {mode && ' Results are incomplete because the haul was stopped.'}
              </p>
              {!mode && (
                <p style={{ margin: '8px 0 0' }}>
                  Haul {run.id} will not be resumed. Its unfinished videos are in the deferred queue, and the next new haul will process them automatically.{' '}
                  <Link to="/errors?tab=deferred">View deferred queue</Link>
                </p>
              )}
            </>
          )}
          {endedByUser && (
            <>
              <p style={{ margin: '8px 0 0' }}>
                You marked this haul as ended. It did not fail by itself. Its unfinished videos were not processed and were not added to any queue. Its saved results, queue items and playlist records were not changed. Nothing was sent to YouTube.
              </p>
              <p style={{ margin: '8px 0 0' }}>Last recorded phase: {phaseLabel(run.current_phase) ?? 'unavailable'}.</p>
            </>
          )}
          {/* A discarded run has its own accepted copy; its stored cause is a run-level code. */}
          {isTerminal && !endedByUser && ending === 'discarded_by_user' && (
            <p style={{ margin: '8px 0 0', color: 'var(--bad-text)' }}>
              Reason: {discardReasonSentence(parseDiag(run.interrupt_reason)?.code)}
            </p>
          )}
          {isTerminal && !endedByUser && ending !== 'discarded_by_user' && (
            <div style={{ margin: '8px 0 0', color: 'var(--bad-text)' }}>{failureExplanation(run)}</div>
          )}
          {run.status === 'failed' && ending === null && failureNextSteps(run)}
          {ending === 'discarded_by_user' && (
            <p style={{ margin: '8px 0 0' }}>
              Haul {run.id} will not be resumed. Its unfinished videos are in the deferred queue, and the next new haul will process them automatically.{' '}
              <Link to="/errors?tab=deferred">View deferred queue</Link>
            </p>
          )}
          {timeLimited && (
            <p style={{ margin: '8px 0 0' }}>
              Work done up to this point is saved. Pressing Haul Now continues the oldest haul stopped this way.
              {run.discardable !== true && ' This haul continues only if it is the oldest and can be resumed safely.'}{' '}
              <Link to="/">Go to Overview</Link>
            </p>
          )}
        </div>
      )}

      {!mode && stoppedEarlyForQuota(run) && (
        <p role="status" data-testid="quota-stopped-early" style={{ margin: '0 0 16px' }}>{QUOTA_STOPPED_EARLY_COPY}</p>
      )}

      {!mode && handoffSentence(run) && (
        <p data-testid="discovery-handoff" style={{ margin: '0 0 16px' }}>
          {handoffSentence(run)} <Link to="/errors?tab=deferred">View holding bay</Link>
        </p>
      )}

      {/* Channel scan coverage reads its own request; it renders nothing for a
          run with no recorded failure. Simulation runs scan no channels. */}
      {!mode && <ChannelCoverage run={run} />}

      {/* Driven only by the run read's discardable fact. Kept mounted after a
          confirmed discard so the acknowledgement survives the re-read. */}
      {(run.discardable === true || discardAttempted) && (
        <section className="card" aria-label="Discard haul" style={{ marginBottom: 16 }}>
          {run.discardable === true && (
            <p style={{ margin: '0 0 8px' }}>
              Haul {run.id} cannot be resumed. {discardReasonSentence(run.discard_cause)} Haul Now will keep refusing until haul {run.id} is discarded.
            </p>
          )}
          <DiscardRunControl
            runId={run.id}
            cause={run.discard_cause}
            onRunPage
            available={run.discardable === true}
            onDiscarded={handleDiscardAttempt}
            onRefused={handleDiscardAttempt}
          />
        </section>
      )}

      {mode && <h2 className="section-title">Hypothetical results</h2>}
      <CountStrip
        label={mode ? 'Hypothetical results' : 'Haul counts'}
        items={[
          { label: 'Selected', value: run.videos_selected ?? null },
          { label: mode ? 'Evaluated videos' : 'Evaluated', value: run.videos_evaluated ?? null, unknownText: '—' },
          ...(!mode ? [{ label: 'Picked up', value: run.videos_discovered }] : []),
          { label: 'Delivered', value: run.videos_accepted },
          { label: 'Turned away', value: run.videos_rejected },
          { label: 'No entry', value: run.videos_excluded },
          { label: 'Holding bay', value: run.videos_deferred },
          { label: 'Returned', value: run.videos_failed },
          ...(!mode && run.videos_not_yet_evaluated > 0 ? [{ label: 'Not yet evaluated', value: run.videos_not_yet_evaluated }] : []),
        ]}
      />
      {!mode && ((run.videos_unavailable ?? 0) > 0 || outcomeFilter === 'unavailable_on_youtube') && (
        <p style={{ margin: '8px 0 0' }}>Unavailable on YouTube: {run.videos_unavailable ?? 0}</p>
      )}
      {/* ARD-010: qualify the evaluated count as decision-bearing evidence,
          not proof that every selected video finished evaluation. */}
      <p style={{ margin: '8px 0 16px', color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
        Evaluated counts videos with route decisions recorded for this haul. Selected shows Unknown when the haul's
        input set was never captured; it is not zero.
      </p>

      <div className="card">
        <h2 className="section-title">{mode ? 'Hypothetical video outcomes' : 'Video outcomes'}</h2>
        <fieldset className="haul-filter-chips">
          <legend>{outcomeLabel}</legend>
          {([['', 'All outcomes'], ...outcomeOptions] as Array<[VideoFinalOutcome | '', string]>).map(([value, label]) => (
            <label key={value || 'all'} className="haul-filter-chip">
              <input
                type="radio"
                name="run-videos-outcome-filter"
                value={value}
                checked={outcomeFilter === value}
                onChange={() => applyOutcomeFilter(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {videosLoading ? (
          <div className="empty-state" role="status">Loading {mode ? 'hypothetical video outcomes' : 'video outcomes'}…</div>
        ) : videosError ? (
          <div role="alert" style={{ color: 'var(--bad-text)' }}>
            <p style={{ margin: '0 0 8px' }}>
              Failed to load {mode ? 'hypothetical video outcomes' : 'video outcomes'}. Check your connection and try
              again.
            </p>
            <button type="button" className="button" onClick={() => loadVideos()}>
              Reload videos
            </button>
          </div>
        ) : videos.length === 0 ? (
          outcomeFilter ? (
            <div className="empty-state">
              <p style={{ margin: 0 }}>No videos match the current filters.</p>
              <button type="button" className="button" onClick={() => applyOutcomeFilter('')}>
                Clear outcome filter
              </button>
            </div>
          ) : (
            <div className="empty-state">
              {mode ? (
                recordedEmptyDryRunSelection && !stopped ? (
                  <>
                    <p>No videos were selected for this test drive.</p>
                    <p>Test drives evaluate stored videos awaiting their first evaluation. They do not discover new videos or re-evaluate previously processed videos.</p>
                  </>
                ) : stopped ? (
                  'No results were recorded before the haul was stopped.'
                ) : run.status === 'running' ? (
                  'No hypothetical video outcomes recorded yet.'
                ) : (
                  'No hypothetical video outcomes were recorded for this haul.'
                )
              ) : 'No video outcomes yet.'}
            </div>
          )
        ) : (
          <>
            <p style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
              Video information is current/local display context, not necessarily the information evaluated by this haul.
            </p>
            {videos.some((v) => v.route_decisions?.length) && (
              <p style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
                Route results show the recorded rule, not the video value that was compared. Use Details for the full record.
              </p>
            )}
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Title</th>
                  <th scope="col">Source channel</th>
                  <th scope="col">{outcomeLabel}</th>
                </tr>
              </thead>
              <tbody>
                {videos.map((v) => {
                  const observedAt = currentLocalObservedAt(v.current_local_metadata?.source_fetched_at)
                  return <tr key={v.id}>
                    <td data-label="Title">
                      <span className="haul-video">
                      {/* The run-videos API sends no thumbnail (§13): always the parcel. */}
                      <span className="haul-video__thumb haul-video__thumb--placeholder" aria-hidden="true">📦</span>
                      <Link to={`/runs/${runId}/video/${v.video_id}`} aria-label={`${currentMetadata(v.current_local_metadata, 'title')}. Video ID: ${v.video_id}`}>
                        {currentMetadata(v.current_local_metadata, 'title')}
                        {(v.current_local_metadata?.title_availability === 'current_local' || v.current_local_metadata?.channel_name_availability === 'current_local') && <small style={{ display: 'block', marginTop: 4 }}>Current/local information</small>}
                        <small style={{ display: 'block', marginTop: 4 }}>Video ID: {v.video_id}</small>
                        {(v.current_local_metadata?.title_availability === 'current_local' || v.current_local_metadata?.channel_name_availability === 'current_local') && observedAt && <small style={{ display: 'block', marginTop: 4 }}>{observedAt}</small>}
                      </Link>
                      </span>
                      <Link className="haul-journey-link" to={`/runs/${runId}/video/${v.video_id}`} aria-label={`Journey of ${currentMetadata(v.current_local_metadata, 'title')}`}>
                        Journey ›
                      </Link>
                    </td>
                    <td data-label="Source channel">
                      <span style={{ display: 'block' }}>{currentMetadata(v.current_local_metadata, 'channel_name')}</span>
                      <small style={{ display: 'block', marginTop: 4 }}>Channel ID: {v.channel_id}</small>
                    </td>
                    <td data-label={outcomeLabel}>
                       <Badge state={v.processing_state} finalOutcome={v.final_outcome} mode={run.run_type} />
                       {v.final_outcome === 'unavailable_on_youtube' && !mode && (
                         <>
                           <p>{unavailableRowText}</p>
                           <p>{unavailableNoRoutesRow}</p>
                         </>
                       )}
                       {v.final_outcome !== 'unavailable_on_youtube' && v.route_decisions && v.route_decisions.length > 0 && (
                         <RouteResults
                           decisions={v.route_decisions}
                           runId={runId}
                           videoId={v.video_id}
                           videoTitle={currentMetadata(v.current_local_metadata, 'title')}
                           simulation={Boolean(mode)}
                         />
                       )}
                      {v.unresolved_mutations?.length ? <p>Playlist outcome unknown</p> : null}
                      {v.final_outcome === 'deferred' && v.deferred_reason === 'authorization_pending' && <p>Waiting for YouTube access</p>}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
            {videos.some((v) => v.metadata_context_status) && (
              <p style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
                {videos.some((v) => v.metadata_context_status === 'context_read_failed') && (
                  <> Could not load local video information for some videos. <button type="button" className="button" onClick={() => loadVideos()}>Retry local information</button></>
                )}
              </p>
            )}
            {videoPageCount > 1 && (
              <nav
                aria-label="Haul video pages"
                style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}
              >
                <button
                  type="button"
                  className="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  Previous page
                </button>
                <span aria-live="polite" style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
                  Page {page} of {videoPageCount}
                </span>
                <button
                  type="button"
                  className="button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= videoPageCount}
                >
                  Next page
                </button>
              </nav>
            )}
            {videoTotal > videos.length && (
              <p style={{ margin: '8px 0 0', color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
                {videoPageCount > 1
                  ? `Showing ${(page - 1) * VIDEO_PAGE_SIZE + 1}–${(page - 1) * VIDEO_PAGE_SIZE + videos.length} of ${videoTotal} videos.`
                  : `Showing ${videos.length} of ${videoTotal} videos.`}
              </p>
            )}
          </>
        )}
      </div>
    </>
  )
}
