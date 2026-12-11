import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import * as mock from './mock'
import { ToastProvider } from '../components/ToastProvider'
import type { QuotaInsights } from './analytics'
import type { QuotaBreakdown, QuotaBudget } from '../types'
import golden from './contracts/analytics-quota.golden.json'

// The golden is the real handler's response at a fixed clock, written and
// compared as a whole by internal/stats/quota_contract_test.go. Here:
// - `npm run lint` type-checks this file (tsconfig.contract.json): the golden
//   must be assignable to QuotaInsights, so a key the web declares but the
//   server doesn't send (or renames) fails to compile;
// - the mock's key paths must equal the golden's, so the hand-written mock
//   can't drift from what the server sends;
// - the Quota page renders from the golden.

// JSON imports widen string literals ("current" becomes string), so the check
// is against QuotaInsights with its literal unions widened the same way.
type Widen<T> = T extends string ? string : T extends readonly (infer U)[] ? Widen<U>[] : T extends object ? { [K in keyof T]: Widen<T[K]> } : T
const sample: Widen<QuotaInsights> = golden
const fromServer = sample as QuotaInsights
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const budgetIsContract: Same<QuotaInsights['budget'], QuotaBudget> = true
const breakdownIsContract: Same<QuotaInsights['breakdown'][number], QuotaBreakdown & { date: string }> = true

/** Every key path in a value; array elements share one `[]` path segment. */
function keyPaths(v: unknown, at = '', out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) {
    for (const e of v) keyPaths(e, `${at}[]`, out)
  } else if (v !== null && typeof v === 'object') {
    for (const [k, e] of Object.entries(v)) {
      out.add(`${at}.${k}`)
      keyPaths(e, `${at}.${k}`, out)
    }
  }
  return out
}

afterEach(() => vi.restoreAllMocks())

describe('GET /api/analytics/quota wire contract', () => {
  it('the mock carries exactly the key paths the server sends', async () => {
    expect(budgetIsContract && breakdownIsContract).toBe(true)
    // Today, plus a past day whose quota was used up, so every optional
    // object (the first quota refusal) appears on the mock's side too.
    const today = await mock.getQuota()
    const usedUp = await mock.getQuota(today.days.find((d) => d.quota_refusals > 0)!.date)
    const mockPaths = keyPaths(usedUp, '', keyPaths(today))
    expect([...mockPaths].sort()).toEqual([...keyPaths(golden)].sort())
  })

  it('renders the Quota page from the server sample', async () => {
    vi.spyOn(mock, 'getQuota').mockResolvedValue(fromServer)
    const errors = vi.spyOn(console, 'error')
    render(
      <MemoryRouter initialEntries={['/analytics?tab=quota']}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </MemoryRouter>,
    )
    const tiles = (await screen.findByRole('heading', { name: "Today's quota" })).closest('section')!.querySelector('.quota-tiles') as HTMLElement
    expect(tiles).toHaveTextContent(`Daily limit${golden.day.limit.toLocaleString('en-US')}`)
    expect(tiles).toHaveTextContent(`Used${golden.day.units}`)
    expect(tiles).toHaveTextContent(`Left${golden.forecast.remaining.toLocaleString('en-US')}`)
    expect(within(screen.getByRole('group', { name: 'Quota day' })).getAllByRole('button')).toHaveLength(golden.days.length)
    const haul = golden.day.spenders.find((s) => s.kind === 'haul')!
    expect(screen.getByRole('link', { name: `Haul ${haul.run_id} (manual)` })).toHaveAttribute('href', `/runs/${haul.run_id}`)
    expect(screen.getByText(/should fit\.$/)).toBeInTheDocument()
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/unique "key"/)
  })
})
