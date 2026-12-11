// The cover art's inputs (§9.1 "Inputs"): the held title and channel name
// (an unavailable one counts as empty), the names of the routes whose
// addition succeeded, and the video ID as the seed. Nothing else is read.
import { heldText } from '../../lib/current-local-metadata'
import type { RouteDecision, RouteDecisionSummary, VideoOutcome } from '../../types'
import type { CoverInput } from './compose'

const byOrder = <T extends RouteDecisionSummary>(ds: readonly T[]) => [...ds].sort((a, b) => a.evaluation_order - b.evaluation_order)

/** Route decisions whose playlist addition succeeded, in evaluation order (list facts). */
export function succeededRoutes(v: VideoOutcome): RouteDecisionSummary[] {
  return byOrder(v.route_decisions ?? []).filter((d) => (d.action_counts?.succeeded ?? 0) >= 1)
}

// `decisions`: the Journey's full decisions, whose actions carry the outcome
// when the list facts are not present.
export function coverInputFor(v: VideoOutcome, decisions?: readonly RouteDecision[]): CoverInput {
  const routes = v.route_decisions?.some((d) => d.action_counts)
    ? succeededRoutes(v)
    : byOrder(decisions ?? []).filter((d) => d.actions.some((a) => a.outcome === 'succeeded'))
  return {
    videoId: v.video_id,
    title: heldText(v.current_local_metadata, 'title') ?? '',
    channel: heldText(v.current_local_metadata, 'channel_name') ?? '',
    routes: routes.map((d) => d.route_name).filter(Boolean),
  }
}
