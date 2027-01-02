import { SourceLabel, WatchOnYouTube } from '../components/SourceAttribution'
import { sourceSentence } from '../lib/source-sentence'
import { formatDateTime } from '../yu/prefs'
import { useEffect, useRef, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Check, X, AlertTriangle, Ban, Clock, Minus, PlayCircle } from 'lucide-react'
import * as api from '../api/client'
import { Badge } from '../components/Badge'
import { CausalExclusion } from '../components/CausalExclusion'
import { routeAttribution } from '../lib/route-attribution'
import { deriveRouteDecision, actionOutcomeLabel, actionOutcomeReasonLabel, formatDuration, simulationExplanation, simulationMode, unavailableDetailText, unavailableNoAction, unavailableNoRoutesDetail, type BadgeVariant } from '../lib/outcome'
import { shortRouteId } from '../lib/route'
import { currentLocalObservedAt, currentLocalUnavailableLabel } from '../lib/current-local-metadata'
import { diagCode, ORIGINAL_DECISION_UNAVAILABLE, originalDecisionUnavailable } from '../lib/final-outcome'
import { FailureReason } from '../components/FailureReason'
import type { Run, DecisionDetail, RouteDecision, ConditionAudit, ActionOutcome, ContinuedAction } from '../types'
import { Journey, JourneyStop, Panel, YuStage } from '../components/ui'
import { Yu } from '../yu/Yu'
import { illJourneyLead } from '../yu/hauls'
import { useEffectiveMotion, useYuPrefs } from '../yu/prefs'
import { outfitForDate } from '../yu/calendar'
import { CoverArt } from '../yu/cover/CoverArt'
import { composeCover } from '../yu/cover/compose'
import { coverInputFor } from '../yu/cover/input'
import { continuedHeading, deriveJourney, evidenceRow, journeyBubbles } from '../lib/journey'
import './journey.css'

const actionIcons = {
  accepted: Check,
  rejected: X,
  excluded: Ban,
  deferred: Clock,
  failed: AlertTriangle,
  'not-evaluated': Minus,
  'in-progress': PlayCircle,
}

function ActionOutcomeBadge({ outcome, reason, simulation }: { outcome: string; reason?: string; simulation?: boolean }) {
  const { variant, label } = actionBadge(outcome, reason, simulation)
  const Icon = actionIcons[variant]
  return (
    <span className={`badge badge--${variant}`}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  )
}

// The stop heading already names the decision (§9.4), so the evidence panel
// adds only a skip reason, never a second badge with the same words.
function DecisionReason({ decision, skipReason }: { decision: RouteDecision['decision']; skipReason?: RouteDecision['skip_reason'] }) {
  const { reason } = deriveRouteDecision(decision, skipReason)
  if (!reason || skipReason === 'exclusion') return null
  return <p className="journey-muted journey-small journey-plain">{reason}</p>
}

function ConditionAuditRow({ audit }: { audit: ConditionAudit }) {
  return (
    <li style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 0' }}>
      {audit.matched ? (
        <Check size={18} color="var(--ok-text)" aria-hidden="true" />
      ) : (
        <X size={18} color="var(--neutral-text)" aria-hidden="true" />
      )}
      <span>{evidenceRow(audit)}</span>
    </li>
  )
}

// A simulation never attempts a YouTube action (ARD-010 / INV-8): its action
// badge is always the neutral "Not attempted", never Succeeded or Executed,
// regardless of any legacy stored outcome string.
function actionBadge(outcome: string, reason?: string, simulation?: boolean): { variant: BadgeVariant; label: string } {
  if (simulation) return { variant: 'not-evaluated', label: 'Not attempted' }
  return actionOutcomeLabel(outcome, reason)
}

function attemptedLabel(iso: string): string {
  const attempt = new Date(iso)
  return `Attempted ${Number.isNaN(attempt.getTime()) ? iso : formatDateTime(attempt)}`
}

function currentField(value: string | number | null | undefined, availability: string | undefined, fallback: string): string {
  if (availability === 'current_local' && value != null) return String(value)
  return fallback
}

// Durable requested-run evidence for one action row (ARD-010): attempt
// timestamp only when a YouTube action was actually attempted, the safe
// outcome reason when one was recorded, and either the vetted error message
// or an explicit unavailable state — never an inferred result. Simulation
// rows render only their reason: no attempt timestamp or provider error may
// appear as execution evidence for a hypothetical action.
function ActionOutcomeEvidence({ action, simulation }: { action: ActionOutcome; simulation: boolean }) {
  const detail = { color: 'var(--ink-faint)', fontSize: '0.875rem' }
  if (simulation) {
    return action.outcome_reason ? <span style={detail}>{actionOutcomeReasonLabel(action.outcome_reason)}</span> : null
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      {action.executed_at && <span style={detail}>{attemptedLabel(action.executed_at)}</span>}
      {action.outcome_reason && <span style={detail}>{actionOutcomeReasonLabel(action.outcome_reason)}</span>}
      {action.outcome_reason === 'authorization_pending' && <Link to="/settings">View account status</Link>}
      {!action.outcome_reason && action.outcome_reason_unavailable && (
        <span style={detail}>Action explanation unavailable.</span>
      )}
      {action.error_message ? (
        <span style={{ color: 'var(--neutral-text)', fontSize: '0.875rem' }}>
          <FailureReason message={action.error_message} subject={action.target_playlist_id ? `the action on playlist ${action.target_playlist_id}` : 'this action'} run={{ kind: 'own' }} />
        </span>
      ) : action.error_message_unavailable ? (
        <span style={detail}>An error reason was recorded for this action, but it cannot be displayed safely.</span>
      ) : null}
    </span>
  )
}

function ActionRow({ action, simulation }: { action: ActionOutcome; simulation: boolean }) {
  const { variant, label } = actionBadge(action.outcome, action.outcome_reason, simulation)
  const Icon = actionIcons[variant]
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', flexWrap: 'wrap' }}>
      <span className={`badge badge--${variant}`}>
        <Icon size={14} aria-hidden="true" />
        {label}
      </span>
      <span>
        {action.action_type} → {action.target_playlist_id}
      </span>
      <ActionOutcomeEvidence action={action} simulation={simulation} />
    </li>
  )
}

// "Run 3", "runs 3 and 5": the runs whose decisions the continued actions finish.
function decisionRunList(actions: ContinuedAction[]): { text: string; plural: boolean } {
  const ids = [...new Set(actions.map((a) => a.decision_run_id))]
  if (ids.length <= 1) return { text: String(ids[0]), plural: false }
  return { text: `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`, plural: true }
}

// Playlist additions this run sent to finish an earlier run's decision (BR-039).
// Production only; a simulation never shows this group.
function ContinuedGroup({ runId, videoId, actions }: { runId: string | undefined; videoId: string; actions: ContinuedAction[] }) {
  const { text, plural } = decisionRunList(actions)
  return (
    <section aria-labelledby="continued-heading" style={{ marginTop: 12 }}>
      <h3 id="continued-heading" className="section-title">Continued from an earlier haul</h3>
      <p>
        {plural
          ? `Haul ${runId} did not evaluate this video again. These playlist additions finish decisions made by hauls ${text}.`
          : `Haul ${runId} did not evaluate this video again. These playlist additions finish a decision made by haul ${text}.`}
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {actions.map((a, i) => {
          const label = `Continues haul ${a.decision_run_id}'s decision`
          return (
            <li key={i} style={{ marginBottom: 8 }}>
              <div role="group" aria-label={`${a.target_playlist_id} — ${label}`} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>{a.action_type} → {a.target_playlist_id}</span>
                <ActionOutcomeBadge outcome={a.outcome} reason={a.outcome_reason} />
                <ActionOutcomeEvidence action={a} simulation={false} />
                <strong>{label}</strong>
                <span>{a.route_name ? `Route: ${a.route_name}` : 'Route name unavailable'}</span>
                <Link to={`/runs/${a.decision_run_id}/video/${videoId}`}>See haul {a.decision_run_id}'s decision</Link>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Evidence panel for one route stop: the skip reason, recorded exclusion,
// rejection reason, condition audits and this route's actions.
function RouteEvidence({ decision, simulation }: { decision: RouteDecision; simulation: boolean }) {
  return (
    <>
      <DecisionReason decision={decision.decision} skipReason={decision.skip_reason} />
      {decision.decision === 'skipped' && decision.skip_reason === 'exclusion' && <CausalExclusion decision={decision} />}
      {decision.rejection_reason && (
        <p className="journey-muted">Rejection reason: {decision.rejection_reason}</p>
      )}
      {(decision.condition_audits ?? []).length > 0 && (
        <div className="journey-block">
          <strong className="journey-label">Conditions evaluated</strong>
          <ul className="journey-list">
            {(decision.condition_audits ?? []).map((c) => (
              <ConditionAuditRow key={c.id} audit={c} />
            ))}
          </ul>
        </div>
      )}
      {(decision.actions ?? []).length > 0 && (
        <div className="journey-block">
          <strong className="journey-label">{simulation ? 'Simulated actions' : 'Actions'}</strong>
          <ul className="journey-list">
            {(decision.actions ?? []).map((a) => (
              <ActionRow key={a.id} action={a} simulation={simulation} />
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function RouteHeading({ decision, number, phrase }: { decision: RouteDecision; number: number; phrase: string }) {
  const exclusion = decision.decision === 'skipped' && decision.skip_reason === 'exclusion'
  return (
    <>
      Route {String(number).padStart(2, '0')} ·{' '}
      {exclusion ? <span>{routeAttribution(decision)}</span> : <><span>{decision.route_name}</span>{' '}<span className="route-short-id">({shortRouteId(decision.route_id)})</span></>}
      <span>: {phrase}</span>
    </>
  )
}

// Yu drives along the road to the last stop on page entry, then parks.
// Still (or reduced motion, or paused) shows Yu already parked.
function RoadYu() {
  const motion = useEffectiveMotion()
  const drive = motion !== 'still'
  return (
    <div className={`journey-yu${drive ? ' journey-yu--drive' : ''}`} data-testid="journey-yu" aria-hidden="true">
      <Yu mood="ready" size={40} motion={motion} />
    </div>
  )
}

export function DecisionDetailView() {
  const { id, videoId } = useParams<{ id: string; videoId: string }>()
  // A new location must not inherit interpreted results from the previous run.
  return <DecisionDetailContent key={`${id}/${videoId}`} id={id} videoId={videoId} />
}

function DecisionDetailContent({ id, videoId }: { id?: string; videoId?: string }) {
  const prefs = useYuPrefs()
  const [detail, setDetail] = useState<DecisionDetail | null>(null)
  const [run, setRun] = useState<Run | null>(null)
  const [contextError, setContextError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [detailState, setDetailState] = useState<'loading' | 'loaded' | 'not-found' | 'error'>('loading')
  const [detailAttempt, setDetailAttempt] = useState(0)
  const [localContextRetrying, setLocalContextRetrying] = useState(false)
  const [localContextRetryError, setLocalContextRetryError] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const loaded = run !== null && detail !== null
  const currentDetailState = id && videoId ? detailState : 'not-found'
  async function retryLocalContext() {
    if (!id || !videoId || localContextRetrying) return
    setLocalContextRetrying(true)
    setLocalContextRetryError(false)
    try {
      const fresh = await api.getDecisionDetail(Number(id), videoId)
      if (!fresh) {
        setLocalContextRetryError(true)
        return
      }
      setDetail((current) => current ? {
        ...current,
        video: {
          ...current.video,
          current_local_metadata: fresh.video.current_local_metadata,
          metadata_context_status: fresh.video.metadata_context_status,
        },
      } : current)
    } catch {
      setLocalContextRetryError(true)
    } finally {
      setLocalContextRetrying(false)
    }
  }
  useEffect(() => {
    if (loaded && attempt === 0) headingRef.current?.focus()
  }, [loaded, attempt])

  useEffect(() => {
    let active = true
    api.getRun(Number(id)).then((result) => {
      if (!active) return
      if (!result || !['manual', 'scheduled', 'dry_run', 'replay', 'backtest'].includes(result.run_type)) {
        setContextError(true)
        return
      }
      setRun(result)
    }).catch(() => { if (active) setContextError(true) })
    return () => { active = false }
  }, [id, attempt])

  useEffect(() => {
    let active = true
    if (!id || !videoId) {
      return () => { active = false }
    }
    api.getDecisionDetail(Number(id), videoId).then((result) => {
      if (!active) return
      setDetail(result ?? null)
      setDetailState(result ? 'loaded' : 'not-found')
    }).catch(() => {
      if (active) setDetailState('error')
    })
    return () => { active = false }
  }, [id, videoId, detailAttempt])

  if (!run) return (
    <>
      <div className="page-header">
        <h1 className="page-title" tabIndex={-1}>Journey</h1>
        <Link to={`/runs/${id}`} className="button">Back to haul</Link>
      </div>
      <YuStage offline={contextError} />
      <p>Haul {id}</p>
      {contextError ? <>
        <p role="alert">Haul context unavailable. Results cannot be interpreted safely.</p>
        <button className="button" onClick={() => { setContextError(false); setAttempt((n) => n + 1) }}>Retry</button>
      </> : <p role="status">Loading haul context…</p>}
    </>
  )
  if (currentDetailState !== 'loaded' || !detail) return (
    <>
      <div className="page-header">
        <h1 className="page-title">Journey</h1>
        <Link to={`/runs/${id}`} className="button">Back to haul</Link>
      </div>
      <YuStage offline={currentDetailState === 'error'} />
      <p>Haul {id}</p>
      {currentDetailState === 'loading' ? <p role="status">Loading journey…</p> : <>
        <p role="alert">{currentDetailState === 'not-found' ? 'Journey not found. No routing result can be shown.' : 'Could not load the journey. No routing result can be shown.'}</p>
        {currentDetailState === 'error' && <button className="button" onClick={() => { setDetailState('loading'); setDetailAttempt((n) => n + 1) }}>Retry</button>}
      </>}
    </>
  )

  const video = detail.video
  const mode = simulationMode(run.run_type)
  // Simulations never produce this outcome (BR-032 AC1).
  const unavailable = !mode && detail.final_outcome === 'unavailable_on_youtube'
  const actionTargets = new Set((detail.route_decisions ?? []).flatMap((decision) =>
    decision.actions
      .filter((action) => action.outcome_reason === 'mutation_application_uncertain')
      .map((action) => action.target_playlist_id),
  ))
  const unresolvedMutations = (video.unresolved_mutations ?? []).filter((mutation) => !actionTargets.has(mutation.target_playlist_id))
  // Simulations never continue an earlier decision.
  const continued = mode ? [] : (detail.continued_actions ?? [])
  const noOwnRoutes = (detail.route_decisions ?? []).length === 0
  const local = video.current_local_metadata
  const observedAt = currentLocalObservedAt(local?.source_fetched_at)
  const metadataFallback = video.metadata_context_status === 'context_read_failed'
    ? 'Could not load local video information.'
    : undefined

  const stops = deriveJourney(detail, { simulation: !!mode })
  const hasOwnActions = (detail.route_decisions ?? []).some((d) => (d.actions ?? []).length > 0)
  const title = local?.title_availability === 'current_local' && local.title ? local.title : null
  const sources = sourceSentence({
    titles: title !== null,
    channelNames: local?.channel_name_availability === 'current_local' && local.channel_name != null,
    durations: local?.duration_availability === 'current_local' && local.duration_seconds != null,
  })

  return (
    <>
      <div className="page-header">
        <h1 className="page-title" ref={headingRef} tabIndex={-1}>{mode ? `${mode} journey of ${title ?? 'this video'}` : `Journey of ${title ?? 'this video'}`}</h1>
        {/* The header shows Yu cover art, so the label always credits it (§9.4). */}
        <SourceLabel text={sources ? 'from YouTube · art by YuHaul' : 'art by YuHaul'} details={sources ? `${sources} Cover art is drawn by YuHaul.` : 'Cover art is drawn by YuHaul.'} />
        <Link to={`/runs/${id}`} className="button">
          Back to haul
        </Link>
      </div>
      <YuStage
        ownHaulPage
        haulFailed={run.status === 'failed'}
        illLead={run.status === 'failed' ? [illJourneyLead(run)] : undefined}
        bubbles={journeyBubbles(detail, { simulation: !!mode, title })}
      />
      {mode && <><p>Haul {id}</p><p role="status">{simulationExplanation}</p></>}

      <Panel as="div" className="journey-header">
        {/* No YouTube thumbnail (owner decision 2026-12-11): the video's Yu cover art, as on its postcard (§9.4). */}
        <span className="journey-thumb" aria-hidden="true" data-testid="journey-thumb">
          <CoverArt cover={composeCover(coverInputFor(video, detail.route_decisions))} look={prefs.look} outfit={prefs.seasonalOutfits ? outfitForDate(new Date()) : null} />
        </span>
        <h2 className="section-title">{currentField(local?.title, local?.title_availability, currentLocalUnavailableLabel('title', local?.title_availability))}</h2>
        <div className="journey-outcome">
          <Badge state={detail.processing_state} finalOutcome={detail.final_outcome} mode={run.run_type} />
          {!mode && <span className="journey-muted">
            Processing state: <code>{detail.processing_state}</code>
          </span>}
        </div>
        <p className="journey-muted">
          {local?.channel_name_availability === 'current_local' && local.channel_name != null
            ? `Source channel: ${local.channel_name}`
            : currentLocalUnavailableLabel('channel_name', local?.channel_name_availability)}
        </p>
        <p className="journey-muted"><WatchOnYouTube videoId={video.video_id} title={title} /></p>
        <p className="journey-muted journey-small">Current/local information — not necessarily the information evaluated by this haul.</p>
        {(local?.title_availability === 'current_local' || local?.channel_name_availability === 'current_local' || local?.duration_availability === 'current_local') && observedAt && (
          <p className="journey-muted journey-small">Observed at <time dateTime={observedAt.iso}>{observedAt.text}</time></p>
        )}
        {video.metadata_context_status === 'context_read_failed' && (
          <div role="status" aria-live="polite" className="journey-muted journey-small">
            <span>Could not load local video information. Decision evidence remains available.</span>{' '}
            <button type="button" className="button" onClick={retryLocalContext} disabled={localContextRetrying}>
              {localContextRetrying ? 'Retrying…' : 'Retry local information'}
            </button>
            {localContextRetryError && <span role="alert"> Retry failed. The current/local information remains unavailable.</span>}
          </div>
        )}
        <dl className="metadata-list journey-meta">
          <div>
            <dt>Duration</dt>
            <dd>{local?.duration_availability === 'current_local' && local.duration_seconds != null
              ? local.duration_seconds === 0 ? '0 seconds' : formatDuration(local.duration_seconds)
              : metadataFallback ?? currentLocalUnavailableLabel('duration_seconds', local?.duration_availability)}</dd>
          </div>
          <div>
            <dt>Haul</dt>
            <dd>{id}</dd>
          </div>
          <div>
            <dt>Channel ID</dt>
            <dd>{video.channel_id}</dd>
          </div>
          <div>
            <dt>Video ID</dt>
            <dd>{video.video_id}</dd>
          </div>
        </dl>
      </Panel>

      {unresolvedMutations.length > 0 && (
        <section className="card" aria-label="Unresolved playlist actions" style={{ marginBottom: 16 }}>
          <h2 className="section-title">Unresolved playlist actions</h2>
          <p>Restoring YouTube access does not confirm whether these playlist actions were applied.</p>
          {unresolvedMutations.map((mutation, index) => (
            <div key={`${mutation.action_type}:${mutation.target_playlist_id}:${index}`}>
              <p>Playlist {mutation.target_playlist_id}</p>
              <p>Playlist outcome unknown</p>
              <p>YuHaul cannot confirm whether this playlist action was sent or applied. Repeating it could add the video again, so it remains blocked.</p>
              {mutation.prepared_at && <p>Prepared {formatDateTime(new Date(mutation.prepared_at))} — not an attempt time.</p>}
            </div>
          ))}
          {(detail.route_decisions ?? []).every((decision) => decision.actions.length === 0) && (
            <p>An unresolved playlist action is recorded above; no action outcome was recorded.</p>
          )}
        </section>
      )}

      {mode && <p>These actions were not executed. Accepted means the video matched this simulation's routing rules, not that a playlist was changed.</p>}
      {unavailable ? (
        <p className="journey-muted">{unavailableNoRoutesDetail}</p>
      ) : noOwnRoutes && continued.length > 0 ? (
        <p className="journey-muted">
          No routes were evaluated for this video in this haul. Its routes were decided in {decisionRunList(continued).plural ? 'hauls' : 'haul'} {decisionRunList(continued).text}.
        </p>
      ) : (
        <p className="journey-muted">Routes evaluated in order. Numbers show evaluation sequence.</p>
      )}

      <div className="journey-road">
        <RoadYu />
        <Journey label="Journey">
          {stops.map((stop) => {
            switch (stop.kind) {
              case 'picked-up':
                return (
                  // The run-videos API sends no published time (§13), so the stop has no time line.
                  <JourneyStop key={stop.key} kind="picked-up" heading="Picked up" />
                )
              case 'continued':
                return (
                  <JourneyStop key={stop.key} kind="continued" heading={continuedHeading(stop.runIds)}>
                    <ContinuedGroup runId={id} videoId={video.video_id} actions={continued} />
                  </JourneyStop>
                )
              case 'end':
                return (
                  <JourneyStop key={stop.key} kind="end" heading="End of the road">
                    <p className="journey-plain">{stop.sentence}</p>
                    {unavailable && <p>{unavailableDetailText}</p>}
                    {!mode && video.error_message && (
                      <div className="journey-error">
                        {diagCode(video.error_message) === ORIGINAL_DECISION_UNAVAILABLE ? (
                          originalDecisionUnavailable.videoReason
                        ) : (
                          <FailureReason message={video.error_message} subject={title ?? video.video_id} run={{ kind: 'own' }} />
                        )}
                      </div>
                    )}
                    {!mode && !video.error_message && video.error_message_unavailable && (
                      <p className="journey-muted">An error reason was recorded for this video, but it cannot be displayed safely.</p>
                    )}
                    {unavailable ? (
                      <p className="journey-muted">{unavailableNoAction}</p>
                    ) : !hasOwnActions && continued.length === 0 ? (
                      <p className="journey-muted">{mode ? 'No simulated actions recorded for this video.' : 'No action outcomes recorded for this video.'}</p>
                    ) : null}
                  </JourneyStop>
                )
              default:
                if ('videoDeferred' in stop) {
                  return (
                    <JourneyStop key={stop.key} kind="waiting" heading="Waiting in the holding bay">
                      <p className="journey-muted">Deferred reason: {video.deferred_reason}</p>
                    </JourneyStop>
                  )
                }
                return (
                  <JourneyStop key={stop.key} kind={stop.kind} heading={<RouteHeading decision={stop.decision} number={stop.number} phrase={stop.phrase} />}>
                    <RouteEvidence decision={stop.decision} simulation={!!mode} />
                  </JourneyStop>
                )
            }
          })}
        </Journey>
      </div>
    </>
  )
}
