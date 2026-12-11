import { describe, expect, it } from 'vitest'
import { haulDetailBubbles, haulStatusPhrase, haulsListBubbles, haulsListFailedRun, illBoardBubble, illBubbles, illJourneyLead } from './hauls'
import type { Run } from '../types'

const run = (over: Partial<Run>): Run => ({
  id: 1, started_at: '2026-12-01T06:00:00Z', run_type: 'scheduled', status: 'completed',
  videos_discovered: 9, videos_accepted: 2, videos_rejected: 0, videos_excluded: 0, videos_deferred: 0,
  videos_failed: 0, videos_not_yet_evaluated: 0, quota_cost: 0, ...over,
})

describe('Hauls bubbles (§7)', () => {
  it('counts hauls and describes the latest one', () => {
    expect(haulsListBubbles([run({ id: 1 }), run({ id: 2, started_at: '2026-12-02T06:00:00Z', status: 'interrupted' })])).toEqual([
      { text: '2 hauls so far. The latest one was interrupted.' },
    ])
    expect(haulsListBubbles([])).toEqual([])
  })

  it('tells executing, stopping and endable hauls apart', () => {
    expect(haulStatusPhrase(run({ status: 'running' }))).toBe('is on the road')
    expect(haulStatusPhrase(run({ status: 'running', stop_requested_at: '2026-12-01T07:00:00Z' }))).toBe('is stopping')
    expect(haulStatusPhrase(run({ status: 'running', endable: true }))).toBe('is marked as running, but nothing is executing it')
  })

  it('uses the live phase only while executing', () => {
    expect(haulDetailBubbles(run({ status: 'running' }), true, 'Evaluating routes')).toEqual([{ text: 'Haul 1 is on the road: Evaluating routes.' }])
    expect(haulDetailBubbles(run({ status: 'running', endable: true }), false, 'Evaluating routes')).toEqual([{ text: 'Haul 1: 9 picked up, 2 delivered.' }])
  })

  it.each(['dry_run', 'replay', 'backtest'] as const)('never says a %s delivered anything', (run_type) => {
    const [bubble] = haulDetailBubbles(run({ run_type }), false, undefined)
    expect(bubble.text).toBe('Haul 1: 9 picked up, 2 hypothetical delivered. Nothing was added to a playlist.')
    expect(bubble.text).not.toMatch(/\b2 delivered\b/)
  })
})

describe('Ill bubbles (§6.3, 2026-12-11)', () => {
  const HAUL_109 = 'diag:v1 phase=discovery operation=discover code=unknown_error'
  const failed = (over: Partial<Run> = {}) => run({ id: 109, status: 'failed', ...over })
  const texts = (b: { text: string }[]) => b.map((x) => x.text)

  it("haul 109: where it failed, then 'I couldn't tell' with Read why", () => {
    const b = illBubbles(failed({ interrupt_reason: HAUL_109, failure_reason_unavailable: true, current_phase: 'discovery' }))
    expect(texts(b)).toEqual(['Haul 109 failed while discovering new videos.', "I couldn't tell what went wrong."])
    expect(b[0].actions).toBeUndefined()
    expect(b[1].actions).toEqual([{ label: 'Read why', href: '#haul-failed' }])
  })

  it("a specific cause speaks the code's sentence", () => {
    const b = illBubbles(failed({ interrupt_reason: 'diag:v1 phase=discovery operation=subscriptions_list code=provider_error status=403 reason=quotaExceeded' }))
    expect(texts(b)).toEqual(['Haul 109 failed while reading your subscriptions from YouTube.', "YouTube's API quota was used up."])
    expect(b[1].actions?.[0].label).toBe('Read why')
  })

  it('a withheld reason: the last recorded step, then that it cannot be shown', () => {
    const b = illBubbles(failed({ interrupt_reason: null, failure_reason_unavailable: true, current_phase: 'routing' }))
    expect(texts(b)).toEqual(['Haul 109 failed. The last recorded step was evaluating routes.', "A reason was recorded, but it can't be shown safely here."])
    expect(b[1].actions?.[0].label).toBe('Read why')
  })

  it('no reason recorded, and no step known', () => {
    const b = illBubbles(failed({ interrupt_reason: null }))
    expect(texts(b)).toEqual(["Haul 109 failed. I don't know which step it was on.", 'No reason was recorded for this failure.'])
    expect(b[1].actions).toBeUndefined()
  })

  it('an admitted reason with an unknown operation and phase falls back to the saved phase', () => {
    const b = illBubbles(failed({ interrupt_reason: 'diag:v1 phase=unknown operation=unknown code=unknown_error', current_phase: 'exclusion' }))
    expect(b[0].text).toBe('Haul 109 failed. The last recorded step was checking exclusions.')
  })

  it('ended by the person replaces both bubbles and offers no Read why', () => {
    expect(illBubbles(failed({ interrupt_reason: 'diag:v1 phase=unknown operation=discard_run code=snapshot_unreadable' }))).toEqual([
      { text: "You discarded haul 109, so it's saved as failed and won't be resumed. Its unfinished videos went to the holding bay." },
    ])
    expect(illBubbles(failed({ interrupt_reason: 'diag:v1 phase=unknown operation=end_legacy_run code=ended_by_user' }))).toEqual([
      { text: "You marked haul 109 as ended, so it's saved as failed. It was an older haul that nothing was executing." },
    ])
  })

  it.each([
    ['dry_run', 'Test drive 109', 'test drive 109'],
    ['replay', 'Replay 109', 'replay 109'],
    ['backtest', 'Backtest 109', 'backtest 109'],
  ] as const)('a failed %s is named as such and says nothing about deliveries', (run_type, Cap, low) => {
    const [first] = illBubbles(failed({ run_type, interrupt_reason: HAUL_109 }))
    expect(first.text).toBe(`${Cap} failed while discovering new videos.`)
    expect(illBoardBubble(failed({ run_type, interrupt_reason: HAUL_109 })).actions).toEqual([{ label: `Open ${low}`, to: '/runs/109' }])
    expect(illJourneyLead(failed({ run_type })).text).toBe(`This video is from ${low}, which failed.`)
  })

  it('Board: the where bubble with Open haul', () => {
    expect(illBoardBubble(failed({ interrupt_reason: HAUL_109 }))).toEqual({
      text: 'Haul 109 failed while discovering new videos.',
      actions: [{ label: 'Open haul 109', to: '/runs/109' }],
    })
  })

  it('Board: a haul the person ended reads as ended, not as a new fault', () => {
    expect(illBoardBubble(failed({ interrupt_reason: 'diag:v1 phase=unknown operation=discard_run code=snapshot_unreadable' })).text).toMatch(/^You discarded haul 109/)
  })

  it('Journey lead', () => {
    expect(illJourneyLead(failed())).toEqual({ text: 'This video is from haul 109, which failed.', actions: [{ label: 'Open haul 109', to: '/runs/109' }] })
  })

  it('Hauls list: a failed latest haul gains Open haul; others do not', () => {
    const runs = [run({ id: 1 }), failed({ started_at: '2026-12-02T06:00:00Z' })]
    expect(haulsListBubbles(runs)).toEqual([{ text: '2 hauls so far. The latest one failed.', actions: [{ label: 'Open haul 109', to: '/runs/109' }] }])
    expect(haulsListFailedRun(runs)?.id).toBe(109)
    expect(haulsListFailedRun([run({ id: 1 }), run({ id: 2, started_at: '2026-12-02T06:00:00Z', status: 'interrupted' })])).toBeNull()
  })
})
