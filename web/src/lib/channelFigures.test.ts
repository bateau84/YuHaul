import { describe, it, expect } from 'vitest'
import { formatPercent, parsePeriod, rateText, trendCounts, trendText } from './channelFigures'
import type { FigureTrend, TrendWindows } from '../types'

const today = new Date('2026-12-11T09:00:00Z')
const windows: TrendWindows = {
  recent: { from: '2026-11-11T09:00:00Z', to: '2026-12-11T09:00:00Z', days: 30 },
  earlier: { from: '2026-08-13T09:00:00Z', to: '2026-11-11T09:00:00Z', days: 90 },
}

describe('formatPercent', () => {
  it('shows <0.1% only for a value above 0 that would round to 0.0%', () => {
    expect(formatPercent(0)).toBe('0.0%')
    expect(formatPercent(0.0001)).toBe('<0.1%')
    expect(formatPercent(0.000499)).toBe('<0.1%')
    expect(formatPercent(0.0005)).toBe('0.1%')
    expect(formatPercent(0.123)).toBe('12.3%')
  })
})

describe('parsePeriod', () => {
  it('accepts a single-day custom period (from == to)', () => {
    const p = parsePeriod(new URLSearchParams('period=custom&from=2026-11-30&to=2026-11-30'), today)
    expect(p.range).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(p.error).toBeUndefined()
    expect(p.incomplete).toBe(false)
  })
})

describe('trend with an empty period', () => {
  const measured = { status: 'measured', numerator: 4, denominator: 10, value: 0.4 } as const
  const empty = { status: 'no_data', numerator: 0, denominator: 0 } as const
  it('reads no data with the empty period named, never "no data → 40.0%"', () => {
    const t: FigureTrend = { recent: measured, earlier: empty, direction: null, change: null, left_out_initial_backlog: null }
    expect(trendText(t)).toBe('no data')
    expect(trendCounts(t, windows)).toBe('nothing picked up in the 90 days before')
    expect(rateText(empty)).toBe('no data')
  })
  it('keeps a not-measured keep period visible beside a measured one', () => {
    const nm = { status: 'not_measured', reason: 'no_completed_check' } as const
    const t: FigureTrend = { recent: measured, earlier: nm, direction: null, change: null, left_out_initial_backlog: null }
    expect(trendText(t)).toBe('not measured → 40.0%')
  })
})
