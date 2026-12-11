import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import App from '../App'
import * as mock from '../api/mock'
import { buildQuotaInsights, type MockQuotaOptions } from '../api/mock-quota'
import type { Overview } from '../api/overview'
import { ToastProvider } from '../components/ToastProvider'
import { DepotContext } from '../yu/depot'
import { QuotaView } from './QuotaView'
import { dayName } from '../lib/quota'

// Insights (Depot Board §5) and Insights · Quota (§9.7).
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </MemoryRouter>,
  )
}

function quotaFrom(o: MockQuotaOptions = {}, shift?: (q: ReturnType<typeof buildQuotaInsights>) => void) {
  return vi.spyOn(mock, 'getQuota').mockImplementation(async (date?: string | null) => {
    const q = buildQuotaInsights(new Date(), date, o)
    shift?.(q)
    return q
  })
}

function setPhone(phone: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: phone && query.includes('1023'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

function LocationProbe() {
  const loc = useLocation()
  return <output data-testid="location">{loc.pathname + loc.search}</output>
}

afterEach(() => {
  vi.restoreAllMocks()
  // @ts-expect-error restore jsdom's missing matchMedia
  delete window.matchMedia
})

describe('Insights sections', () => {
  it('offers Channels, Trends and Quota as links and marks the current one', async () => {
    renderAt('/analytics/channels')
    const tabs = await screen.findByRole('navigation', { name: 'Insights sections' })
    const links = within(tabs).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Channels', '/analytics/channels'],
      ['Trends', '/analytics'],
      ['Quota', '/analytics?tab=quota'],
    ])
    expect(within(tabs).getByRole('link', { name: 'Channels' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Trends' })).not.toHaveAttribute('aria-current')
  })

  // BR-048: Trends and Quota show nothing from YouTube, so no source label.
  it('has no source label on Insights · Trends or Insights · Quota', async () => {
    for (const [path, h1] of [['/analytics?tab=quota', 'Insights · Quota'], ['/analytics', 'Insights · Trends']]) {
      const { unmount } = renderAt(path)
      await screen.findByRole('heading', { level: 1, name: h1 })
      // The loading indicators, not §9.7's "Loading playlists and keeper checks …" line.
      await waitFor(() => expect(screen.queryByText(/^Loading (quota|trends|analytics)/i)).toBeNull())
      expect(screen.queryByRole('button', { name: 'About the sources' })).toBeNull()
      // Quota's own copy says "Load or Refresh from YouTube"; that is not a source label.
      expect(document.querySelector('.source-label')).toBeNull()
      unmount()
    }
  })

  it('reports a quota read failure with a retry, never zeros', async () => {
    vi.spyOn(mock, 'getQuota').mockRejectedValue(new Error('offline'))
    renderAt('/analytics?tab=quota')
    expect(await screen.findByText('Failed to load quota. Check your connection and try again.')).toBeInTheDocument()
    expect(screen.queryByText('Daily limit')).toBeNull()
  })
})

describe('Insights · Quota', () => {
  it("shows today's quota, the fit, who spent it, where it went and what didn't succeed", async () => {
    quotaFrom()
    renderAt('/analytics?tab=quota')
    expect(await screen.findByRole('heading', { level: 2, name: "Today's quota" })).toBeInTheDocument()
    const tiles = document.querySelector('.quota-tiles') as HTMLElement
    expect(tiles).toHaveTextContent('Daily limit10,000')
    expect(tiles).toHaveTextContent('Used7928 % of the limit')
    expect(tiles).toHaveTextContent('Left9,20892 %')
    expect(screen.getByText('Discovery 140 · Delivery 650 · Playlist list 2 · Left 9,208')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Will the next haul fit?' })).toBeInTheDocument()
    expect(screen.getByText(/should fit\.$/)).toBeInTheDocument()
    expect(screen.getByText(/Plenty of quota left: 9,208 units until/)).toBeInTheDocument()

    const who = screen.getByRole('table', { name: 'What spent quota today, in time order' })
    expect(within(who).getByRole('link', { name: 'Haul 112 (manual)' })).toHaveAttribute('href', '/runs/112')
    const haulRow = within(who).getByRole('link', { name: 'Haul 112 (manual)' }).closest('tr') as HTMLElement
    expect(within(haulRow).getByText('◷ 5 calls · 54 units')).toBeInTheDocument()
    expect(within(who).getByText('none known')).toBeInTheDocument()
    expect(within(who).getByText(/^Next haul \(scheduled\) · about 400 · estimate$/)).toBeInTheDocument()
    expect(within(who).getByText('Total so far')).toBeInTheDocument()

    const where = screen.getByRole('table', { name: 'Quota used today by activity and call' })
    expect(within(where).getAllByRole('rowheader').map((h) => h.textContent)).toEqual([
      'Discovery · finding and checking new videos',
      'Delivery · adding videos to route playlists',
      'Playlist list · loading your playlists when you press Load or Refresh from YouTube',
    ])
    expect(screen.getByText(/^Adding videos to playlists costs 50 units each/)).toBeInTheDocument()

    const failed = screen.getByRole('table', { name: "Calls that didn't succeed today" })
    expect(within(failed).getAllByRole('row')).toHaveLength(5)
    expect(within(failed).queryByText(/result not recorded/)).toBeNull()
    expect(screen.getByText("137 units were counted without a recorded result. They're in the totals, not in this list.")).toBeInTheDocument()
    expect(screen.getByText(/^Units by hour today so far: .* nothing in the other hours\.$/)).toHaveClass('sr-only')
    expect(document.querySelector('.quota-chart')).toHaveAttribute('aria-hidden', 'true')
  })

  it('chooses a day: stores it in the URL, keeps focus and announces it once', async () => {
    const spy = quotaFrom()
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/analytics?tab=quota']}>
        <Routes><Route path="/analytics" element={<><QuotaView /><LocationProbe /></>} /></Routes>
      </MemoryRouter>,
    )
    const group = await screen.findByRole('group', { name: 'Quota day' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons).toHaveLength(14)
    expect(buttons[13]).toHaveAttribute('aria-pressed', 'true')
    const usedUp = buttons[10]
    const name = dayName(buildQuotaInsights(new Date()).days[10].date)
    expect(usedUp).toHaveAccessibleName(`${name}: 10,000 units used, quota used up`)
    await user.click(usedUp)
    expect(usedUp).toHaveFocus()
    expect(usedUp).toHaveAttribute('aria-pressed', 'true')
    const date = spy.mock.calls.at(-1)![0] as string
    expect(screen.getByTestId('location')).toHaveTextContent(`/analytics?tab=quota&day=${date}`)
    expect(await screen.findByText(/: the quota was used up at /)).toBeInTheDocument()
    expect(screen.getByText(/during haul 105\.$/)).toBeInTheDocument()
    expect(await screen.findByText(`Showing ${name}: 10,000 units used.`)).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('heading', { name: 'Will the next haul fit?' })).toBeNull()
    expect(screen.getByText("The limit on that day isn't recorded.")).toBeInTheDocument()

    await user.click(buttons[13])
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/analytics\?tab=quota$/)
    expect(await screen.findByRole('heading', { name: 'Will the next haul fit?' })).toBeInTheDocument()
  })

  it('opens a listed day from the URL, and shows today for an invalid one', async () => {
    quotaFrom()
    const q = buildQuotaInsights(new Date())
    const { unmount } = renderAt(`/analytics?tab=quota&day=${q.days[10].date}`)
    expect(await screen.findByText(/: the quota was used up at /)).toBeInTheDocument()
    unmount()
    renderAt('/analytics?tab=quota&day=2020-01-01')
    expect(await screen.findByRole('heading', { name: "Today's quota" })).toBeInTheDocument()
    const today = within(screen.getByRole('group', { name: 'Quota day' })).getAllByRole('button')[13]
    expect(today).toHaveAttribute('aria-pressed', 'true')
  })

  it('a chosen day that fails keeps the picker and focuses Retry', async () => {
    vi.spyOn(mock, 'getQuota').mockImplementation(async (date?: string | null) => {
      if (date) throw new Error('offline')
      return buildQuotaInsights(new Date())
    })
    const user = userEvent.setup()
    renderAt('/analytics?tab=quota')
    const group = await screen.findByRole('group', { name: 'Quota day' })
    await user.click(within(group).getAllByRole('button')[5])
    const name = dayName(buildQuotaInsights(new Date()).days[5].date)
    expect(await screen.findByText(`Failed to load ${name}. Check your connection and try again.`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus()
    expect(screen.getByRole('group', { name: 'Quota day' })).toBeInTheDocument()
  })

  it('nothing used yet today', async () => {
    quotaFrom({ used: 'none' })
    renderAt('/analytics?tab=quota')
    expect(await screen.findByText('Nothing has used quota today yet.')).toBeInTheDocument()
    expect(screen.getByText('Nothing has used quota today.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: "Calls that didn't succeed" })).toBeNull()
    expect(document.querySelector('.quota-tiles')).toHaveTextContent('Used00 % of the limit')
  })

  it('out of quota now: the 0-left wording and no page bubble', async () => {
    quotaFrom({ used: 'out', forecast: { state: 'not_enough', remaining: 0 } })
    renderAt('/analytics?tab=quota')
    expect(await screen.findByText(/haul won't get any quota until /)).toBeInTheDocument()
    expect(screen.queryByText(/Plenty of quota left/)).toBeNull()
  })

  it('no daily limit: tiles, bar, fit panel and bubble say so', async () => {
    quotaFrom({ limit: 0, forecast: { remaining: 0 } })
    renderAt('/analytics?tab=quota')
    const tiles = (await screen.findByRole('heading', { name: "Today's quota" })).closest('section')!.querySelector('.quota-tiles') as HTMLElement
    expect(tiles).toHaveTextContent('Daily limitNo limit')
    expect(tiles).toHaveTextContent('Left—no limit set')
    expect(tiles).toHaveTextContent(/Used792(?!.*of the limit)/)
    expect(tiles).not.toHaveTextContent('% of the limit')
    expect(document.querySelector('.quota-today .quota-seg--left')).toBeNull()
    expect(screen.getByText('Discovery 140 · Delivery 650 · Playlist list 2')).toBeInTheDocument()
    expect(screen.getByText('No daily limit is set.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set a limit in Settings ›' })).toHaveAttribute('href', expect.stringMatching(/^\/settings/))
    expect(screen.getByText(/792 units used today\. No daily limit is set, so I can't tell how much quota is left\./)).toBeInTheDocument()
  })

  it('reset time unknown', async () => {
    quotaFrom({ forecast: { reset_at: null } })
    renderAt('/analytics?tab=quota')
    expect(await screen.findByText('Unknown')).toBeInTheDocument()
    expect(screen.getByText(/are left until the reset\.$/)).toBeInTheDocument()
  })

  it('draws one bar per hour of a 23-hour quota day', async () => {
    quotaFrom({ hours: 23 })
    renderAt('/analytics?tab=quota')
    await screen.findByRole('heading', { name: 'Today, hour by hour' })
    expect(document.querySelectorAll('.quota-chart__bar')).toHaveLength(23)
  })

  it('orders regions for desktop and for phones without moving them by CSS', async () => {
    quotaFrom()
    setPhone(false)
    const { unmount } = renderAt('/analytics?tab=quota')
    await screen.findByRole('heading', { name: "Today's quota" })
    const order = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).filter((t) => ["Today's quota", 'Will the next haul fit?', 'Quota day'].includes(t ?? ''))
    expect(order()).toEqual(['Quota day', "Today's quota", 'Will the next haul fit?'])
    unmount()
    setPhone(true)
    renderAt('/analytics?tab=quota')
    await screen.findByRole('heading', { name: "Today's quota" })
    expect(order()).toEqual(["Today's quota", 'Will the next haul fit?', 'Quota day'])
  })

  it('phones show compact cards that keep table roles', async () => {
    quotaFrom()
    setPhone(true)
    renderAt('/analytics?tab=quota')
    const who = await screen.findByRole('table', { name: 'What spent quota today, in time order' })
    const haul = within(who).getByRole('link', { name: 'Haul 112 (manual)' }).closest('[role=row]') as HTMLElement
    expect(within(haul).getByText('471 units · 81 calls')).toBeInTheDocument()
    expect(within(haul).getByText("Didn't succeed: ◷ 5 calls · 54 units")).toBeInTheDocument()
    const where = screen.getByRole('table', { name: 'Quota used today by activity and call' })
    expect(within(where).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Discovery', 'Delivery', 'Playlist list'])
    expect(within(where).getByText((_, el) => el?.textContent === '13 × 50 = 650')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: "Calls that didn't succeed today" })).toBeInTheDocument()
  })

  it('reads again about a minute after the reset and announces the new day', async () => {
    const spy = quotaFrom({}, (q) => {
      // The day ended 59.8 s ago, so the boundary read is due in 0.2 s.
      q.day.ends_at = new Date(Date.now() - 59_800).toISOString()
    })
    renderAt('/analytics?tab=quota')
    await screen.findByRole('heading', { name: "Today's quota" })
    const before = spy.mock.calls.length
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(before))
    expect(await screen.findByText(/^A new quota day started at /)).toBeInTheDocument()
  })

  it('reads once on open, also when the depot read arrives after the page', async () => {
    const spy = quotaFrom()
    const overview = { last_run: { id: 113, status: 'completed' }, runs_today: 1, quota: { daily_limit: 10000, consumed_today: 792, remaining: 9208 }, error_count: 0, deferred_count: 0 } as unknown as Overview
    const view = (o: Overview | null) => (
      <MemoryRouter initialEntries={['/analytics?tab=quota']}>
        <DepotContext.Provider value={{ overview: o, account: null }}>
          <Routes><Route path="/analytics" element={<QuotaView />} /></Routes>
        </DepotContext.Provider>
      </MemoryRouter>
    )
    const { rerender } = render(view(null))
    await screen.findByRole('heading', { name: "Today's quota" })
    rerender(view(overview))
    await act(async () => {})
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('announces a day change once: the loading line is not a status of its own', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((r) => { release = r })
    vi.spyOn(mock, 'getQuota').mockImplementation(async (date?: string | null) => {
      if (date) await held
      return buildQuotaInsights(new Date(), date)
    })
    const user = userEvent.setup()
    renderAt('/analytics?tab=quota')
    const group = await screen.findByRole('group', { name: 'Quota day' })
    await user.click(within(group).getAllByRole('button')[10])
    const loading = await screen.findByText(/^Loading \w{3}/)
    expect(loading.closest('[role="status"]')).toBeNull()
    release()
    await screen.findByText(/the quota was used up at/)
    const statuses = [...document.querySelectorAll('main [role="status"]')].filter((e) => e.textContent)
    expect(statuses.map((e) => e.textContent)).toEqual([expect.stringMatching(/^Showing /)])
  })

  it('reads again when a haul ends, and not on other depot changes', async () => {
    const spy = quotaFrom()
    const overview = (status: string, id = 113) => ({ last_run: { id, status }, runs_today: 1, quota: { daily_limit: 10000, consumed_today: 792, remaining: 9208 }, error_count: 0, deferred_count: 0 }) as unknown as Overview
    const view = (o: Overview) => (
      <MemoryRouter initialEntries={['/analytics?tab=quota']}>
        <DepotContext.Provider value={{ overview: o, account: null }}>
          <Routes><Route path="/analytics" element={<QuotaView />} /></Routes>
        </DepotContext.Provider>
      </MemoryRouter>
    )
    const { rerender } = render(view(overview('running')))
    await screen.findByRole('heading', { name: "Today's quota" })
    const before = spy.mock.calls.length
    rerender(view({ ...overview('running'), error_count: 2 }))
    await act(async () => {})
    expect(spy.mock.calls.length).toBe(before)
    rerender(view(overview('completed')))
    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(before))
  })
})
