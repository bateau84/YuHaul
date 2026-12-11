// The Journey road (Depot Board design §9.4): one stop per recorded decision,
// in evaluation order, derived purely from the recorded Decision Detail.
import type { DecisionDetail, RouteDecision, VideoFinalOutcome, ConditionAudit } from '../types'
import type { BubbleData } from '../yu/speech'
import type { JourneyStopKind } from '../components/ui'
import { routeLabel } from './route'

export type JourneyStopModel =
  | { kind: 'picked-up'; key: string }
  | { kind: 'matched' | 'no-match' | 'no-entry' | 'skipped' | 'waiting'; key: string; number: number; phrase: string; decision: RouteDecision }
  | { kind: 'waiting'; key: string; videoDeferred: true }
  | { kind: 'continued'; key: string; runIds: number[] }
  | { kind: 'end'; key: string; sentence: string }

export interface JourneyOptions {
  // Simulations never continue earlier decisions and never end as unavailable.
  simulation: boolean
}

// Route stop kind and heading phrase for one recorded route decision.
export function routeStop(decision: RouteDecision): { kind: Exclude<JourneyStopKind, 'picked-up' | 'continued' | 'end'>; phrase: string } {
  switch (decision.decision) {
    case 'matched': return { kind: 'matched', phrase: 'matched' }
    case 'not_matched': return { kind: 'no-match', phrase: "didn't match" }
    case 'deferred': return { kind: 'waiting', phrase: 'waiting (deferred)' }
    case 'skipped':
      if (decision.skip_reason === 'exclusion') return { kind: 'no-entry', phrase: 'no entry' }
      if (decision.skip_reason === 'final_route_matched') return { kind: 'skipped', phrase: 'skipped, an earlier last-stop route added it' }
      if (decision.skip_reason === 'disabled') return { kind: 'skipped', phrase: 'skipped, route parked' }
      return { kind: 'skipped', phrase: 'skipped' }
    default: return { kind: 'skipped', phrase: String(decision.decision) }
  }
}

const endSentences: Record<VideoFinalOutcome, string> = {
  accepted: 'Delivered. Playlist results are shown at each matched stop.',
  rejected: 'Turned away. Nothing was added to any playlist.',
  excluded: 'No entry. Nothing was added to any playlist.',
  deferred: 'Waiting in the holding bay (deferred).',
  failed: 'Stopped by a failure.',
  unavailable_on_youtube: 'Unavailable on YouTube.',
  not_yet_evaluated: 'Not evaluated yet.',
}

const simulationEndSentences: Partial<Record<VideoFinalOutcome, string>> = {
  accepted: 'Would have been delivered. This was a simulation; no playlist was changed.',
  rejected: 'Would have been turned away. This was a simulation; no playlist was changed.',
  excluded: 'Would have had no entry. This was a simulation; no playlist was changed.',
}

const joinWords = (words: string[]) =>
  words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`

const roadOrder = (detail: DecisionDetail) =>
  [...(detail.route_decisions ?? [])].sort((a, b) => a.evaluation_order - b.evaluation_order)

// "the playlist of route 01 · New Discoveries (11111111)" for each matched
// route that added the video in this haul, numbered as on the road. Playlist
// names are not used: reading them would spend YouTube quota (§9.4).
function addedByRoutes(detail: DecisionDetail): string[] {
  return roadOrder(detail).flatMap((d, i) => {
    if (d.decision !== 'matched') return []
    const n = new Set((d.actions ?? []).filter((a) => a.outcome === 'succeeded').map((a) => a.target_playlist_id)).size
    if (n === 0) return []
    return [`the ${n === 1 ? 'playlist' : 'playlists'} of route ${String(i + 1).padStart(2, '0')} · ${routeLabel(d.route_name, d.route_id)}`]
  })
}

export function endSentence(detail: DecisionDetail, opts: JourneyOptions): string {
  const outcome = detail.final_outcome
  if (!opts.simulation && (detail.processing_state === 'discovered' || detail.processing_state === 'evaluating')) return 'Still on the road.'
  if (!outcome) return 'The outcome is unavailable.'
  if (opts.simulation) return simulationEndSentences[outcome] ?? endSentences[outcome]
  if (outcome === 'accepted') {
    const added = addedByRoutes(detail)
    if (added.length > 0) return `Added to ${joinWords(added)}.`
  }
  return endSentences[outcome]
}

export function deriveJourney(detail: DecisionDetail, opts: JourneyOptions): JourneyStopModel[] {
  const unavailable = !opts.simulation && detail.final_outcome === 'unavailable_on_youtube'
  const stops: JourneyStopModel[] = [{ kind: 'picked-up', key: 'picked-up' }]
  if (!unavailable) {
    const ordered = roadOrder(detail)
    ordered.forEach((decision, i) => {
      const { kind, phrase } = routeStop(decision)
      stops.push({ kind, key: `route-${decision.id}`, number: i + 1, phrase, decision })
    })
  }
  if (!opts.simulation && detail.video.deferred_reason) stops.push({ kind: 'waiting', key: 'video-deferred', videoDeferred: true })
  const continued = opts.simulation || unavailable ? [] : (detail.continued_actions ?? [])
  if (continued.length > 0) stops.push({ kind: 'continued', key: 'continued', runIds: [...new Set(continued.map((a) => a.decision_run_id))] })
  stops.push({ kind: 'end', key: 'end', sentence: endSentence(detail, opts) })
  return stops
}

// "1", "1 and 5", "1, 3 and 5".
export function joinIds(ids: number[]): string {
  if (ids.length <= 1) return String(ids[0] ?? '')
  return `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`
}

export function continuedHeading(runIds: number[]): string {
  return runIds.length > 1 ? `Continues hauls ${joinIds(runIds)}'s decisions` : `Continues haul ${joinIds(runIds)}'s decision`
}

const outcomePhrases: Partial<Record<VideoFinalOutcome, string>> = {
  accepted: 'was delivered',
  excluded: 'had no entry',
  deferred: 'is waiting in the holding bay',
  failed: 'was stopped by a failure',
  unavailable_on_youtube: 'is unavailable on YouTube',
  not_yet_evaluated: 'has not been evaluated yet',
}

const simulationPhrases: Partial<Record<VideoFinalOutcome, string>> = {
  accepted: 'would have been delivered in this simulation',
  excluded: 'would have had no entry in this simulation',
}

// Turned away and Not evaluated follow the recorded decisions, as on the list
// (OC-005 Guarantee 8 ruling b; admin design, "Journey headline follows the
// same rules"): "no route matched" only when every decision is a condition
// non-match, and "not evaluated yet" only when no decision is recorded.
function recordedPhrase(detail: DecisionDetail, outcome: VideoFinalOutcome, simulation: boolean): string | undefined {
  const decisions = detail.route_decisions ?? []
  if (outcome === 'rejected') {
    const cause = decisions.length > 0 && decisions.every((d) => d.decision === 'not_matched') ? 'no route matched' : 'no route took it'
    return simulation ? `would have been turned away in this simulation: ${cause}` : `was turned away: ${cause}`
  }
  if (outcome === 'not_yet_evaluated' && decisions.length > 0) {
    return simulation ? 'was not finished in this simulation' : 'was not finished in this haul'
  }
  return undefined
}

// The near miss (§7): only when exactly one route had two or more conditions
// and failed exactly one of them (all its other conditions passed). A route
// with a single failed condition says nothing about being close.
export function cameClosest(detail: DecisionDetail): { decision: RouteDecision; audit: ConditionAudit } | null {
  const nearMisses = (detail.route_decisions ?? []).flatMap((decision) => {
    if (decision.decision !== 'not_matched') return []
    const audits = decision.condition_audits ?? []
    if (audits.length < 2) return []
    const failed = audits.filter((a) => !a.matched)
    return failed.length === 1 ? [{ decision, audit: failed[0] }] : []
  })
  return nearMisses.length === 1 ? nearMisses[0] : null
}

const plainFields: Record<string, string> = {
  title: 'title',
  channel_id: 'channel ID',
  channel_name: 'channel name',
  description: 'description',
  duration_seconds: 'duration',
}

const plainOperators: Record<string, string> = {
  contains: 'contains',
  equals: 'equals',
  starts_with: 'starts with',
  ends_with: 'ends with',
  matches_regex: 'matches the pattern',
  greater_than: 'more than',
  gt: 'more than',
  less_than: 'less than',
  lt: 'less than',
  between: 'between',
}

const durationOperators: Record<string, string> = {
  greater_than: 'longer than',
  gt: 'longer than',
  less_than: 'shorter than',
  lt: 'shorter than',
  equals: 'exactly',
  between: 'between',
}

// "600" → "10 min", "400" → "6 min 40 s", "45" → "45 s". Non-numbers stay as recorded.
export function plainDuration(raw: string): string {
  const s = Number(raw.trim())
  if (raw.trim() === '' || !Number.isFinite(s)) return raw
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const rest = s % 60
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`
}

const humanize = (name: string) => name.replace(/_/g, ' ')

// A condition in plain words, never raw field or operator names:
// "duration longer than 10 min", 'title contains "music"'.
export function plainCondition(field: string, operator: string, value: string): string {
  const f = plainFields[field] ?? humanize(field)
  if (field === 'duration_seconds') {
    const op = durationOperators[operator] ?? plainOperators[operator] ?? humanize(operator)
    if (operator === 'between') {
      const [lo = '', hi = ''] = value.split(',')
      return `${f} between ${plainDuration(lo)} and ${plainDuration(hi)}`
    }
    return `${f} ${op} ${plainDuration(value)}`
  }
  const op = plainOperators[operator] ?? humanize(operator)
  if (operator === 'between') {
    const [lo = '', hi = ''] = value.split(',')
    return `${f} between ${lo.trim()} and ${hi.trim()}`
  }
  return `${f} ${op} "${value}"`
}

// Recorded duration as a clock reading: "400" → "6:40", "3725" → "1:02:05".
function clockDuration(raw: string): string {
  const s = Number(raw.trim())
  if (raw.trim() === '' || !Number.isInteger(s) || s < 0) return raw
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

// One condition-audit row in plain words (§9.4):
// "Duration longer than 10 min → no (6:40)".
export function evidenceRow(audit: ConditionAudit): string {
  const condition = plainCondition(audit.field, audit.operator, audit.expected_value)
  let text = `${condition.charAt(0).toUpperCase()}${condition.slice(1)} → ${audit.matched ? 'yes' : 'no'}`
  if (audit.actual_value !== undefined && audit.actual_value !== null) {
    text += audit.field === 'duration_seconds' ? ` (${clockDuration(audit.actual_value)})` : ` ("${audit.actual_value}")`
  }
  return text
}

// Yu's Journey bubble (§7): "{title} {outcome phrase}." plus the near miss.
export function journeyBubbles(detail: DecisionDetail, opts: JourneyOptions & { title: string | null }): BubbleData[] {
  const outcome = detail.final_outcome
  const subject = opts.title ?? 'This video'
  const inProgress = !opts.simulation && (detail.processing_state === 'discovered' || detail.processing_state === 'evaluating')
  const phrase = inProgress
    ? 'is still on the road'
    : !outcome
      ? 'has no recorded outcome'
      : recordedPhrase(detail, outcome, opts.simulation) ?? (opts.simulation ? simulationPhrases[outcome] : undefined) ?? outcomePhrases[outcome]
  let text = `${subject} ${phrase}.`
  const near = !inProgress && outcome === 'rejected' ? cameClosest(detail) : null
  if (!near) return [{ text }]
  const { decision, audit } = near
  text += ` It came closest on ${decision.route_name}: ${plainCondition(audit.field, audit.operator, audit.expected_value)} was not met.`
  return [{ text, actions: [{ label: `Open ${decision.route_name}'s sheet`, to: `/routes/${decision.route_id}` }] }]
}
