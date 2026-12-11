import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { ChannelsView } from './ChannelsView'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import * as api from '../api/client'
import type { ChannelDetail, ChannelFigures, ChannelsReport, FigureRate } from '../types'

// Insights · Channels and channel detail (design "Channel Figures"; BR-044,
// BR-045; ARS-022 W1, W2).

const notMeasured = { status: 'not_measured', reason: 'no_keeper_designated' } as const
const rate = (n: number, d: number): FigureRate =>
  d === 0 ? { status: 'no_data', numerator: n, denominator: 0 } : { status: 'measured', numerator: n, denominator: d, value: n / d }

function figures(name: string, over: Partial<ChannelFigures> = {}): ChannelFigures {
  return {
    channel_id: `UC${name}`,
    channel_name: name,
    last_discovered_at: null,
    picked_up: 0,
    delivered: 0,
    kept: notMeasured,
    kept_of_picked_up: notMeasured,
    kept_of_delivered: notMeasured,
    duplicates: 0,
    duplicate_share: rate(0, 0),
    delivery_trend: { recent: rate(0, 0), earlier: rate(0, 0), direction: null, change: null, left_out_initial_backlog: null },
    keep_trend: { recent: notMeasured, earlier: notMeasured, direction: null, change: null, left_out_initial_backlog: null },
    ...over,
  }
}

const proximity = figures('Proximity', {
  picked_up: 2269,
  delivered: 2,
  duplicates: 1904,
  duplicate_share: rate(1904, 2269),
  delivery_trend: { recent: rate(0, 169), earlier: rate(7, 2100), direction: 'down', change: -7 / 2100, left_out_initial_backlog: null },
})
const lofi = figures('Lofi Girl', {
  picked_up: 410,
  delivered: 120,
  duplicates: 12,
  duplicate_share: rate(12, 410),
  delivery_trend: { recent: rate(31, 100), earlier: rate(22, 100), direction: 'up', change: 0.09, left_out_initial_backlog: null },
})
const quiet = figures('quiet')

function report(channels: ChannelFigures[], over: Partial<ChannelsReport> = {}): ChannelsReport {
  return {
    period: { kind: 'all_time' },
    trend_windows: {
      recent: { from: '2026-11-11T09:00:00Z', to: '2026-12-11T09:00:00Z', days: 30 },
      earlier: { from: '2026-08-13T09:00:00Z', to: '2026-11-11T09:00:00Z', days: 90 },
    },
    keep: { status: 'not_measured', reason: 'no_keeper_designated', as_of: null, keepers_not_yet_checked: 0, keepers_not_counting: 0, last_check: null },
    channels,
    ...over,
  }
}

function LocationProbe() {
  const loc = useLocation()
  const navType = useNavigationType()
  return (
    <>
      <output data-testid="location">{loc.pathname + loc.search}</output>
      <output data-testid="navtype">{navType}</output>
    </>
  )
}

function renderView(initialEntry = '/analytics/channels') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <Routes>
          <Route path="/analytics/channels" element={<><ChannelsView /><LocationProbe /></>} />
          <Route path="/analytics/channels/:channelId" element={<><ChannelsView /><LocationProbe /></>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  )
}

const order = () => within(screen.getByRole('table')).getAllByRole('link').map((a) => a.textContent)
const header = (name: string) => screen.getByRole('columnheader', { name: new RegExp(`^${name}`) })
const sortButton = (name: string) => within(header(name)).getByRole('button')
const rowOf = (name: string) => screen.getByRole('link', { name }).closest('tr') as HTMLElement
const search = () => new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1] ?? '')

describe('ChannelsView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the funnel, rates with counts and the trend, with not measured as words', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity, lofi]))
    renderView()
    const row = rowOf(await screen.findByText('Proximity').then(() => 'Proximity'))
    const cell = (label: string) => row.querySelector(`[data-label="${label}"]`) as HTMLElement
    expect(cell('Picked up')).toHaveTextContent(/^2,269$/)
    expect(cell('Delivered')).toHaveTextContent(/^2$/)
    // W1: not measured renders without a number.
    expect(cell('Kept')).toHaveTextContent(/^not measured$/)
    expect(cell('Kept of picked up')).toHaveTextContent(/^not measured$/)
    expect(cell('Kept of delivered')).toHaveTextContent(/^not measured$/)
    expect(cell('Duplicate share')).toHaveTextContent('83.9%1,904 of 2,269')
    expect(within(cell('Delivery trend')).getByText('↓ 0.3% → 0.0%')).toBeInTheDocument()
    expect(within(cell('Delivery trend')).getByText('7 of 2,100 → 0 of 169')).toBeInTheDocument()
    expect(within(cell('Delivery trend')).getByText('Down from 0.3% (7 of 2,100) in the 90 days before to 0.0% (0 of 169) in the last 30 days.')).toHaveClass('sr-only')
  })

  it('renders no data without a number and names the empty side', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity, quiet]))
    renderView()
    await screen.findByText('quiet')
    const row = rowOf('quiet')
    expect(row.querySelector('[data-label="Duplicate share"]')).toHaveTextContent(/^no data0 picked up$/)
    expect(row.querySelector('[data-label="Delivery trend"]')).toHaveTextContent('nothing picked up in either period')
    expect(row.textContent).not.toMatch(/0\.0%/)
  })

  // BR-045 AC11, General's decision: the statement sits directly under the h1,
  // before the Yu stage, so it precedes every figure including Yu's bubble.
  it('puts the own-figures statement directly under the h1, before Yu, and again after the table', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
    renderView()
    await screen.findByRole('table')
    const h1 = screen.getByRole('heading', { level: 1 })
    const statement = screen.getByText("These are YuHaul's own figures, counted from its own hauls and keeper checks. They don't come from YouTube.")
    const stage = document.querySelector('.yu-stage') as HTMLElement
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(h1, statement)).toBe(true)
    expect(follows(statement, stage)).toBe(true)
    expect(follows(statement, screen.getByRole('table'))).toBe(true)
    // Nothing but the page header lies between the h1 and the statement.
    expect(statement.previousElementSibling).toBe(h1.closest('.page-header'))
    // BR-048: the names-only label sits in the h1 row, before the statement.
    const info = within(h1.closest('.page-header') as HTMLElement).getByRole('button', { name: 'About the sources' })
    expect(h1.nextElementSibling).toBe(info.parentElement)
    expect(h1.nextElementSibling).toHaveTextContent('names from YouTube')
    expect(info).toHaveAccessibleDescription("Channel names come from YouTube. The figures are YuHaul's own.")
    const closing = screen.getAllByText("YuHaul's own figures, not from YouTube.")
    expect(follows(screen.getByRole('table'), closing[closing.length - 1])).toBe(true)
  })

  it('closes a pinned source popover when the period changes (BR-048)', async () => {
    const spy = vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
    renderView()
    await screen.findByRole('table')
    const info = screen.getByRole('button', { name: 'About the sources' })
    fireEvent.click(info)
    expect(info).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }))
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: 'About the sources' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows not measured and no data in the muted ink, and no flow bar for a row with nothing picked up', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity, quiet]))
    renderView()
    await screen.findByRole('table')
    const quietRow = rowOf('quiet')
    expect(quietRow.querySelector('.flow-bar')).toBeNull()
    expect(rowOf('Proximity').querySelector('.flow-bar')).not.toBeNull()
    for (const el of within(quietRow).getAllByText(/^(no data|not measured)$/)) expect(el).toHaveClass('figure-unknown')
    for (const el of within(rowOf('Proximity')).getAllByText(/^not measured$/)) expect(el).toHaveClass('figure-unknown')
    expect(within(rowOf('Proximity')).getByText('2,269')).not.toHaveClass('figure-unknown')
  })

  // Unknown words are muted wherever they appear, also inside a longer cell
  // text (follow-up review of PR #25).
  it('mutes the unknown token inside the card duplicates line and the keep trend', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet]))
    renderView('/analytics/channels?trend=keep')
    await screen.findByRole('table')
    const row = rowOf('quiet')
    const dupCard = row.querySelector('[data-label="Duplicates"] .figures-card-only') as HTMLElement
    expect(dupCard).toHaveTextContent('0 · no data')
    expect(within(dupCard).getByText('no data')).toHaveClass('figure-unknown')
    expect(within(dupCard).getByText(/^0 ·/)).not.toHaveClass('figure-unknown')
    const keep = row.querySelector('[data-label="Keep trend"]') as HTMLElement
    expect(keep).toHaveTextContent('not measured → not measured')
    const tokens = within(keep).getAllByText('not measured')
    expect(tokens).toHaveLength(2)
    for (const t of tokens) expect(t).toHaveClass('figure-unknown')
    expect(within(row.querySelector('[data-label="Channel"]') as HTMLElement).getByText('not measured')).toHaveClass('figure-unknown')
  })

  it('renders a trend with an empty period as no data with the period named', async () => {
    const halfEmpty = figures('half', {
      picked_up: 10,
      delivery_trend: { recent: rate(4, 10), earlier: rate(0, 0), direction: null, change: null, left_out_initial_backlog: null },
    })
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([halfEmpty]))
    renderView()
    await screen.findByRole('table')
    const cell = rowOf('half').querySelector('[data-label="Delivery trend"]') as HTMLElement
    expect(within(cell).getByText('no data')).toHaveClass('figure-unknown')
    expect(within(cell).getByText('nothing picked up in the 90 days before')).toBeInTheDocument()
    expect(cell.textContent).not.toContain('40.0%')
  })

  it('says once why kept is not measured and links to the keeper playlists', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
    renderView()
    await screen.findByRole('table')
    expect(screen.getByText(/^Kept: not measured\. No keeper playlist is chosen/)).toBeInTheDocument()
    for (const link of screen.getAllByRole('link', { name: 'Choose keeper playlists' })) {
      expect(link).toHaveAttribute('href', '/settings#keeper-playlists')
    }
  })

  it.each([
    ['no_counting_keeper', "Kept: not measured. Your keeper playlists aren't counted, because routes deliver to them.", 'Review keeper playlists'],
    ['no_completed_check', "Kept: not measured yet. YuHaul hasn't finished its first check of your keeper playlists.", 'Keeper playlists'],
  ] as const)('keep line for %s', async (reason, text, link) => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(
      report([proximity], { keep: { status: 'not_measured', reason, as_of: null, keepers_not_yet_checked: 1, keepers_not_counting: 0, last_check: null } }),
    )
    renderView()
    expect(await screen.findByText(text, { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', '/settings#keeper-playlists')
    // Yu offers Choose keeper playlists only when none is chosen.
    expect(screen.queryByRole('link', { name: 'Choose keeper playlists' })).not.toBeInTheDocument()
  })

  it("Yu sums the rows shown and doesn't rank or judge", async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity, lofi, quiet]))
    renderView()
    // Yu may lead with a time-of-day greeting in the same bubble.
    expect(await screen.findByText(/All time: I picked up 2,679 videos from 2 channels and delivered 122\. I don't know yet which ones you kept\.$/)).toBeInTheDocument()
  })

  // W2: nothing of the retired advisory system remains.
  it('shows no advisory badge, count, action or judgement wording', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity, lofi, quiet]))
    renderView()
    await screen.findByRole('table')
    const text = document.body.textContent ?? ''
    for (const gone of ['Low usefulness', 'Declining yield', 'High duplicate rate', 'Advisor', 'Dismiss', 'Ignore 30 days', 'Take action', 'Usefulness', 'Retained']) {
      expect(text).not.toContain(gone)
    }
    expect(document.querySelector('.badge')).toBeNull()
  })

  describe('period', () => {
    it('requests the chosen preset as an inclusive range and announces the result', async () => {
      const spy = vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
      renderView()
      await screen.findByRole('table')
      expect(spy).toHaveBeenLastCalledWith(undefined)
      const button = screen.getByRole('button', { name: 'Last 30 days' })
      fireEvent.click(button)
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
      const range = spy.mock.calls[1][0]!
      expect(range.to >= range.from).toBe(true)
      expect((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000).toBe(30)
      expect(button).toHaveAttribute('aria-pressed', 'true')
      expect(search().get('period')).toBe('30d')
      expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE')
      expect(await screen.findByText(/^Showing 1 channels, picked up from /)).toHaveAttribute('role', 'status')
    })

    it('uses a custom range only once both dates are valid and in order', async () => {
      const spy = vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
      renderView('/analytics/channels?period=custom&from=2026-12-01&to=2026-11-01')
      expect(await screen.findByRole('alert')).toHaveTextContent('From date must be on or before to date.')
      expect(spy).not.toHaveBeenCalled()
      fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-10' } })
      await waitFor(() => expect(spy).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-10' }))
      expect(await screen.findByText(/^Videos picked up by production hauls from 1 Dec 2026 to 10 Dec 2026\./)).toBeInTheDocument()
    })

    it('falls back to all time for an unknown period', async () => {
      const spy = vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
      renderView('/analytics/channels?period=week')
      await screen.findByRole('table')
      expect(spy).toHaveBeenCalledWith(undefined)
      expect(screen.getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('says so when nothing was picked up in the period', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet]))
      renderView()
      expect(await screen.findByText('No videos were picked up in this period.')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'quiet' })).toBeInTheDocument()
    })
  })

  it('switches the trend to the keep rate, which is not measured without keep data', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValue(report([proximity]))
    renderView()
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Keep rate' }))
    expect(search().get('trend')).toBe('keep')
    expect(screen.getByRole('columnheader', { name: /^Keep trend/ })).toBeInTheDocument()
    expect(rowOf('Proximity').querySelector('[data-label="Keep trend"]')).toHaveTextContent('not measured → not measured')
    expect(screen.getByText(/^Trend: kept in the last 30 days/)).toBeInTheDocument()
  })

  describe('sorting', () => {
    it('defaults to picked up, highest first, with aria-sort only there', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet, lofi, proximity]))
      renderView()
      await screen.findByRole('table')
      expect(order()).toEqual(['Proximity', 'Lofi Girl', 'quiet'])
      expect(header('Picked up')).toHaveAttribute('aria-sort', 'descending')
      expect(screen.getAllByRole('columnheader').filter((h) => h.hasAttribute('aria-sort'))).toHaveLength(1)
    })

    // W1: unknown values last in both directions; the trend sorts by change.
    it('sorts no data last both ways and the trend by its change', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet, lofi, proximity]))
      renderView()
      await screen.findByRole('table')
      fireEvent.click(sortButton('Delivery trend'))
      expect(order()).toEqual(['Lofi Girl', 'Proximity', 'quiet'])
      fireEvent.click(sortButton('Delivery trend'))
      expect(order()).toEqual(['Proximity', 'Lofi Girl', 'quiet'])
      expect(Object.fromEntries(search())).toEqual({ sort: 'trend', dir: 'asc' })
      fireEvent.click(sortButton('Duplicate share'))
      expect(order()).toEqual(['Proximity', 'Lofi Girl', 'quiet'])
      fireEvent.click(sortButton('Duplicate share'))
      expect(order()).toEqual(['Lofi Girl', 'Proximity', 'quiet'])
    })

    it('treats retired sort keys as invalid', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet, lofi, proximity]))
      renderView('/analytics/channels?sort=usefulness&dir=asc')
      await screen.findByRole('table')
      expect(header('Picked up')).toHaveAttribute('aria-sort', 'descending')
    })

    it('sorts with Enter and Space on the focused header button', async () => {
      const user = userEvent.setup()
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet, lofi, proximity]))
      renderView()
      await screen.findByRole('table')
      sortButton('Channel').focus()
      await user.keyboard('{Enter}')
      expect(order()).toEqual(['Lofi Girl', 'Proximity', 'quiet'])
      await user.keyboard(' ')
      expect(order()).toEqual(['quiet', 'Proximity', 'Lofi Girl'])
      expect(sortButton('Channel')).toHaveFocus()
    })

    it('returns from a channel with the period, trend and sort it had', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(report([quiet, lofi, proximity]))
      renderView('/analytics/channels?period=90d&trend=keep&sort=channel&dir=desc')
      await screen.findByRole('table')
      fireEvent.click(screen.getByRole('link', { name: 'Lofi Girl' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Back to channels' }))
      await screen.findByRole('table')
      expect(screen.getByTestId('location')).toHaveTextContent('/analytics/channels?period=90d&trend=keep&sort=channel&dir=desc')
      expect(order()).toEqual(['quiet', 'Proximity', 'Lofi Girl'])
    })
  })

  describe('list states', () => {
    it('shows an accessible fetch-error state and focuses Retry', async () => {
      vi.spyOn(mock, 'listChannels').mockRejectedValueOnce(new Error('network down'))
      renderView()
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Failed to load channels. Check your connection and try again.')
      await waitFor(() => expect(screen.getByRole('button', { name: /^Retry$/ })).toHaveFocus())
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
    })

    it('recovers after a successful retry', async () => {
      vi.spyOn(mock, 'listChannels').mockRejectedValueOnce(new Error('network down'))
      renderView()
      fireEvent.click(await screen.findByRole('button', { name: /^Retry$/ }))
      expect(await screen.findByText('Jazz Club')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('stays in the error state when the retry also fails', async () => {
      vi.spyOn(mock, 'listChannels').mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('still down'))
      renderView()
      fireEvent.click(await screen.findByRole('button', { name: /^Retry$/ }))
      await waitFor(() => expect(document.querySelector('.toast')).toHaveTextContent(/Retry failed. Please try again./i))
      await waitFor(() => expect(screen.getByRole('button', { name: /^Retry$/ })).toBeEnabled())
    })

    it('shows the empty state with no controls when no channel has figures', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValueOnce(report([]))
      renderView()
      expect(await screen.findByText('No channel figures yet. They appear once a production haul has picked up videos.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'All time' })).not.toBeInTheDocument()
      expect(screen.getByText(/Nothing picked up yet\.$/)).toBeInTheDocument()
    })
  })

  describe('channel detail', () => {
    function detail(over: Partial<ChannelDetail> = {}): ChannelDetail {
      const r = report([proximity])
      return {
        period: r.period,
        trend_windows: r.trend_windows,
        keep: r.keep,
        figures: proximity,
        duplicate_provenance: { discovery_credit: 1, relevance_credit: 3 },
        recent_videos: [{ id: 1, video_id: 'v1', channel_id: 'UCProximity', title: 'Test Title', processing_state: 'completed', final_outcome: 'accepted', discovered_at: '2026-09-10T19:39:57Z' }],
        recent_video_provenance: [{ video_id: 'v1', duplicate_credit: 'discovery' }],
        matched_routes: [
          { route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', name: 'Ambient', match_count: 7 },
          { route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', name: 'Ambient', match_count: 2 },
        ],
        ...over,
      }
    }

    it('shows the same figures as the table row, the statement first and the trend periods', async () => {
      const spy = vi.spyOn(api, 'getChannel').mockResolvedValue(detail())
      renderView('/analytics/channels/UCProximity?period=custom&from=2026-09-01&to=2026-11-30')
      await screen.findByText('Picked up 2,269')
      expect(spy).toHaveBeenCalledWith('UCProximity', { from: '2026-09-01', to: '2026-11-30' })
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Insights · Channel Proximity')
      expect(screen.getByText(/Proximity, From 1 Sep to 30 Nov: 2,269 picked up, 2 delivered\. I don't know yet which you kept\.$/)).toBeInTheDocument()
      expect(screen.getByText('Delivered 2 · 0.1% of picked up')).toBeInTheDocument()
      expect(document.querySelector('.funnel')?.textContent).toContain('Kept not measured')
      expect(screen.getByText('Duplicates').nextElementSibling).toHaveTextContent('1,904 (83.9% of picked up)')
      expect(screen.getByText('Kept of picked up').nextElementSibling).toHaveTextContent('not measured')
      expect(screen.getByText('Down from 0.3% to 0.0%.')).toBeInTheDocument()
      const statement = screen.getByText(/^These are YuHaul's own figures/)
      expect(statement.compareDocumentPosition(screen.getByText('Picked up 2,269')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // Directly under the h1 and before Yu's stage (General, BR-045 AC11).
      expect(statement.previousElementSibling).toBe(screen.getByRole('heading', { level: 1 }).closest('.page-header'))
      expect(statement.compareDocumentPosition(document.querySelector('.yu-stage') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(screen.getByText("YuHaul's own figures, not from YouTube.")).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Change trend periods in Settings' })).toHaveAttribute('href', '/settings#channel-trend')
    })

    it('mutes not measured in the funnel, the rates list and the trend table', async () => {
      vi.spyOn(api, 'getChannel').mockResolvedValue(detail())
      renderView('/analytics/channels/UCProximity?trend=keep')
      await screen.findByText('Picked up 2,269')
      const muted = (root: HTMLElement) => within(root).getAllByText('not measured')
      for (const t of muted(document.querySelector('.funnel') as HTMLElement)) expect(t).toHaveClass('figure-unknown')
      for (const t of muted(document.querySelector('.figures-dl') as HTMLElement)) expect(t).toHaveClass('figure-unknown')
      const trendTable = screen.getByRole('table', { name: /Keep trend by period/ })
      for (const t of muted(trendTable)) expect(t).toHaveClass('figure-unknown')
    })

    it('keeps same-named matched routes distinct and shows duplicate credit and recent videos', async () => {
      vi.spyOn(api, 'getChannel').mockResolvedValue(detail())
      renderView('/analytics/channels/UCProximity')
      await screen.findByText('Picked up 2,269')
      expect(screen.getByText('(3a554e96)')).toBeInTheDocument()
      expect(screen.getByText('(4c7c3b7e)')).toBeInTheDocument()
      expect(screen.getByText('Discovery & Relevance Credit')).toBeInTheDocument()
      expect(screen.getByText('First discovered')).toBeInTheDocument()
      expect(screen.getByText('Test Title')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Watch on YouTube: Test Title (opens in a new tab)' })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=v1')
      const h1 = screen.getByRole('heading', { level: 1 })
      expect(h1.nextElementSibling).toHaveTextContent('names from YouTube')
      expect(screen.getByRole('button', { name: 'About the sources' }))
        .toHaveAccessibleDescription("Channel names and titles come from YouTube. The figures are YuHaul's own.")
      // The retired retention model and advisories are gone (W2).
      for (const gone of ['User-added', 'YuHaul-routed', 'Retention Signal Provenance', 'Advisories', 'Usefulness', 'Yield']) {
        expect(screen.queryByText(gone)).not.toBeInTheDocument()
      }
    })

    it('labels a recent video without a final outcome as not decided yet', async () => {
      vi.spyOn(api, 'getChannel').mockResolvedValue(
        detail({ recent_videos: [{ id: 2, video_id: 'v2', channel_id: 'UCProximity', title: 'Still on its way', processing_state: 'discovered', final_outcome: null, discovered_at: '2026-12-10T19:39:57Z' }], recent_video_provenance: [] }),
      )
      renderView('/analytics/channels/UCProximity')
      await screen.findByText('Still on its way')
      expect(screen.getByText('Not decided yet')).toBeInTheDocument()
    })

    it('says when YuHaul has no figures for the channel', async () => {
      vi.spyOn(api, 'getChannel').mockResolvedValue(undefined)
      renderView('/analytics/channels/UCnone')
      expect(await screen.findByText('YuHaul has no statistics for this channel.')).toBeInTheDocument()
    })
  })
})
