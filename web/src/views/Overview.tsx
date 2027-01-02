import { useEffect, useLayoutEffect, useState, useRef, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Play, FlaskConical } from 'lucide-react'
import * as api from '../api/client'
import type { Route, Run, VideoOutcome } from '../types'
import { Board, BoardRow, BoardStatus, FlipNumber, Panel } from '../components/ui'
import { YuLoading } from '../components/ui/YuLoading'
import { daysToChristmasEve, isChristmasScene, outfitForDate, type Outfit } from '../yu/calendar'
import { formatClock, formatDateTime, useEffectiveMotion, useNow, useYuPrefs, type MotionLevel } from '../yu/prefs'
import {
  accountNeed,
  boardRouteOrder,
  deliveredByRoute,
  haulPhases,
  isFinishedProductionRun,
  lastMatchDays,
  latestFinishedProduction,
  phaseStates,
  quietRoute,
  routeNumber,
  routeRowStatus,
  type AccountNeed,
  type RouteRowStatus,
} from '../yu/board'
import './board.css'
import { JustDelivered } from './JustDelivered'
import { useToast } from '../hooks/useToast'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import type { Overview as OverviewData } from '../api/overview'
import { ApiError } from '../api/core'
import { StopRunControl, StopRunMessage, type StopOutcome } from '../components/StopRunControl'
import { DiscardRunControl } from '../components/DiscardRunControl'
import { canOfferStop, isStopping } from '../types'
import { unavailableSummary } from '../lib/outcome'
import { YuStage } from '../components/ui'
import { moodInputFromOverview, selectMood, type Mood } from '../yu/mood'
import { boardNextHaul, viewerOptions, type ScheduleStatus } from '../lib/schedule'
import { boardBubbles, clockTime as clock } from '../yu/speech'
import { useProud } from '../yu/useProud'

const RUN_POLL_INTERVAL_MS = 5000
// The Board reads again this long after its shown next haul passes (§9.1).
const NEXT_HAUL_REREAD_DELAY_MS = 60_000
// setTimeout's largest delay; a later next haul is re-checked then.
const MAX_TIMER_MS = 2_147_483_647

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

// `resume_unavailable` reason sentences. The raw reason is never rendered:
// anything outside this closed set gets the "not available" sentence.
const resumeReasonSentences: Record<string, string> = {
  snapshot_unavailable: 'Its saved settings are missing.',
  snapshot_unreadable: 'Its saved settings cannot be read.',
  snapshot_inadmissible: 'Its saved settings cannot be used safely.',
  checkpoint_unrecognized: 'Its saved progress point is not recognized.',
  terminal_timestamp_contradiction: 'Its saved record is contradictory: it has a completion time but is marked interrupted.',
  recheck_at_write: 'Its saved state changed while Haul Now was checking it. Check the haul, then press Haul Now again if that is still what you want.',
}
const resumeReasonFallback = 'The reason is not available in this version of the interface.'

// The five reasons that make the run discardable (design: "Where the control
// appears"). recheck_at_write and unknown reasons offer no button.
const discardableReasons = new Set([
  'snapshot_unavailable',
  'snapshot_unreadable',
  'snapshot_inadmissible',
  'checkpoint_unrecognized',
  'terminal_timestamp_contradiction',
])

function isDiscardableReason(reason?: string): boolean {
  return reason !== undefined && discardableReasons.has(reason)
}

function resumeRefusalPromise(reason: string | undefined, runId: number | undefined): string {
  const id = runId ?? 'it'
  if (isDiscardableReason(reason)) {
    return `While haul ${id} is the oldest haul stopped this way, Haul Now will keep refusing. To unblock Haul Now, you can discard haul ${id}. The schedule is not affected.`
  }
  // The recheck_at_write sentence already says what to do; no refusal promise.
  if (reason === 'recheck_at_write') return ''
  return `While haul ${id} is the oldest haul stopped this way, Haul Now may keep refusing. Open the haul to see whether it can be discarded. The schedule is not affected.`
}

type RunNowNotice =
  | { kind: 'active' }
  | { kind: 'resume_unavailable'; runId?: number; reason?: string }
  | { kind: 'unavailable' }
  | { kind: 'ending_stalled' }
  | { kind: 'unconfirmed' }

// Branches on HTTP status and the machine code only, never on message text.
function noticeForError(err: unknown): RunNowNotice {
  if (err instanceof ApiError) {
    if (err.status === 409 && err.code === 'production_run_active') return { kind: 'active' }
    if (err.status === 409 && err.code === 'resume_unavailable') return { kind: 'resume_unavailable', runId: err.runId, reason: err.reason }
    // The last haul ended but did not let go within 30 s (ADR-045).
    if (err.status === 503 && err.code === 'production_ending_stalled') return { kind: 'ending_stalled' }
    if (err.status === 503) return { kind: 'unavailable' }
  }
  return { kind: 'unconfirmed' }
}

function statusLabel(status: string): string {
  if (status === 'stopped') return 'Stopped by user'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

// Board extras read beside GET /api/overview (design §12).
interface BoardExtras {
  // undefined while loading; null when the read fails.
  routes: Route[] | null | undefined
  // undefined: match rates could not be read.
  matchDays: Map<string, number> | undefined
  // undefined while loading; null when the read fails.
  delivered: VideoOutcome[] | null | undefined
  account: AccountNeed | null
}

const noExtras: BoardExtras = { routes: undefined, matchDays: undefined, delivered: undefined, account: null }

// A call that may be missing or throw synchronously still becomes a rejection.
function attempt<T>(f: () => Promise<T>): Promise<T> {
  return Promise.resolve().then(f)
}

const DELIVERED_PAGE_SIZE = 100
const DELIVERED_MAX_PAGES = 10

// Every accepted video of a haul, so per-route counts equal the haul's record.
async function readDelivered(runId: number): Promise<VideoOutcome[]> {
  const first = await api.getRunVideos(runId, { outcome: 'accepted', pageSize: DELIVERED_PAGE_SIZE })
  const videos = [...first.videos]
  for (let page = 2; page <= Math.min(first.totalPages, DELIVERED_MAX_PAGES); page++) {
    const next = await api.getRunVideos(runId, { outcome: 'accepted', pageSize: DELIVERED_PAGE_SIZE, page })
    videos.push(...next.videos)
  }
  if (first.totalPages > DELIVERED_MAX_PAGES) throw new Error('too many delivered videos to count')
  return videos
}

function useBoardExtras(runId: number | undefined, ready: boolean, refreshKey: string): BoardExtras {
  const [state, setState] = useState<{ runId: number | undefined; extras: BoardExtras } | null>(null)
  const key = `${ready}:${refreshKey}`
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    const now = new Date()
    const update = (change: Partial<BoardExtras>) => {
      if (cancelled) return
      setState((previous) => ({
        runId: 'delivered' in change ? runId : previous?.runId,
        extras: { ...(previous?.extras ?? noExtras), ...change },
      }))
    }
    void attempt(() => api.listRoutes()).then(
      (routes) => update({ routes: Array.isArray(routes) ? routes : null }),
      () => update({ routes: null }),
    )
    void attempt(() => api.getRouteMatchRates()).then(
      (rates) => update({ matchDays: Array.isArray(rates?.routes) ? lastMatchDays(rates.routes, now) : undefined }),
      () => update({ matchDays: undefined }),
    )
    if (runId !== undefined) {
      void attempt(() => readDelivered(runId)).then(
        (delivered) => update({ delivered }),
        () => update({ delivered: null }),
      )
    }
    void attempt(() => api.getAccountStatus()).then(
      (account) => update({ account: accountNeed(account) }),
      () => update({ account: null }),
    )
    return () => {
      cancelled = true
    }
    // refreshKey re-reads when the latest haul changes status.
  }, [runId, ready, key])
  if (!state || !ready) return noExtras
  return state.runId === runId ? state.extras : { ...state.extras, delivered: undefined }
}

// The haul the Board reports deliveries for: the latest finished production
// haul (§9.1). `last_run` is the newest haul of any type, so when it is not a
// finished production haul the hauls list decides. undefined while unknown
// (loading, or the list could not be read); null when there is none.
type BoardHaul = { run: Run | null } | { run: undefined; failed: boolean }

function useBoardHaul(lastRun: Run | null | undefined, ready: boolean): BoardHaul {
  const direct = !ready ? undefined : lastRun === null ? null : lastRun && isFinishedProductionRun(lastRun) ? lastRun : undefined
  const needList = ready && direct === undefined
  const listKey = needList ? `${lastRun?.id}:${lastRun?.status}` : ''
  const [listed, setListed] = useState<{ key: string; run: Run | null | 'failed' } | null>(null)
  useEffect(() => {
    if (!listKey) return
    let cancelled = false
    attempt(() => api.listRuns()).then(
      (runs) => { if (!cancelled) setListed({ key: listKey, run: latestFinishedProduction(runs) }) },
      () => { if (!cancelled) setListed({ key: listKey, run: 'failed' }) },
    )
    return () => {
      cancelled = true
    }
  }, [listKey])
  if (direct !== undefined) return { run: direct }
  if (listed && listed.key === listKey) return listed.run === 'failed' ? { run: undefined, failed: true } : { run: listed.run }
  return { run: undefined, failed: false }
}


// The Board's Yu stage: mood and §6.3 bubbles from this page's own data.
function BoardYuStage({ overview, boardRun, mood, resumeRunId, onRetry, quiet, account, now }: {
  overview: OverviewData | null
  // The latest finished production haul; the only haul Yu is proud of.
  boardRun: Run | null | undefined
  account: AccountNeed | null
  mood: Mood
  resumeRunId?: number
  onRetry: () => void
  quiet?: { number: string; name: string; days: number }
  now: Date
}) {
  return (
    <YuStage
      mood={mood}
      bubbles={boardBubbles(mood, {
        runId: mood === 'proud' ? boardRun?.id : mood === 'stuck' && resumeRunId !== undefined ? resumeRunId : overview?.last_run?.id,
        deliveredCount: mood === 'proud' ? boardRun?.videos_accepted : undefined,
        proudInputUnknown: boardRun === undefined,
        phaseLabel: phaseLabel(overview?.last_run?.current_phase),
        deferredCount: overview?.deferred_count,
        quotaResetTime: clock(overview?.quota.reset_at),
        errorCount: overview?.error_count,
        account,
        onRetry,
        quietRoute: quiet,
        failedRun: mood === 'ill' && boardRun ? boardRun : undefined,
        schedule: overview?.schedule_status,
        now,
      })}
    />
  )
}


export function Overview() {
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const boardHaul = useBoardHaul(overview?.last_run, overview !== null)
  const boardRun = boardHaul.run
  const proud = useProud(boardRun)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [confirmRun, setConfirmRun] = useState(false)
  const [confirmDry, setConfirmDry] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const recoveredRef = useRef(false)
  const { addToast } = useToast()
  const navigate = useNavigate()
  const [startingRun, setStartingRun] = useState(false)
  const startingRunRef = useRef(false)
  const [startUncertain, setStartUncertain] = useState(false)
  const [notice, setNotice] = useState<RunNowNotice | null>(null)
  const [noticeDiscarded, setNoticeDiscarded] = useState(false)
  const [statusStale, setStatusStale] = useState(false)
  const [statusCheckedAt, setStatusCheckedAt] = useState<Date | null>(null)
  const [stopOutcome, setStopOutcome] = useState<StopOutcome | null>(null)
  const stopMessageRef = useRef<HTMLDivElement>(null)
  const overviewRefreshInFlightRef = useRef(false)
  const extras = useBoardExtras(
    boardRun?.id,
    overview !== null,
    `${boardRun === undefined ? 'unknown' : boardRun === null ? 'none' : boardRun.id}:${overview?.last_run?.id ?? ''}:${overview?.last_run?.status ?? ''}`,
  )
  const motion = useEffectiveMotion()
  const prefs = useYuPrefs()
  const now = useNow()

  useEffect(() => {
    let cancelled = false
    api.getOverview()
      .then((o) => {
        if (cancelled) return
        setOverview(o)
        setStatusCheckedAt(new Date())
        setStatusStale(false)
        setFetchError(false)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setFetchError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // A run the server says is endable is saved as running but nothing executes
  // it: it is not "in progress", is not polled, and does not hold back Run Now.
  const lastRunActive = overview?.last_run?.status === 'running' && overview.last_run.endable !== true
  useEffect(() => {
    if (!lastRunActive) return
    let disposed = false
    const refresh = async () => {
      if (overviewRefreshInFlightRef.current) return
      overviewRefreshInFlightRef.current = true
      try {
        const next = await api.getOverview()
        if (disposed) return
        setOverview(next)
        setStatusCheckedAt(new Date())
        setStatusStale(false)
        if (next.last_run?.status !== 'running' || next.last_run.endable === true) setStartUncertain(false)
      } catch {
        if (!disposed) setStatusStale(true)
      } finally {
        overviewRefreshInFlightRef.current = false
      }
    }
    const timer = window.setInterval(refresh, RUN_POLL_INTERVAL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [lastRunActive])

  const stopKind = stopOutcome?.kind
  useEffect(() => {
    if (stopKind === 'accepted' || stopKind === 'already_stopping') stopMessageRef.current?.focus()
  }, [stopKind])

  // When the shown next haul passes, read again about a minute later, so a
  // past time is never shown as the next haul for longer than that (§9.1).
  const nextRunAt = overview?.schedule_status?.next_run_at
  useEffect(() => {
    if (!nextRunAt) return
    const due = new Date(nextRunAt).getTime()
    if (Number.isNaN(due)) return
    const wait = Math.min(Math.max(due - Date.now(), 0) + NEXT_HAUL_REREAD_DELAY_MS, MAX_TIMER_MS)
    let disposed = false
    const timer = window.setTimeout(() => {
      api.getOverview()
        .then((o) => { if (!disposed) setOverview(o) })
        .catch(() => { /* the Board keeps its last read; the next poll or visit retries */ })
    }, wait)
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [nextRunAt])

  async function refreshOverview() {
    try {
      const next = await api.getOverview()
      setOverview(next)
      setStatusCheckedAt(new Date())
      setStatusStale(false)
    } catch {
      setStatusStale(true)
    }
  }

  async function handleStopOutcome(outcome: StopOutcome) {
    setStopOutcome(outcome)
    await refreshOverview()
  }

  function handleDiscarded() {
    setNoticeDiscarded(true)
    void refreshOverview()
  }

  // Focus the Retry button whenever the view settles into the fetch-error
  // state: on first entry and again after a failed retry re-enables it.
  useEffect(() => {
    if (fetchError && !retrying) retryButtonRef.current?.focus()
  }, [fetchError, retrying])

  // After a successful retry, move focus to the view heading.
  useEffect(() => {
    if (!recoveredRef.current || loading || fetchError) return
    recoveredRef.current = false
    headingRef.current?.focus()
  })

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  async function handleRetry() {
    setRetrying(true)
    try {
      const o = await api.getOverview()
      setOverview(o)
      setStatusCheckedAt(new Date())
      setStatusStale(false)
      setFetchError(false)
      recoveredRef.current = true
    } catch {
      addToast('Retry failed. Please try again.', 'error')
    } finally {
      setRetrying(false)
    }
  }

  async function startRun() {
    if (startingRunRef.current) return
    startingRunRef.current = true
    setConfirmRun(false)
    setNotice(null)
    setNoticeDiscarded(false)
    setStartingRun(true)
    try {
      const res = await api.startRun()
      setStartUncertain(false)
      const admission = res.admission === 'started' || res.admission === 'resumed' ? res.admission : 'accepted'
      navigate(`/runs/${res.run_id}`, { state: { runNowAdmission: admission } })
    } catch (err) {
      const next = noticeForError(err)
      setNotice(next)
      // A refusal changed nothing, so Run Now stays usable. An unconfirmed
      // outcome keeps it disabled until the person has checked Runs.
      if (next.kind === 'unconfirmed') setStartUncertain(true)
    } finally {
      startingRunRef.current = false
      setStartingRun(false)
    }
  }

  async function startDryRun() {
    setConfirmDry(false)
    try {
      const res = await api.startDryRun()
      addToast(`Test drive ${res.run_id} started`, 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to start test drive', 'error')
    }
  }

  if (loading) return <YuLoading>Loading overview...</YuLoading>

  // Yu's mood and bubbles from this page's own data (design §6.2, §6.3).
  const resumeNotice = notice?.kind === 'resume_unavailable' && !noticeDiscarded ? notice : null
  const yuMood = selectMood({
    offline: fetchError,
    ...(overview ? moodInputFromOverview(overview) : {}),
    accountNeedsYou: extras.account !== null,
    resumeUnavailable: resumeNotice !== null,
    // Ill while the Board's latest haul (finished production) failed (§6.2).
    haulFailed: boardRun?.status === 'failed',
    proudEligible: proud,
  })
  const calmMood = yuMood === 'ready' || yuMood === 'proud' || yuMood === 'out-of-fuel'
  const yuStage = (
    <BoardYuStage
      overview={overview}
      boardRun={boardRun}
      mood={yuMood}
      resumeRunId={resumeNotice?.runId}
      onRetry={handleRetry}
      account={extras.account}
      now={now}
      quiet={calmMood && extras.routes ? quietRoute(extras.routes, extras.matchDays) : undefined}
    />
  )

  const header = (
    <div className="page-header">
      <h1 className="page-title" ref={headingRef} tabIndex={-1}>
        Board
      </h1>
    </div>
  )

  // Haul Now and Test drive sit under the board (§9.1); same rules as before.
  const actions = (
    <div className="board-actions">
      <button className="button button--primary" onClick={() => setConfirmRun(true)} disabled={fetchError || startingRun || lastRunActive || startUncertain}>
        <Play size={16} aria-hidden="true" /> Haul Now
      </button>
      <button className="button" onClick={() => setConfirmDry(true)} disabled={fetchError}>
        <FlaskConical size={16} aria-hidden="true" /> Test drive (dry run)
      </button>
    </div>
  )

  const dialogs = (
    <>
      <ConfirmDialog
        open={confirmRun}
        title="Start a processing haul now?"
        onConfirm={startRun}
        onCancel={() => setConfirmRun(false)}
      >
        This will discover new videos and apply your current routes. If an earlier Haul Now haul stopped at its time limit, this continues the oldest such haul instead of starting a new one.
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDry}
        title="Start a test drive?"
        onConfirm={startDryRun}
        onCancel={() => setConfirmDry(false)}
      >
        This will evaluate pending videos without adding anything to playlists.
      </ConfirmDialog>
    </>
  )

  // Fetch-error replaces the dashboard body; the toolbar stays visible but
  // disabled until a retry succeeds.
  if (fetchError) {
    return (
      <>
        {header}
        {yuStage}
        {actions}
        <FetchErrorRegion
          ref={retryButtonRef}
          message="Failed to load overview. Check your connection and try again."
          onRetry={handleRetry}
          retrying={retrying}
        />
      </>
    )
  }

  if (!overview) return null

  const run = overview.last_run
  const activeRun = run?.status === 'running' && run.endable !== true ? run : null
  const statusWord = activeRun && isStopping(activeRun) ? 'Stopping' : 'Running'
  const outfit = prefs.seasonalOutfits ? outfitForDate(now) : null
  // The latest haul's status (any type). While a haul is executing it holds
  // the phase list and Stop, and takes Just delivered's place (§9.1).
  const latestHaul = (run || startingRun) ? (

        <section className="card" role="region" aria-label="Latest haul" aria-live="off" style={{ marginBottom: 16 }}>
          {startingRun ? (
            <p role="status" aria-live="polite" style={{ margin: 0 }}><strong>Starting haul…</strong></p>
          ) : null}
          {activeRun && (
            <>
              {isStopping(activeRun) && <p style={{ margin: 0 }}>Haul {activeRun.id} is stopping. Haul Now stays unavailable until it has stopped.</p>}
              <p role="status" aria-live="polite" style={{ margin: 0 }}><strong>Haul {activeRun.id} — {statusStale ? `Last known status: ${statusWord}` : statusWord}{phaseLabel(activeRun.current_phase) ? ` — ${statusStale ? 'Last known phase' : 'Current phase'}: ${phaseLabel(activeRun.current_phase)}` : ` — ${statusStale ? 'last known' : 'current'} phase unavailable.`}</strong></p>
              <PhaseList phase={activeRun.current_phase} motion={motion} />
              <p style={{ margin: '8px 0' }}>
                <Link to={`/runs/${activeRun.id}`}>View haul</Link>
              </p>
              {canOfferStop(activeRun) && <StopRunControl run={activeRun} onOutcome={handleStopOutcome} />}
              {statusStale
                ? <p role="alert" aria-live="assertive" style={{ margin: 0 }}>Could not refresh haul status; this haul may still be processing.</p>
                : <p style={{ margin: 0 }}>Status checked at {statusCheckedAt ? formatClock(statusCheckedAt, { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : 'unknown'}.</p>}
            </>
          )}
          {run && !activeRun && (
            <>
              <p role="status" aria-live="polite" style={{ margin: 0 }}><strong>Haul {run.id} — {run.run_type} — {run.status === 'running' && run.endable === true ? 'Marked as running — nothing is executing it' : statusLabel(run.status)}</strong></p>
              {unavailableSummary(run.videos_unavailable) && <p style={{ margin: '8px 0 0' }}>{unavailableSummary(run.videos_unavailable)}</p>}
              <p style={{ margin: '8px 0' }}><Link to={`/runs/${run.id}`}>View haul</Link></p>
            </>
          )}
        </section>
  ) : null
  return (
    <>
      {header}
      {yuStage}
      <DeparturesBoard overview={overview} haul={boardHaul} extras={extras} outfit={outfit} now={now} motion={motion} />
      {/* Directly under the board (§9.1): what was delivered, or the phases of
          the haul on the road, so a phone shows it right after the board. */}
      {boardRun && !activeRun && (
        <JustDelivered
          runId={boardRun.id}
          videos={extras.delivered}
          routeNumbers={boardRouteNumbers(extras.routes)}
          finishedAt={boardRun.completed_at}
          motion={motion}
          look={prefs.look}
          outfit={outfit}
        />
      )}
      {(activeRun || startingRun) && latestHaul}
      {actions}
      {notice && (
        <div className="card" role="alert" style={{ marginBottom: 16 }}>
          {notice.kind === 'active' && (
            <>
              <p style={{ margin: 0 }}><strong>Haul Now did nothing.</strong> A production haul is already running. Nothing was started or resumed.</p>
              <p style={{ margin: '8px 0 0' }}>Wait for it to finish, then press Haul Now again.</p>
              <p style={{ margin: '8px 0 0' }}>
                {activeRun ? <Link to={`/runs/${activeRun.id}`}>View haul</Link> : <Link to="/runs">View hauls</Link>}
              </p>
            </>
          )}
          {notice.kind === 'resume_unavailable' && (
            <>
              <p style={{ margin: 0 }}>
                <strong>Haul Now did nothing.</strong> Haul {notice.runId ?? 'unknown'} stopped at its time limit but cannot be resumed safely. No new haul was started and nothing was changed. {resumeReasonSentences[notice.reason ?? ''] ?? resumeReasonFallback}
              </p>
              {notice.runId !== undefined && (
                <p style={{ margin: '8px 0 0' }}><Link to={`/runs/${notice.runId}`}>View haul {notice.runId}</Link></p>
              )}
              {!noticeDiscarded && (
                <p style={{ margin: '8px 0 0' }}>
                  {resumeRefusalPromise(notice.reason, notice.runId)} Test drive stays available.
                </p>
              )}
              {notice.runId !== undefined && isDiscardableReason(notice.reason) && (
                <div style={{ margin: '8px 0 0' }}>
                  <DiscardRunControl
                    runId={notice.runId}
                    cause={notice.reason}
                    onDiscarded={handleDiscarded}
                    onRefused={refreshOverview}
                  />
                </div>
              )}
            </>
          )}
          {notice.kind === 'unavailable' && (
            <>
              <p style={{ margin: 0 }}><strong>Haul Now did nothing.</strong> YuHaul can&apos;t accept a haul right now. It may be starting up or shutting down. Nothing was started or resumed. Try again in a minute.</p>
              <p style={{ margin: '8px 0 0' }}><Link to="/runs">View hauls</Link></p>
            </>
          )}
          {notice.kind === 'ending_stalled' && (
            <>
              <p style={{ margin: 0 }}><strong>Haul Now did nothing.</strong> The last haul has ended, but it was still finishing up after 30 seconds. Nothing was started or resumed. Try again in a minute. If this keeps happening, restart YuHaul; its log shows what got stuck.</p>
              <p style={{ margin: '8px 0 0' }}><Link to="/runs">View hauls</Link></p>
            </>
          )}
          {notice.kind === 'unconfirmed' && (
            <>
              <p style={{ margin: 0 }}>Could not confirm whether a haul started or resumed. Check Hauls before pressing Haul Now again.</p>
              <p style={{ margin: '8px 0 0' }}><Link to="/runs">View hauls</Link></p>
            </>
          )}
          {notice.kind !== 'unconfirmed' && (
            <p style={{ margin: '8px 0 0' }}>
              <button type="button" className="button" onClick={() => setNotice(null)}>Dismiss</button>
            </p>
          )}
        </div>
      )}
      {stopOutcome && (
        <StopRunMessage ref={stopMessageRef} outcome={stopOutcome} onDismiss={() => setStopOutcome(null)} />
      )}

      {!activeRun && !startingRun && latestHaul}

      <Panel title="Quota today" className="board-quota">
        <p>YouTube API quota used today—not run progress or playlist additions.</p>
        <div className="board-quota__meter">
          <div className="board-quota__track" aria-hidden="true">
            <div
              className={`board-quota__fill${overview.quota.remaining === 0 ? ' board-quota__fill--empty' : ''}`}
              style={{ width: `${Math.min(100, (overview.quota.consumed_today / overview.quota.daily_limit) * 100)}%` }}
            />
          </div>
          <span className="board-quota__numbers">
            {overview.quota.consumed_today} / {overview.quota.daily_limit}
          </span>
        </div>
        <p className="board-muted">
          Resets at {overview.quota.reset_at ? formatDateTime(new Date(overview.quota.reset_at)) : 'unknown'}
        </p>
      </Panel>

      {dialogs}
    </>
  )
}

// The departures board (§9.1): route rows in evaluation order, then the
// queue rows. A semantic table; every status is words plus a symbol.
function DeparturesBoard({ overview, haul, extras, outfit, now, motion }: {
  overview: OverviewData
  haul: BoardHaul
  extras: BoardExtras
  outfit: Outfit | null
  now: Date
  motion: MotionLevel
}) {
  const run = haul.run
  const christmas = isChristmasScene(outfit)
  const countdown = christmas ? daysToChristmasEve(now) : null
  const delivered = extras.delivered ? deliveredByRoute(extras.delivered) : null
  const routes = extras.routes ? boardRouteOrder(extras.routes) : []
  const start = clock(run?.started_at)
  const end = clock(run?.completed_at)
  const reset = clock(overview.quota.reset_at)
  const particles = motion === 'lively' && outfit !== null ? boardParticles(outfit) : null
  const rejectedFirst = !!run && (run.videos_rejected > 0 || run.videos_excluded === 0)
  let enabledIndex = 0

  return (
    <div className={`board-wrap${christmas ? ' board-wrap--christmas' : ''}`} data-motion={motion}>
      {particles && (
        <div className="board-particles" aria-hidden="true" data-testid="board-particles">
          {particles}
        </div>
      )}
      <Board
        caption={run ? `Departures for haul ${run.id}` : 'Departures'}
        columns={['Route', 'Delivered', 'Status']}
        subheader={<NextHaulLine status={overview.schedule_status} now={now} />}
        header={
          <>
            <span className="board-header-haul">
              {run ? <><span className="board-narrow-sr">Departures · </span>{`Haul ${run.id}${start ? ` · ${start}${end ? `–${end}` : ''}` : ''}`}</> : 'Departures'}
            </span>
            {countdown !== null && <span className="board-narrow-none">🎄 {countdown} {countdown === 1 ? 'day' : 'days'} to Christmas Eve</span>}
            {countdown !== null && <NarrowCountdown days={countdown} />}
          </>
        }
      >
        {haul.run === null && (
          <BoardRow cells={[overview.last_run ? 'No production hauls yet.' : 'No hauls yet.', '', '']} />
        )}
        {routes.map((r) => {
          const num = r.is_enabled ? routeNumber(enabledIndex++) : '–'
          const count = run ? (delivered ? (delivered.get(r.id) ?? 0) : null) : null
          const status = routeRowStatus({ route: r, delivered: count, daysSinceMatch: extras.matchDays === undefined ? undefined : (extras.matchDays.get(r.id) ?? null), now })
          return (
            <BoardRow
              key={r.id}
              dimmed={!r.is_enabled}
              cells={[
                <Link key="route" to={`/routes/${r.id}`}>
                  {`${num} ${r.name}`}
                  {r.is_final && <span className="board-tag"> LAST<span className="board-narrow-sr"> STOP</span></span>}
                </Link>,
                <FlipNumber key="count" motion={motion} value={run ? (count === null ? (extras.delivered === undefined ? 'Loading' : 'Unknown') : count > 0 ? `+${count}` : '0') : haul.run === undefined ? (haul.failed ? 'Unknown' : 'Loading') : '–'} />,
                r.is_enabled && (haul.run === undefined || (run && count === null))
                  ? <span key="status">{haul.run === undefined ? (haul.failed ? 'Route status unavailable' : 'Loading route status…') : extras.delivered === undefined ? 'Loading route status…' : 'Route status unavailable'}</span>
                  : status ? <BoardStatus key="status" tone={status.tone}>{compactStatus(status)}</BoardStatus> : '',
              ]}
            />
          )
        })}
        <BoardRow
          separator
          cells={[
            <Link key="name" to="/errors?tab=deferred" aria-label="Holding bay (deferred)">Holding bay<span className="board-narrow-none"> (deferred)</span></Link>,
            <FlipNumber key="count" motion={motion} value={String(overview.deferred_count)} />,
            <BoardStatus key="status" tone={overview.quota.remaining === 0 ? 'warn' : 'muted'}>
              {overview.quota.remaining === 0 && reset ? `◷ AFTER ${reset}` : '◷ NEXT HAUL'}
            </BoardStatus>,
          ]}
        />
        <BoardRow
          cells={[
            <Link key="name" to="/errors">Errors</Link>,
            <FlipNumber key="count" motion={motion} value={String(overview.error_count)} />,
            overview.error_count > 0 ? <BoardStatus key="status" tone="bad">▲ NEEDS YOU</BoardStatus> : <BoardStatus key="status" tone="ok">● CLEAR</BoardStatus>,
          ]}
        />
        {run && (
          <BoardRow
            cells={[
              <Link key="name"
                to={`/runs/${run.id}?outcome=${rejectedFirst ? 'rejected' : 'excluded'}`}
                aria-label={`Turned away / No entry, ${run.videos_rejected} turned away, ${run.videos_excluded} no entry, open ${rejectedFirst ? 'Turned away' : 'No entry'}`}
              >Turned away / No entry</Link>,
              <FlipNumber key="count" motion={motion} value={`${run.videos_rejected} / ${run.videos_excluded}`} />,
              run.videos_rejected > 0 && run.videos_excluded > 0
                ? <Link key="why" to={`/runs/${run.id}?outcome=excluded`} className="board-why board-narrow-none">No entry →</Link>
                : '',
            ]}
          />
        )}
      </Board>
      <p className="board-muted" role="status">{extras.routes === undefined ? 'Loading routes…' : extras.routes === null ? 'Routes could not be read, so the board shows only the queue rows.' : ''}</p>
      <p className="board-muted" role="status">{haul.run === undefined ? (haul.failed ? 'The latest production haul could not be read.' : 'Loading latest production haul…') : run && extras.delivered === undefined ? 'Loading route deliveries…' : run && extras.delivered === null ? 'Route deliveries could not be read.' : ''}</p>
      {extras.routes?.length === 0 && <p className="board-muted">No routes yet.</p>}
    </div>
  )
}

function boardParticles(outfit: Outfit) {
  const kind = isChristmasScene(outfit) || outfit === 'deep-winter' ? 'snow' : outfit === 'autumn' || outfit === 'halloween' ? 'leaf' : outfit === 'new-year' ? 'confetti' : null
  if (!kind) return null
  // At most about 8 particles (§8).
  return Array.from({ length: 8 }, (_, i) => (
    <span key={i} className={`board-particle board-particle--${kind}`} style={{ left: `${6 + ((i * 37) % 88)}%`, animationDelay: `${-i * 1.3}s` }} />
  ))
}

// Phases of the executing haul (§9.1). No progress bar and no percentage.
function PhaseList({ phase, motion }: { phase?: string; motion: MotionLevel }) {
  const states = phaseStates(phase)
  return (
    <ol className="board-phases" aria-label="Haul phases">
      {haulPhases.map((p, i) => (
        <li key={p.key} className={`board-phase board-phase--${states[i]}`}>
          <span className={`board-phase__mark${states[i] === 'current' && motion !== 'still' ? ' board-phase__mark--pulse' : ''}`} aria-hidden="true">
            {states[i] === 'done' ? '✓' : states[i] === 'current' ? '●' : '○'}
          </span>
          {p.label}
          <span className="sr-only">{states[i] === 'done' ? ' (done)' : states[i] === 'current' ? ' (now)' : ' (not yet)'}</span>
        </li>
      ))}
    </ol>
  )
}

// "▲ NOTHING IN 14 DAYS" reads "▲ 14 DAYS" at 480 px and narrower, with the
// left-out words visually hidden but read (§9.1 "The phone fold").
function compactStatus(status: RouteRowStatus): ReactNode {
  if (!status.narrowHidden) return status.text
  const i = status.text.indexOf(status.narrowHidden)
  if (i < 0) return status.text
  return <>{status.text.slice(0, i)}<span className="board-narrow-sr">{status.narrowHidden}</span>{status.text.slice(i + status.narrowHidden.length)}</>
}

const NARROW = '(max-width: 480px)'

// At 480 px and narrower the countdown sits at the right end of the header
// line as "🎄 {n} DAYS"; when the line can't hold it, it isn't shown and the
// haul's numbers win (§9.1 "The phone fold", rule 4).
function NarrowCountdown({ days }: { days: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [fits, setFits] = useState(true)
  useLayoutEffect(() => {
    const countdown = ref.current
    const header = countdown?.parentElement
    const haul = header?.querySelector<HTMLElement>('.board-header-haul')
    if (!countdown || !header || !haul || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(NARROW)
    // Decided from the parts' own widths, which don't change with the
    // decision: the countdown stays in the layout (visibility: hidden) when it
    // doesn't fit, so hiding it never makes room for it to come back.
    const check = () => {
      if (!mq.matches) return setFits(true)
      const gap = parseFloat(getComputedStyle(header).columnGap) || 0
      setFits(haul.offsetWidth + gap + countdown.offsetWidth <= header.clientWidth)
    }
    check()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null
    ro?.observe(header)
    mq.addEventListener?.('change', check)
    return () => {
      ro?.disconnect()
      mq.removeEventListener?.('change', check)
    }
  }, [days])
  return (
    <span
      ref={ref}
      className="board-wide-none board-countdown--narrow"
      style={fits ? undefined : { visibility: 'hidden' }}
      aria-hidden={fits ? undefined : true}
    >
      <span aria-hidden="true">🎄 {days} {days === 1 ? 'DAY' : 'DAYS'}</span>
      <span className="sr-only">{days} {days === 1 ? 'day' : 'days'} to Christmas Eve</span>
    </span>
  )
}

// Route id → its number on today's departures board (enabled routes in
// evaluation order), as the postcards' route line and postmark use it.
function boardRouteNumbers(routes: Route[] | null | undefined): Map<string, string> {
  const numbers = new Map<string, string>()
  if (routes) boardRouteOrder(routes).filter((r) => r.is_enabled).forEach((r, i) => numbers.set(r.id, routeNumber(i)))
  return numbers
}

// The Board's Next haul line (§9.1): a link to Settings → Schedule in the
// viewer's zone, naming that zone when its clock differs from the schedule's.
function NextHaulLine({ status, now }: { status: ScheduleStatus | null | undefined; now: Date }) {
  const line = boardNextHaul(status, now, viewerOptions())
  if (!line) return null
  return (
    <Link to="/settings#schedule" className={`board-next${line.warn ? ' board-next--warn' : ''}`}>
      {line.content.map((p, i) =>
        typeof p === 'string' ? p
          : 'wide' in p ? (
            // The zone by its place at 480 px and narrower (§9.1 "The phone fold").
            <span key={i}><span className="board-narrow-none">{p.wide}</span><span className="board-wide-none">{p.narrow}</span></span>
          )
          : <time key={i} dateTime={p.dateTime}>{p.text}</time>)}
    </Link>
  )
}
