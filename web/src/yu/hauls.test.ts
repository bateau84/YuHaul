import { describe, expect, it } from 'vitest'
import { haulDetailBubbles, haulStatusPhrase, haulsListBubbles } from './hauls'
import type { Run } from '../types'

const run = (over: Partial<Run>): Run => ({
  id: 1, started_at: '2026-12-01T06:00:00Z', run_type: 'scheduled', status: 'completed',
  videos_discovered: 9, videos_accepted: 2, videos_rejected: 0, videos_excluded: 0, videos_deferred: 0,
  videos_failed: 0, videos_not_yet_evaluated: 0, quota_cost: 0, ...over,
})

describe('Hauls bubbles (§7)', () => {
  it('counts hauls and describes the latest one', () => {
    expect(haulsListBubbles([run({ id: 1 }), run({ id: 2, started_at: '2026-12-02T06:00:00Z', status: 'failed' })])).toEqual([
      { text: '2 hauls so far. The latest one failed.' },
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
