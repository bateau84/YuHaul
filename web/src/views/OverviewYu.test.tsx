import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Overview } from './Overview'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'

function renderBoard() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <Overview />
      </ToastProvider>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

// Yu on the Board takes its mood and bubbles from the page's own data (design §6.2, §6.3).
describe('Board Yu stage', () => {
  it('is out of fuel with the holding-bay count when the quota is used up', async () => {
    const base = await mock.getOverview()
    vi.spyOn(mock, 'getOverview').mockResolvedValue({
      ...base,
      last_run: base.last_run && { ...base.last_run, status: 'completed', videos_accepted: 0 },
      error_count: 0,
      deferred_count: 12,
      quota: { ...base.quota, remaining: 0 },
    })
    localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ chattiness: 'brief' }))
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(within(stage).getByText('Yu · out of fuel')).toBeInTheDocument()
    expect(within(stage).getByText(/^I've used up today's YouTube quota\. 12 videos are in the holding bay\. I'll take them after .+\.$/)).toBeInTheDocument()
    // The stage sits before the page h1, not around it.
    expect(within(stage).queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('needs you when errors are waiting, with a link to Errors', async () => {
    const base = await mock.getOverview()
    vi.spyOn(mock, 'getOverview').mockResolvedValue({ ...base, error_count: 2 })
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(within(stage).getByText('Yu · needs you')).toBeInTheDocument()
    expect(within(stage).getByRole('link', { name: 'Open errors' })).toHaveAttribute('href', '/errors')
  })

  it('is proud of a delivering haul once per browser', async () => {
    const base = await mock.getOverview()
    const run = { ...base.last_run!, id: 901, status: 'completed' as const, run_type: 'scheduled' as const, videos_accepted: 3 }
    vi.spyOn(mock, 'getOverview').mockResolvedValue({ ...base, error_count: 0, last_run: run, quota: { ...base.quota, remaining: 50 } })
    localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ chattiness: 'brief' }))
    const first = renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(within(stage).getByText('Yu · proud')).toBeInTheDocument()
    expect(within(stage).getByText('I delivered 3 videos in haul 901.')).toBeInTheDocument()
    first.unmount()
    renderBoard()
    const again = await screen.findByRole('region', { name: "Yu's summary" })
    expect(within(again).getByText('Yu · ready')).toBeInTheDocument()
  })

  it('is ill while the latest finished production haul failed, even with deliveries and no quota (SC-104 step 1)', async () => {
    const base = await mock.getOverview()
    const run = { ...base.last_run!, id: 109, status: 'failed' as const, run_type: 'scheduled' as const, videos_accepted: 3,
      interrupt_reason: 'diag:v1 phase=discovery operation=discover code=unknown_error', failure_reason_unavailable: true }
    vi.spyOn(mock, 'getOverview').mockResolvedValue({ ...base, error_count: 0, last_run: run, quota: { ...base.quota, remaining: 0 } })
    renderBoard() // Chatty (default): still no greeting in front of a failure
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · ill')).toBeInTheDocument()
    expect([...stage.querySelectorAll('.ui-bubble__text')].map((b) => b.textContent)).toEqual(['Haul 109 failed while discovering new videos.'])
    expect(within(stage).getByRole('link', { name: 'Open haul 109' })).toHaveAttribute('href', '/runs/109')
  })

  it('errors still win over ill', async () => {
    const base = await mock.getOverview()
    const run = { ...base.last_run!, id: 109, status: 'failed' as const, run_type: 'scheduled' as const }
    vi.spyOn(mock, 'getOverview').mockResolvedValue({ ...base, error_count: 1, last_run: run })
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · needs you')).toBeInTheDocument()
  })
})
