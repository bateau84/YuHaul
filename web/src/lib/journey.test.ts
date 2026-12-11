import { describe, it, expect } from 'vitest'
import { cameClosest, continuedHeading, deriveJourney, endSentence, evidenceRow, journeyBubbles, plainCondition } from './journey'
import type { ConditionAudit, DecisionDetail, RouteDecision } from '../types'

const audit = (id: number, matched: boolean, field = 'duration_seconds', operator = 'gt', expected_value = '600'): ConditionAudit =>
  ({ id, condition_index: id, field, operator, expected_value, matched })

const route = (n: number, over: Partial<RouteDecision> = {}): RouteDecision => ({
  id: `r${n}`, route_id: `r${n}`, route_name: `Route ${n}`, evaluation_order: n,
  decision: 'not_matched', condition_audits: [], actions: [], ...over,
})

const detail = (over: Partial<DecisionDetail> = {}, video: Partial<DecisionDetail['video']> = {}): DecisionDetail => ({
  video: { id: 1, video_id: 'v1', channel_id: 'c1', processing_state: 'completed', final_outcome: 'rejected', ...video },
  processing_state: 'completed',
  final_outcome: 'rejected',
  route_decisions: [],
  continued_actions: [],
  ...over,
})

const kinds = (d: DecisionDetail, simulation = false) =>
  deriveJourney(d, { simulation }).map((s) => ('phrase' in s ? `${s.kind}:${s.phrase}` : s.kind))

describe('deriveJourney', () => {
  it('maps every route decision to its stop kind, in evaluation order, between picked up and the end', () => {
    const d = detail({
      final_outcome: 'accepted',
      route_decisions: [
        route(7, { decision: 'skipped', skip_reason: 'disabled' }),
        route(1, { decision: 'matched' }),
        route(2, { decision: 'not_matched' }),
        route(3, { decision: 'skipped', skip_reason: 'exclusion' }),
        route(4, { decision: 'skipped', skip_reason: 'final_route_matched' }),
        route(5, { decision: 'deferred' }),
      ],
    })
    expect(kinds(d)).toEqual([
      'picked-up',
      'matched:matched',
      "no-match:didn't match",
      'no-entry:no entry',
      'skipped:skipped, an earlier last-stop route added it',
      'waiting:waiting (deferred)',
      'skipped:skipped, route parked',
      'end',
    ])
    const stops = deriveJourney(d, { simulation: false })
    expect(stops[0]).toEqual({ kind: 'picked-up', key: 'picked-up' })
    expect(stops.slice(1, -1).map((s) => ('number' in s ? s.number : null))).toEqual([1, 2, 3, 4, 5, 6])
    expect(stops.at(-1)).toEqual({ kind: 'end', key: 'end', sentence: 'Delivered. Playlist results are shown at each matched stop.' })
  })

  it('adds a waiting stop for a production deferral with a reason, but not in a simulation', () => {
    const d = detail({ final_outcome: 'deferred' }, { deferred_reason: 'quota_exhausted' })
    expect(kinds(d)).toEqual(['picked-up', 'waiting', 'end'])
    expect(deriveJourney(d, { simulation: false }).at(-1)).toMatchObject({ sentence: 'Waiting in the holding bay (deferred).' })
    expect(kinds(d, true)).toEqual(['picked-up', 'end'])
  })

  it('adds one continued stop naming the earlier hauls, production only', () => {
    const action = { id: 0, action_type: 'add_to_playlist', target_playlist_id: 'PL', outcome: 'succeeded', route_decision_id: 1, route_id: 'r1', route_name: null } as const
    const d = detail({ continued_actions: [{ ...action, decision_run_id: 1 }, { ...action, decision_run_id: 5 }, { ...action, decision_run_id: 1 }] })
    const stops = deriveJourney(d, { simulation: false })
    expect(stops.map((s) => s.kind)).toEqual(['picked-up', 'continued', 'end'])
    expect(stops[1]).toMatchObject({ runIds: [1, 5] })
    expect(kinds(d, true)).toEqual(['picked-up', 'end'])
    expect(continuedHeading([1])).toBe("Continues haul 1's decision")
    expect(continuedHeading([1, 5])).toBe("Continues hauls 1 and 5's decisions")
  })

  it('shows no route stops for a video unavailable on YouTube', () => {
    const d = detail({ final_outcome: 'unavailable_on_youtube', route_decisions: [route(1)] })
    expect(kinds(d)).toEqual(['picked-up', 'end'])
  })

  it.each([
    ['rejected', false, 'Turned away. Nothing was added to any playlist.'],
    ['excluded', false, 'No entry. Nothing was added to any playlist.'],
    ['failed', false, 'Stopped by a failure.'],
    ['rejected', true, 'Would have been turned away. This was a simulation; no playlist was changed.'],
    ['accepted', true, 'Would have been delivered. This was a simulation; no playlist was changed.'],
  ] as const)('ends a %s journey (simulation %s) with a plain sentence', (outcome, simulation, sentence) => {
    expect(deriveJourney(detail({ final_outcome: outcome }), { simulation }).at(-1)).toMatchObject({ sentence })
  })

  it('says the video is still on the road while it is being evaluated', () => {
    expect(deriveJourney(detail({ processing_state: 'evaluating', final_outcome: null }), { simulation: false }).at(-1)).toMatchObject({ sentence: 'Still on the road.' })
  })
})

describe('journeyBubbles and the came-closest sentence', () => {
  const nearMiss = route(2, { route_name: 'Ambient', route_id: 'amb', condition_audits: [audit(0, false), audit(1, true, 'channel_name', 'equals', 'Focus Sounds')] })
  const twoFails = route(1, { condition_audits: [audit(0, false, 'title', 'contains', 'music'), audit(1, false)] })

  it('adds the came-closest sentence when exactly one route with two or more conditions failed by exactly one', () => {
    const d = detail({ route_decisions: [twoFails, nearMiss] })
    expect(cameClosest(d)?.decision.route_name).toBe('Ambient')
    expect(journeyBubbles(d, { simulation: false, title: 'Lo-fi Drift' })).toEqual([{
      text: 'Lo-fi Drift was turned away: no route matched. It came closest on Ambient: duration longer than 10 min was not met.',
      actions: [{ label: "Open Ambient's sheet", to: '/routes/amb' }],
    }])
  })

  it('shows it for SC-102: single-condition routes that failed do not count as close', () => {
    const d = detail({ route_decisions: [
      route(1, { route_name: 'New Discoveries', condition_audits: [audit(0, false, 'title', 'contains', 'music')] }),
      nearMiss,
      route(3, { route_name: 'Rotation', condition_audits: [audit(0, false, 'channel_name', 'equals', 'Pop Central')] }),
    ] })
    expect(cameClosest(d)?.decision.route_name).toBe('Ambient')
    expect(journeyBubbles(d, { simulation: false, title: 'Lo-fi Drift' })[0].text)
      .toBe('Lo-fi Drift was turned away: no route matched. It came closest on Ambient: duration longer than 10 min was not met.')
  })

  it('omits it when two routes with two or more conditions each failed by one', () => {
    const other = route(3, { condition_audits: [audit(0, false, 'title', 'contains', 'music'), audit(1, true)] })
    const d = detail({ route_decisions: [nearMiss, other] })
    expect(cameClosest(d)).toBeNull()
    expect(journeyBubbles(d, { simulation: false, title: 'Lo-fi Drift' })).toEqual([{ text: 'Lo-fi Drift was turned away: no route matched.' }])
  })

  it('omits it when the only failing route failed by more than one condition', () => {
    expect(cameClosest(detail({ route_decisions: [twoFails] }))).toBeNull()
  })

  it('omits it when the video was not turned away', () => {
    const d = detail({ final_outcome: 'accepted', route_decisions: [nearMiss, route(1, { decision: 'matched' })] })
    expect(journeyBubbles(d, { simulation: false, title: 'X' })).toEqual([{ text: 'X was delivered.' }])
  })

  it('falls back to "This video" without a displayable title and marks simulations', () => {
    expect(journeyBubbles(detail({ final_outcome: 'excluded' }), { simulation: true, title: null }))
      .toEqual([{ text: 'This video would have had no entry in this simulation.' }])
  })
})

describe('plainCondition', () => {
  it('uses plain field, operator and value labels, never raw names', () => {
    expect(plainCondition('duration_seconds', 'greater_than', '600')).toBe('duration longer than 10 min')
    expect(plainCondition('duration_seconds', 'less_than', '400')).toBe('duration shorter than 6 min 40 s')
    expect(plainCondition('duration_seconds', 'between', '30,120')).toBe('duration between 30 s and 2 min')
    expect(plainCondition('channel_name', 'equals', 'Focus Sounds')).toBe('channel name equals "Focus Sounds"')
    expect(plainCondition('title', 'starts_with', 'Live')).toBe('title starts with "Live"')
    expect(plainCondition('some_field', 'odd_op', 'x')).toBe('some field odd op "x"')
  })
})

describe('evidenceRow (§9.4)', () => {
  it('reads as a plain sentence with the answer and the recorded value', () => {
    expect(evidenceRow({ ...audit(1, false), actual_value: '400' })).toBe('Duration longer than 10 min → no (6:40)')
    expect(evidenceRow({ ...audit(2, true, 'title', 'contains', 'music'), actual_value: 'Late Night Jazz Mix' })).toBe(
      'Title contains "music" → yes ("Late Night Jazz Mix")',
    )
    expect(evidenceRow({ ...audit(3, true, 'duration_seconds', 'gt', '180'), actual_value: '3725' })).toBe('Duration longer than 3 min → yes (1:02:05)')
    expect(evidenceRow(audit(4, false, 'channel_name', 'equals', 'Focus Sounds'))).toBe('Channel name equals "Focus Sounds" → no')
  })
  it('never shows raw field or operator names', () => {
    expect(evidenceRow({ ...audit(1, false), actual_value: '400' })).not.toMatch(/duration_seconds|\bgt\b/)
  })
})

// SC-101 step 4 (decision by General): the end of the road names the route
// whose playlist the video was added to, from the recorded decision. No page
// view may spend YouTube quota to fetch playlist names.
describe('end of the road for a delivered video (SC-101 step 4)', () => {
  const ID1 = '11111111-aaaa-4aaa-8aaa-111111111111'
  const ID3 = '33333333-cccc-4ccc-8ccc-333333333333'
  const added = (id: number, playlist: string, outcome: 'succeeded' | 'deferred' = 'succeeded') =>
    ({ id, action_type: 'add_to_playlist' as const, target_playlist_id: playlist, outcome })

  it('names the route by its number on the road, its name and short ID', () => {
    const d = detail({ final_outcome: 'accepted', route_decisions: [
      route(1, { route_id: ID1, route_name: 'New Discoveries', decision: 'matched', actions: [added(1, 'PLnew')] }),
    ] })
    expect(endSentence(d, { simulation: false })).toBe('Added to the playlist of route 01 · New Discoveries (11111111).')
  })
  it('names every route that added it, in road order', () => {
    const d = detail({ final_outcome: 'accepted', route_decisions: [
      route(3, { route_id: ID3, route_name: 'Rotation', decision: 'matched', actions: [added(2, 'PLrot')] }),
      route(2, { decision: 'not_matched' }),
      route(1, { route_id: ID1, route_name: 'New Discoveries', decision: 'matched', actions: [added(1, 'PLnew'), added(3, 'PLjazz')] }),
    ] })
    expect(endSentence(d, { simulation: false })).toBe(
      'Added to the playlists of route 01 · New Discoveries (11111111) and the playlist of route 03 · Rotation (33333333).',
    )
  })
  it('keeps the general sentence when nothing was added, and never claims additions in a simulation', () => {
    const pending = detail({ final_outcome: 'accepted', route_decisions: [route(1, { decision: 'matched', actions: [added(1, 'PLnew', 'deferred')] })] })
    expect(endSentence(pending, { simulation: false })).toBe('Delivered. Playlist results are shown at each matched stop.')
    const sim = detail({ final_outcome: 'accepted', route_decisions: [route(1, { decision: 'matched', actions: [added(1, 'PLnew')] })] })
    expect(endSentence(sim, { simulation: true })).toMatch(/^Would have been delivered/)
  })
})

// OC-005 Guarantee 8 ruling (b) on the Journey (admin design, "Journey
// headline follows the same rules", 2026-12-11).
describe('journeyBubbles headline by recorded decisions', () => {
  const text = (d: DecisionDetail, simulation = false) => journeyBubbles(d, { simulation, title: 'V' })[0].text
  const excluded = route(2, { decision: 'skipped', skip_reason: 'exclusion' })

  it('turned away says "no route matched" only when every decision is a condition non-match', () => {
    expect(text(detail({ route_decisions: [route(1)] }))).toBe('V was turned away: no route matched.')
    expect(text(detail({ route_decisions: [route(1), excluded] }))).toBe('V was turned away: no route took it.')
    expect(text(detail({ route_decisions: [route(1), route(2, { decision: 'skipped', skip_reason: 'disabled' })] }))).toBe('V was turned away: no route took it.')
    expect(text(detail({ route_decisions: [] }))).toBe('V was turned away: no route took it.')
  })

  it('a simulation uses its own wording', () => {
    expect(text(detail({ route_decisions: [route(1)] }), true)).toBe('V would have been turned away in this simulation: no route matched.')
    expect(text(detail({ route_decisions: [excluded] }), true)).toBe('V would have been turned away in this simulation: no route took it.')
  })

  it('not evaluated says "not finished" once decisions are recorded', () => {
    const ne = (decisions: RouteDecision[]) => detail({ final_outcome: 'not_yet_evaluated', route_decisions: decisions }, { final_outcome: 'not_yet_evaluated' })
    expect(text(ne([]))).toBe('V has not been evaluated yet.')
    expect(text(ne([route(1, { decision: 'matched' })]))).toBe('V was not finished in this haul.')
    expect(text(ne([route(1, { decision: 'matched' })]), true)).toBe('V was not finished in this simulation.')
  })
})
