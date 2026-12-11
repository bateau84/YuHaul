import { describe, expect, it } from 'vitest'
import type { CausalExclusion, RouteDecisionSummary, VideoOutcome } from '../types'
import { outcomeUnknownLine, rowReason, reasonText } from './video-row'

// Admin design, "Run Detail — Simplified Video Outcomes List" (the short reason
// by outcome and its special cases); ARS-008 consumer rule for Delivered;
// OC-005 Guarantee 8 rulings (a) and (b).

const zero = { succeeded: 0, failed: 0, deferred: 0, not_attempted: 0 }

function route(n: number, over: Partial<RouteDecisionSummary> = {}): RouteDecisionSummary {
  const id = `${n}${n}${n}${n}aaaa-0000-0000-0000-000000000000`
  return {
    id, route_id: id, route_name: `Route ${n}`, route_name_source: 'run_snapshot',
    evaluation_order: n, decision: 'matched', action_counts: { ...zero }, ...over,
  }
}

const rule = (value: string, extra: Partial<CausalExclusion> = {}): CausalExclusion => ({
  status: 'available', config_version_id: 4, exclusion_index: 0, semantics_version: 1,
  exclusion_type: 'word', field: 'title', comparison: 'lowercase_substring',
  configured_value: value, configured_value_status: 'available', matched: true,
  compared_input_status: 'unavailable', ...extra,
})

const excluded = (n: number, cause: CausalExclusion | null = rule(`word${n}`)) =>
  route(n, { decision: 'skipped', skip_reason: 'exclusion', causal_exclusion: cause })

function video(final_outcome: VideoOutcome['final_outcome'], over: Partial<VideoOutcome> = {}): VideoOutcome {
  return {
    id: 1, video_id: 'vid', channel_id: 'c', processing_state: 'completed', final_outcome,
    route_decisions: [], continued_decision_run_ids: [], unresolved_mutations: [], ...over,
  }
}

const text = (v: VideoOutcome, simulation = false) => reasonText(rowReason(v, { simulation }))

describe('Delivered (ARS-008 consumer rule)', () => {
  it('names only routes with a recorded success, in evaluation order', () => {
    const v = video('accepted', { route_decisions: [
      route(2, { action_counts: { ...zero, succeeded: 1 } }),
      route(1, { action_counts: { ...zero, failed: 1 } }),
      route(3, { action_counts: { ...zero, deferred: 1 } }),
      route(4, { action_counts: { ...zero, not_attempted: 1 } }),
      route(5, { action_counts: { ...zero, succeeded: 2 } }),
    ] })
    expect(text(v)).toBe('to Route 2 (2222aaaa), Route 5 (5555aaaa)')
  })

  it('names two and counts the rest as "+n more"', () => {
    const ok = { ...zero, succeeded: 1 }
    const v = video('accepted', { route_decisions: [route(3, { action_counts: ok }), route(1, { action_counts: ok }), route(2, { action_counts: ok })] })
    expect(text(v)).toBe('to Route 1 (1111aaaa), Route 2 (2222aaaa) +1 more')
  })

  it('never names a route listed only in unresolved_mutations', () => {
    const v = video('accepted', {
      route_decisions: [route(1), route(2, { action_counts: { ...zero, succeeded: 1 } })],
      unresolved_mutations: [{ action_type: 'add_to_playlist', target_playlist_id: 'PL1', application_state: 'unknown' }],
    })
    expect(text(v)).toBe('to Route 2 (2222aaaa)')
  })

  it("says it continues an earlier haul's decision and names no route", () => {
    expect(text(video('accepted', { continued_decision_run_ids: [40] }))).toBe("continues haul 40's decision")
    expect(text(video('accepted', {
      continued_decision_run_ids: [40],
      route_decisions: [route(1, { action_counts: { ...zero, succeeded: 1 } })],
    }))).toBe("continues haul 40's decision")
  })

  it('names every continued haul in ascending order', () => {
    expect(text(video('accepted', { continued_decision_run_ids: [40, 41] }))).toBe('continues decisions of hauls 40 and 41')
    expect(text(video('accepted', { continued_decision_run_ids: [12, 40, 41] }))).toBe('continues decisions of hauls 12, 40 and 41')
  })

  it('claims nothing when no addition succeeded in this haul', () => {
    const r = rowReason(video('accepted', { route_decisions: [route(1, { action_counts: { ...zero, not_attempted: 1 } })] }), { simulation: false })
    expect(reasonText(r)).toBe('no playlist addition recorded in this haul')
    expect(r).toMatchObject({ muted: true })
  })

  it.each([
    ['route_decisions absent', { route_decisions: undefined }],
    ['continued_decision_run_ids absent', { continued_decision_run_ids: undefined, route_decisions: [route(1, { action_counts: { ...zero, succeeded: 1 } })] }],
    ['action_counts absent', { route_decisions: [route(1, { action_counts: undefined })] }],
  ])('an older server (%s) names no route and no continuation', (_name, over) => {
    const r = rowReason(video('accepted', over), { simulation: false })
    expect(reasonText(r)).toBe('route details unavailable in this list')
    expect(r).toMatchObject({ muted: true })
  })

  it('a simulation says "would go to" for matched routes with a simulated addition, never "to"', () => {
    const v = video('accepted', { route_decisions: [
      route(1, { action_counts: { ...zero, not_attempted: 1 } }),
      route(2), // shared target: no row
      route(3, { decision: 'not_matched' }),
    ] })
    expect(text(v, true)).toBe('would go to Route 1 (1111aaaa)')
  })

  it('labels a current route name and an unavailable one', () => {
    const ok = { ...zero, succeeded: 1 }
    const v = video('accepted', { route_decisions: [
      route(1, { route_name_source: 'current_local', action_counts: ok }),
      route(2, { route_name_source: 'unavailable', action_counts: ok }),
    ] })
    expect(text(v)).toBe('to Route 1 (current name, 1111aaaa), Route name unavailable (2222aaaa)')
  })
})

describe('Turned away (OC-005 Guarantee 8, ruling b)', () => {
  it('"no route matched" only when every recorded decision is a condition non-match', () => {
    expect(text(video('rejected', { route_decisions: [route(1, { decision: 'not_matched' }), route(2, { decision: 'not_matched' })] }))).toBe('no route matched')
  })

  it.each([
    ['an exclusion skip', [route(1, { decision: 'not_matched' }), excluded(2)]],
    ['a generic legacy exclusion', [route(1, { decision: 'not_matched' }), excluded(2, null)]],
    ['a parked route', [route(1, { decision: 'not_matched' }), route(2, { decision: 'skipped', skip_reason: 'disabled' })]],
    ['no recorded decision', []],
  ])('otherwise "no route took it" (%s)', (_name, decisions) => {
    expect(text(video('rejected', { route_decisions: decisions as RouteDecisionSummary[] }))).toBe('no route took it')
  })

  it('an older server without route_decisions says "no route took it"', () => {
    expect(text(video('rejected', { route_decisions: undefined }))).toBe('no route took it')
  })

  it('a simulation uses the same words', () => {
    expect(text(video('rejected', { route_decisions: [route(1, { decision: 'not_matched' })] }), true)).toBe('no route matched')
  })
})

describe('Holding bay, Returned, Unavailable, Not evaluated', () => {
  it.each([
    ['quota_exhausted', 'YouTube quota used up'],
    ['api_rate_limited', 'YouTube asked YuHaul to slow down'],
    ['authorization_pending', 'Waiting for YouTube access'],
    ['metadata_unavailable', "video details weren't available"],
    ['temporary_unavailable', 'a temporary problem'],
    ['stopped_by_user', 'waiting for a later haul'],
    ['discovery_processing_pending', 'waiting for a later haul'],
    [undefined, 'waiting for a later haul'],
  ])('Holding bay with %s reads "%s"', (reason, expected) => {
    expect(text(video('deferred', { deferred_reason: reason }))).toBe(expected)
  })

  it('Returned with an unresolved addition says "Playlist outcome unknown"', () => {
    expect(text(video('failed', { unresolved_mutations: [{ action_type: 'add_to_playlist', target_playlist_id: 'PL', application_state: 'unknown' }] }))).toBe('Playlist outcome unknown')
  })

  it('Returned otherwise names a category, never error text', () => {
    expect(text(video('failed', { error_message: 'secret provider text' }))).toBe("a playlist addition didn't succeed")
  })

  it('Unavailable on YouTube uses the accepted sentence', () => {
    expect(text(video('unavailable_on_youtube'))).toBe('YouTube did not return this video.')
  })

  it('Not evaluated without route decisions was not reached', () => {
    expect(text(video('not_yet_evaluated'))).toBe('not reached in this haul')
    expect(text(video('not_yet_evaluated'), true)).toBe('not reached in this haul')
  })

  it('Not evaluated with a matched route names it and says it was not finished', () => {
    expect(text(video('not_yet_evaluated', { route_decisions: [route(2), route(1, { decision: 'not_matched' })] }))).toBe('matched Route 2 (2222aaaa), not finished in this haul')
    expect(text(video('not_yet_evaluated', { route_decisions: [route(3), route(2)] }))).toBe('matched Route 2 (2222aaaa) +1 more, not finished in this haul')
  })

  it('Not evaluated with decisions but no match is not finished', () => {
    expect(text(video('not_yet_evaluated', { route_decisions: [route(1, { decision: 'not_matched' })] }))).toBe('not finished in this haul')
  })

  it('Not evaluated from an older server shows the chip alone', () => {
    expect(rowReason(video('not_yet_evaluated', { route_decisions: undefined }), { simulation: false })).toBeNull()
  })

  it('an unknown or missing outcome gets no reason', () => {
    expect(rowReason(video(null), { simulation: false })).toBeNull()
  })
})

describe('No entry (OC-005 Guarantee 8, ruling a)', () => {
  it('one excluded route: route and rule, no count and no disclosure', () => {
    const r = rowReason(video('excluded', { route_decisions: [route(1, { decision: 'not_matched' }), excluded(2)] }), { simulation: false })
    expect(reasonText(r)).toBe('Route 2 (2222aaaa): title contains “word2” (any case)')
    expect(r).toMatchObject({ kind: 'exclusion', more: 0 })
  })

  it.each([[2, 1], [4, 3]])('%i excluded routes show the first and an exact "+%i more"', (n, more) => {
    const decisions = Array.from({ length: n }, (_, i) => excluded(n - i)) // reverse order on the wire
    const r = rowReason(video('excluded', { route_decisions: [route(9, { decision: 'not_matched' }), ...decisions] }), { simulation: false })
    expect(reasonText(r)).toBe(`Route 1 (1111aaaa): title contains “word1” (any case) (+${more} more ${more === 1 ? 'route' : 'routes'})`)
    if (r?.kind !== 'exclusion') throw new Error('expected an exclusion reason')
    expect(r.all.map((line) => line.label)).toEqual(Array.from({ length: n }, (_, i) => `Route ${i + 1} (${`${i + 1}`.repeat(4)}aaaa)`))
  })

  it('hidden routes keep their incomplete states', () => {
    const r = rowReason(video('excluded', { route_decisions: [
      excluded(1),
      excluded(2, rule('x', { status: 'not_recorded' })),
      excluded(3, rule('x', { status: 'definition_unavailable' })),
      excluded(4, null),
    ] }), { simulation: false })
    if (r?.kind !== 'exclusion') throw new Error('expected an exclusion reason')
    expect(r.all.map((line) => line.rule.visible)).toEqual([
      'title contains “word1” (any case)',
      'rule unavailable (record incomplete)',
      'rule definition unavailable (record incomplete)',
      'rule unavailable (record incomplete)',
    ])
  })

  it('an incomplete first rule keeps its compact wording', () => {
    expect(text(video('excluded', { route_decisions: [excluded(1, null)] }))).toBe('Route 1 (1111aaaa): rule unavailable (record incomplete)')
  })

  it.each([
    ['route_decisions absent', undefined],
    ['no exclusion decision in the array', [route(1, { decision: 'not_matched' })]],
  ])('%s: no count, no disclosure, the incomplete wording', (_name, decisions) => {
    const r = rowReason(video('excluded', { route_decisions: decisions }), { simulation: false })
    expect(reasonText(r)).toBe('route details unavailable in this list')
    expect(r).toMatchObject({ kind: 'text', muted: true })
  })

  it('the spoken form never contains the symbols', () => {
    const r = rowReason(video('excluded', { route_decisions: [excluded(1, rule('75', { exclusion_type: 'duration_min', field: 'duration_seconds', comparison: 'strict_less_than' }))] }), { simulation: false })
    if (r?.kind !== 'exclusion') throw new Error('expected an exclusion reason')
    expect(r.all[0].rule).toEqual({ visible: 'duration < 75 s', spoken: 'duration less than 75 seconds' })
  })
})

describe('Playlist outcome unknown on any row', () => {
  const unresolved = [{ action_type: 'add_to_playlist' as const, target_playlist_id: 'PL', application_state: 'unknown' as const }]
  it.each(['not_yet_evaluated', 'accepted', 'rejected', 'excluded', 'deferred'] as const)('shows the line on %s', (outcome) => {
    expect(outcomeUnknownLine(video(outcome, { unresolved_mutations: unresolved }))).toBe(true)
  })
  it('does not repeat it on a Returned row whose reason already says it', () => {
    expect(outcomeUnknownLine(video('failed', { unresolved_mutations: unresolved }))).toBe(false)
  })
  it('is absent without an unresolved addition', () => {
    expect(outcomeUnknownLine(video('not_yet_evaluated'))).toBe(false)
  })
})
