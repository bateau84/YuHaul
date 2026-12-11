import { describe, expect, it } from 'vitest'
import * as mock from './mock'
import type { QuotaInsights } from './analytics'
import type { QuotaBreakdown, QuotaBudget } from '../types'
import golden from './contracts/analytics-quota.golden.json'

// The same golden is decoded from the real server handler by
// internal/stats/quota_contract_test.go (budget and breakdown only; the
// quota insights parts are covered by quota_insights_test.go and
// QuotaView.test.tsx). getQuota returns QuotaInsights, whose budget and
// breakdown are the QuotaBudget/QuotaBreakdown types named below; `npm run
// lint` type-checks this file through tsconfig.contract.json, so renaming a
// field in those types, or retyping getQuota's budget/breakdown, fails here.

const budgetKeys: (keyof QuotaBudget)[] = ['daily_limit', 'consumed_today', 'remaining', 'reset_at']
const breakdownKeys: (keyof QuotaBreakdown)[] = ['operation_type', 'units_consumed', 'call_count']

// Compile-time links: getQuota's parts are exactly the contract types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const budgetIsContract: Same<QuotaInsights['budget'], QuotaBudget> = true
const breakdownIsContract: Same<QuotaInsights['breakdown'][number], QuotaBreakdown> = true

describe('GET /api/analytics/quota wire contract', () => {
  it('carries every field the web reads, in the names the web and its fixture use', async () => {
    expect(budgetIsContract && breakdownIsContract).toBe(true)
    expect(Object.keys(golden.budget).sort()).toEqual([...budgetKeys].sort())
    for (const row of golden.breakdown) expect(Object.keys(row)).toEqual(expect.arrayContaining(breakdownKeys))

    const fixture = await mock.getQuota()
    expect(Object.keys(fixture.budget).sort()).toEqual(Object.keys(golden.budget).sort())
    expect(fixture.breakdown.length).toBeGreaterThan(0)
    for (const row of fixture.breakdown) expect(Object.keys(row).sort()).toEqual([...breakdownKeys].sort())
  })
})
