import type { RouteDecisionSummary, VideoOutcome } from '../types'
import { exclusionReason, routeLabel, type Piece } from './route-line'
import { heldText } from './current-local-metadata'

// The one short reason on a haul's "Video outcomes" row (admin design, "Run
// Detail — Simplified Video Outcomes List"). Reasons come only from recorded
// values and registered codes, never from message text. Delivered follows
// ARS-008's consumer rule; Turned away and No entry follow OC-005 Guarantee 8
// rulings (b) and (a).

export interface ExclusionLine {
  decision: RouteDecisionSummary
  label: string
  rule: Piece
}

export type RowReason =
  | { kind: 'text'; text: string; muted?: boolean }
  | { kind: 'routes'; prefix: 'to' | 'would go to' | 'matched'; routes: RouteDecisionSummary[]; more: number; suffix?: string }
  // `all` holds every excluded route in evaluation order; `more` = all - 1.
  | { kind: 'exclusion'; all: ExclusionLine[]; more: number }

const DELIVERED_NAMED = 2

// The haul-level run-video deferral reasons (ARS-019), not the Deferred
// tab's queue reasons.
const deferredReasons: Record<string, string> = {
  quota_exhausted: 'YouTube quota used up',
  api_rate_limited: 'YouTube asked YuHaul to slow down',
  authorization_pending: 'Waiting for YouTube access',
  metadata_unavailable: "video details weren't available",
  temporary_unavailable: 'a temporary problem',
}

const text = (t: string, muted = false): RowReason => (muted ? { kind: 'text', text: t, muted } : { kind: 'text', text: t })
const unavailableInList = () => text('route details unavailable in this list', true)

const byOrder = (decisions: RouteDecisionSummary[]) => [...decisions].sort((a, b) => a.evaluation_order - b.evaluation_order)

function andList(items: Array<string | number>): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function delivered(v: VideoOutcome, simulation: boolean): RowReason {
  const decisions = v.route_decisions
  const continued = v.continued_decision_run_ids
  if (!decisions || !continued || decisions.some((d) => !d.action_counts)) return unavailableInList()
  if (continued.length === 1) return text(`continues haul ${continued[0]}'s decision`)
  if (continued.length > 1) return text(`continues decisions of hauls ${andList(continued)}`)
  const named = byOrder(decisions).filter((d) => simulation
    ? d.decision === 'matched' && d.action_counts!.not_attempted >= 1
    : d.action_counts!.succeeded >= 1)
  if (named.length === 0) return text('no playlist addition recorded in this haul', true)
  return {
    kind: 'routes',
    prefix: simulation ? 'would go to' : 'to',
    routes: named.slice(0, DELIVERED_NAMED),
    more: Math.max(0, named.length - DELIVERED_NAMED),
  }
}

// A haul stopped after routing leaves matched videos Not evaluated, so "not
// reached" is said only when no route decision is recorded.
function notEvaluated(v: VideoOutcome): RowReason | null {
  if (!v.route_decisions) return null
  if (v.route_decisions.length === 0) return text('not reached in this haul')
  const matched = byOrder(v.route_decisions).filter((d) => d.decision === 'matched')
  if (matched.length === 0) return text('not finished in this haul')
  return { kind: 'routes', prefix: 'matched', routes: matched.slice(0, 1), more: matched.length - 1, suffix: ', not finished in this haul' }
}

function turnedAway(v: VideoOutcome): RowReason {
  const decisions = v.route_decisions ?? []
  const allNonMatch = decisions.length > 0 && decisions.every((d) => d.decision === 'not_matched')
  return text(allNonMatch ? 'no route matched' : 'no route took it')
}

function noEntry(v: VideoOutcome): RowReason {
  if (!v.route_decisions) return unavailableInList()
  const all = byOrder(v.route_decisions)
    .filter((d) => d.decision === 'skipped' && d.skip_reason === 'exclusion')
    .map((d) => ({ decision: d, label: routeLabel(d), rule: exclusionReason(d.causal_exclusion) }))
  // An excluded outcome with no exclusion decision cannot be shown complete.
  if (all.length === 0) return unavailableInList()
  return { kind: 'exclusion', all, more: all.length - 1 }
}

export function rowReason(v: VideoOutcome, { simulation }: { simulation: boolean }): RowReason | null {
  switch (v.final_outcome) {
    case 'accepted': return delivered(v, simulation)
    case 'rejected': return turnedAway(v)
    case 'excluded': return noEntry(v)
    case 'deferred': return text((v.deferred_reason && deferredReasons[v.deferred_reason]) || 'waiting for a later haul')
    case 'failed': return text(v.unresolved_mutations?.length ? 'Playlist outcome unknown' : "a playlist addition didn't succeed")
    case 'unavailable_on_youtube': return text('YouTube did not return this video.')
    case 'not_yet_evaluated': return notEvaluated(v)
    default: return null
  }
}

export const moreRoutes = (n: number) => `(+${n} more ${n === 1 ? 'route' : 'routes'})`

// "Playlist outcome unknown" as a second line on any row with an unresolved
// addition, except a Returned row whose reason already says it.
export function outcomeUnknownLine(v: VideoOutcome): boolean {
  return Boolean(v.unresolved_mutations?.length) && v.final_outcome !== 'failed'
}

// The reason as one visible line, for tests and accessible summaries.
export function reasonText(r: RowReason | null): string {
  if (!r) return ''
  switch (r.kind) {
    case 'text': return r.text
    case 'routes': return `${r.prefix} ${r.routes.map(routeLabel).join(', ')}${r.more ? ` +${r.more} more` : ''}${r.suffix ?? ''}`
    case 'exclusion': {
      const first = r.all[0]
      return `${first.label}: ${first.rule.visible}${r.more ? ` ${moreRoutes(r.more)}` : ''}`
    }
  }
}

/** The video IDs on this page whose display title another row also shows. */
export function repeatedTitleIds(videos: VideoOutcome[]): Set<string> {
  const byTitle = new Map<string, string[]>()
  for (const v of videos) {
    const t = heldText(v.current_local_metadata, 'title')
    if (t) byTitle.set(t, [...(byTitle.get(t) ?? []), v.video_id])
  }
  return new Set([...byTitle.values()].filter((ids) => ids.length > 1).flat())
}
