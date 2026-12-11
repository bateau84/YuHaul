import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import * as mock from './mock'
import { ToastProvider } from '../components/ToastProvider'
import type { QuotaBreakdown, QuotaBudget } from '../types'
import golden from './contracts/analytics-quota.golden.json'

// The same golden is decoded from the real server handler by
// internal/stats/quota_contract_test.go. getQuota (and so QuotaView) is typed
// with QuotaBudget/QuotaBreakdown, the types named below; `npm run lint`
// type-checks this file through tsconfig.contract.json, so renaming a field in
// those types fails here, and the render test fails if the view stops showing
// a golden value.

const budgetKeys: (keyof QuotaBudget)[] = ['daily_limit', 'consumed_today', 'remaining', 'reset_at']
const breakdownKeys: (keyof QuotaBreakdown)[] = ['operation_type', 'units_consumed', 'call_count']

afterEach(() => vi.restoreAllMocks())

describe('GET /api/analytics/quota wire contract', () => {
  it('carries every field the web reads, in the names the web and its fixture use', async () => {
    expect(Object.keys(golden.budget).sort()).toEqual([...budgetKeys].sort())
    for (const row of golden.breakdown) expect(Object.keys(row)).toEqual(expect.arrayContaining(breakdownKeys))

    const fixture = await mock.getQuota()
    expect(Object.keys(fixture.budget).sort()).toEqual(Object.keys(golden.budget).sort())
    for (const row of fixture.breakdown) expect(Object.keys(row).sort()).toEqual([...breakdownKeys].sort())
  })

  it('fills the Quota tiles and the Operation/Units/Calls columns from the server shape', async () => {
    vi.spyOn(mock, 'getQuota').mockResolvedValue(golden)
    const errors = vi.spyOn(console, 'error')
    render(
      <MemoryRouter initialEntries={['/analytics?tab=quota']}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </MemoryRouter>,
    )
    const row = (await screen.findByRole('cell', { name: 'videos_list' })).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['videos_list', '51', '51'])
    const strip = document.querySelector('dl[aria-label="Today\'s YouTube quota"]') as HTMLElement
    expect(strip).toHaveTextContent('Daily limit1000')
    expect(strip).toHaveTextContent('Used today151')
    expect(strip).toHaveTextContent('Left849')
    expect(screen.getByText(/^Resets at /)).toHaveTextContent(new Date(golden.budget.reset_at).toLocaleString())
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/unique "key"/)
  })
})
