import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Overview } from './Overview'
import { zonePlace } from '../lib/schedule'
import { ToastProvider } from '../components/ToastProvider'
import type { Overview as OverviewData } from '../api/overview'
import type { Route, RouteMatchRate, Run, VideoOutcome } from '../types'

// The departures board, Just delivered and the account mood (design §9.1, §12).

const getOverview = vi.fn()
const listRoutes = vi.fn()
const getRouteMatchRates = vi.fn()
const getRunVideos = vi.fn()
const getAccountStatus = vi.fn()
const listRuns = vi.fn()

vi.mock('../api/client', () => ({
  getOverview: () => getOverview(),
  listRoutes: () => listRoutes(),
  getRouteMatchRates: () => getRouteMatchRates(),
  getRunVideos: (...a: unknown[]) => getRunVideos(...a),
  getAccountStatus: () => getAccountStatus(),
  listRuns: () => listRuns(),
  startRun: vi.fn(),
  startDryRun: vi.fn(),
}))

const NOW = new Date(2026, 11, 9, 8, 40)
const day = (d: number, m = 11) => new Date(2026, m, d).toISOString()

const run: Run = {
  id: 42,
  started_at: day(9),
  completed_at: day(9),
  run_type: 'scheduled',
  status: 'completed',
  videos_discovered: 42,
  videos_accepted: 3,
  videos_rejected: 30,
  videos_excluded: 7,
  videos_deferred: 12,
  videos_failed: 0,
  videos_not_yet_evaluated: 0,
  quota_cost: 10000,
}

const overview: OverviewData = {
  last_run: run,
  runs_today: 1,
  quota: { daily_limit: 10000, consumed_today: 10000, remaining: 0, reset_at: new Date(2026, 11, 10, 9, 0).toISOString() },
  error_count: 0,
  deferred_count: 12,
}

function route(id: string, name: string, order: number, extra: Partial<Route> = {}): Route {
  return {
    id, name, description: '', evaluation_order: order, is_final: false, is_enabled: true,
    condition_composition: 'all', conditions: [], actions: [], exclusions: [],
    created_at: day(1, 0), updated_at: day(1, 0), ...extra,
  } as Route
}

const routes = [
  route('r1', 'New Discoveries', 1, { is_final: true }),
  route('r2', 'Ambient', 2),
  route('r3', 'Rotation', 3),
  route('r4', 'Old stuff', 0, { is_enabled: false }),
]

const rate = (route_id: string, d: number, m = 11): RouteMatchRate =>
  ({ bucket: day(d, m), route_id, route_name: route_id, evaluated: 4, matched: 1, match_rate: 0.25 })

// The real GET /api/runs/{id}/videos shape: title and channel name come only
// from current_local_metadata; there is no thumbnail or published time.
function video(id: string, routeId: string, titled = true): VideoOutcome {
  return {
    id: 1, video_id: id, channel_id: 'c',
    processing_state: 'completed', final_outcome: 'accepted',
    current_local_metadata: {
      attribution: 'current_local_not_necessarily_evaluated',
      title: titled ? `Video ${id}` : null, title_availability: titled ? 'current_local' : 'known_expired',
      channel_name: 'Chan', channel_name_availability: 'current_local',
      duration_seconds: 60, duration_availability: 'current_local',
    },
    route_decisions: [{ id: routeId, route_id: routeId, route_name: routeId, evaluation_order: 1, decision: 'matched', action_counts: { succeeded: 1, failed: 0, deferred: 0, not_attempted: 0 } }],
    continued_decision_run_ids: [],
  } as VideoOutcome
}

function setMotion(motion: 'still' | 'cozy' | 'lively', reduced = false) {
  localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ motion, chattiness: 'brief' }))
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query.includes('reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

function renderBoard() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <Overview />
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  getOverview.mockResolvedValue(overview)
  listRoutes.mockResolvedValue(routes)
  // r1 matched yesterday, r2 last 14 days ago (25 Nov), r3 nothing in the window.
  getRouteMatchRates.mockResolvedValue({ routes: [rate('r1', 8), rate('r2', 25, 10)] })
  getRunVideos.mockResolvedValue({ videos: [video('a', 'r1'), video('b', 'r1', false), video('c', 'r3')], total: 3, totalPages: 1 })
  getAccountStatus.mockResolvedValue({ connected: true, authorization_state: 'authorized' })
  listRuns.mockResolvedValue([run])
  setMotion('cozy')
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  // @ts-expect-error jsdom has no matchMedia by default
  delete window.matchMedia
})

async function boardRows() {
  const table = await screen.findByRole('table', { name: 'Departures for haul 42' })
  await waitFor(() => expect(within(table).getByRole('rowheader', { name: /Rotation/ })).toBeInTheDocument())
  return table
}

const rowText = (table: HTMLElement, name: RegExp) =>
  within(table).getByRole('rowheader', { name }).closest('tr')!.textContent

describe('Departures board', () => {
  it.each(['pending', 'failed'] as const)('does not claim all quiet when the finished haul read is %s', async (state) => {
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, run_type: 'dry_run' }, quota: { ...overview.quota, remaining: 100 }, schedule_status: null })
    if (state === 'pending') listRuns.mockReturnValue(new Promise(() => {}))
    else listRuns.mockRejectedValue(new Error('down'))
    setMotion('still')
    localStorage.setItem('yuhaul.yu-looks', JSON.stringify({ motion: 'still', chattiness: 'chatty' }))
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    if (state === 'failed') await screen.findByText('The latest production haul could not be read.')
    const routeLink = await screen.findByRole('link', { name: /New Discoveries/ })
    expect(routeLink).toHaveAttribute('href', '/routes/r1')
    expect(routeLink.closest('tr')).toHaveTextContent(state === 'failed' ? 'Route status unavailable' : 'Loading route status…')
    expect(routeLink.closest('tr')).not.toHaveTextContent('QUIET')
    expect(within(stage).getByText('Yu · ready')).toBeInTheDocument()
    expect(stage.querySelectorAll('.ui-bubble__text')).toHaveLength(0)
  })

  it.each(['pending', 'failed'] as const)('keeps known schedule information when the finished haul read is %s', async (state) => {
    const schedule = { state: 'off', enabled: false, next_run_at: null, zone: { source: 'saved' as const, name: 'UTC', utc_offset_seconds: 0 } }
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, run_type: 'dry_run' }, quota: { ...overview.quota, remaining: 100 }, schedule_status: schedule })
    if (state === 'pending') listRuns.mockReturnValue(new Promise(() => {}))
    else listRuns.mockRejectedValue(new Error('down'))
    setMotion('still')
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    if (state === 'failed') await screen.findByText('The latest production haul could not be read.')
    expect(within(stage).getByText('Scheduling is off.')).toBeInTheDocument()
  })

  it('restores ready or proud speech when the finished haul is known', async () => {
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, run_type: 'dry_run' }, quota: { ...overview.quota, remaining: 100 }, schedule_status: null })
    listRuns.mockResolvedValue([])
    setMotion('still')
    const first = renderBoard()
    expect(await screen.findByText('All quiet.')).toBeInTheDocument()
    first.unmount()
    listRuns.mockResolvedValue([run])
    renderBoard()
    expect(await screen.findByText('I delivered 3 videos in haul 42.')).toBeInTheDocument()
  })

  it('keeps higher-priority error speech when the finished haul read fails', async () => {
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, run_type: 'dry_run' }, error_count: 1, quota: { ...overview.quota, remaining: 100 } })
    listRuns.mockRejectedValue(new Error('down'))
    setMotion('still')
    renderBoard()
    expect(await screen.findByText('1 thing went wrong and is waiting in Errors.')).toBeInTheDocument()
  })

  it('uses the known haul count for Proud even if its video read is pending', async () => {
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 100 } })
    getRunVideos.mockReturnValue(new Promise(() => {}))
    setMotion('still')
    renderBoard()
    expect(await screen.findByText('I delivered 3 videos in haul 42.')).toBeInTheDocument()
    expect(screen.getByText('Loading delivered videos…')).toBeInTheDocument()
  })

  it('releases routes and deliveries independently of optional reads', async () => {
    getRouteMatchRates.mockReturnValue(new Promise(() => {}))
    getAccountStatus.mockReturnValue(new Promise(() => {}))
    renderBoard()
    const table = await boardRows()
    await waitFor(() => expect(rowText(table, /New Discoveries/)).toContain('+2'))
    expect(await screen.findByText('Video a')).toBeInTheDocument()
    expect(within(table).getByRole('link', { name: 'Holding bay (deferred)' })).toBeInTheDocument()
  })

  it('distinguishes pending, failed, and empty section reads while keeping the queue available', async () => {
    let resolveRoutes!: (value: Route[]) => void
    let rejectVideos!: (reason: Error) => void
    listRoutes.mockReturnValue(new Promise<Route[]>((resolve) => { resolveRoutes = resolve }))
    getRunVideos.mockReturnValue(new Promise((_, reject) => { rejectVideos = reject }))
    renderBoard()
    expect(await screen.findByText('Loading routes…')).toBeInTheDocument()
    expect(screen.getByText('Loading delivered videos…')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Holding bay (deferred)' })).toBeInTheDocument()
    // The loading placeholder can precede the effect that subscribes to this promise.
    await waitFor(() => expect(getRunVideos).toHaveBeenCalled())
    await act(async () => { resolveRoutes([]); rejectVideos(new Error('down')) })
    expect(await screen.findByText('No routes yet.')).toBeInTheDocument()
    expect(screen.getByText('The delivered videos of haul 42 could not be read.')).toBeInTheDocument()
    expect(screen.queryByText('Loading routes…')).not.toBeInTheDocument()
  })

  it('shows routes while the latest finished haul is still being identified', async () => {
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, status: 'running' } })
    listRuns.mockReturnValue(new Promise(() => {}))
    renderBoard()
    const link = await screen.findByRole('link', { name: /New Discoveries/ })
    expect(link.closest('tr')).toHaveTextContent('Loading route status…')
    expect(link.closest('tr')).not.toHaveTextContent('QUIET')
    expect(screen.getByRole('link', { name: 'Holding bay (deferred)' })).toBeInTheDocument()
  })

  it('preserves focused routes and reconnect notice while a new haul refreshes independently', async () => {
    let resolveRoutes!: (value: Route[]) => void
    let resolveAccount!: (value: unknown) => void
    let resolveVideos!: (value: unknown) => void
    getOverview.mockResolvedValueOnce({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: { ...run, status: 'running' } })
      .mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: { ...run, id: 43 } })
    getAccountStatus.mockResolvedValue({ connected: false, authorization_state: 'reconnect_required' })
    getRunVideos.mockResolvedValue({ videos: [video('old', 'r1')], totalPages: 1 })
    renderBoard()
    const table = await boardRows()
    await waitFor(() => expect(rowText(table, /New Discoveries/)).toContain('+1'))
    await screen.findByRole('link', { name: 'Reconnect' })
    listRoutes.mockReturnValue(new Promise((resolve) => { resolveRoutes = resolve }))
    getAccountStatus.mockReturnValue(new Promise((resolve) => { resolveAccount = resolve }))
    getRunVideos.mockReturnValue(new Promise((resolve) => { resolveVideos = resolve }))
    const link = screen.getByRole('link', { name: /New Discoveries/ })
    link.focus()
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    const next = await screen.findByRole('table', { name: 'Departures for haul 43' })
    expect(link).toHaveFocus()
    expect(rowText(next, /New Discoveries/)).toContain('Loading route status…')
    expect(rowText(next, /New Discoveries/)).not.toContain('+1')
    expect(screen.getByRole('link', { name: 'Reconnect' })).toBeInTheDocument()
    await act(async () => {
      resolveRoutes(routes)
      resolveAccount({ connected: true, authorization_state: 'authorized' })
      resolveVideos({ videos: [], totalPages: 1 })
    })
    await waitFor(() => expect(rowText(next, /New Discoveries/)).toContain('○ QUIET'))
    expect(link).toHaveFocus()
  })

  it('updates the same live regions when route and delivery reads fail', async () => {
    let rejectRoutes!: (reason: Error) => void
    let rejectVideos!: (reason: Error) => void
    listRoutes.mockReturnValue(new Promise((_, reject) => { rejectRoutes = reject }))
    getRunVideos.mockReturnValue(new Promise((_, reject) => { rejectVideos = reject }))
    renderBoard()
    const routeStatus = (await screen.findByText('Loading routes…'))
    const deliveryStatus = screen.getByText('Loading route deliveries…')
    expect(routeStatus).toHaveAttribute('role', 'status')
    expect(deliveryStatus).toHaveAttribute('role', 'status')
    await act(async () => { rejectRoutes(new Error('down')); rejectVideos(new Error('down')) })
    expect(routeStatus).toHaveTextContent('Routes could not be read')
    expect(deliveryStatus).toHaveTextContent('Route deliveries could not be read')
  })

  it('shows delivered videos while routes are still loading', async () => {
    listRoutes.mockReturnValue(new Promise(() => {}))
    renderBoard()
    expect(await screen.findByText('Video a')).toBeInTheDocument()
    expect(screen.getByText('Loading routes…')).toBeInTheDocument()
    expect(screen.queryByText(/Routes could not be read/)).not.toBeInTheDocument()
  })

  it('shows a loading route status rather than quiet while deliveries are pending', async () => {
    getRunVideos.mockReturnValue(new Promise(() => {}))
    renderBoard()
    const table = await boardRows()
    expect(rowText(table, /New Discoveries/)).toContain('Loading route status…')
    expect(rowText(table, /New Discoveries/)).not.toContain('QUIET')
  })

  it('keeps same-haul data visible during a refresh and replaces it when reads settle', async () => {
    let resolveRefresh!: (value: unknown) => void
    getOverview.mockResolvedValueOnce({ ...overview, last_run: { ...run, status: 'running' } })
      .mockResolvedValue(overview)
    getRunVideos.mockResolvedValueOnce({ videos: [video('old', 'r1')], totalPages: 1 })
      .mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve }))
    renderBoard()
    const table = await boardRows()
    await waitFor(() => expect(rowText(table, /New Discoveries/)).toContain('+1'))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(getRunVideos).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Video old')).toBeInTheDocument()
    expect(screen.queryByText('Loading delivered videos…')).not.toBeInTheDocument()
    await act(async () => { resolveRefresh({ videos: [video('new', 'r1')], totalPages: 1 }) })
    expect(await screen.findByText('Video new')).toBeInTheDocument()
  })

  it('ignores late deliveries from the previous haul after a refresh', async () => {
    let resolveOld!: (value: unknown) => void
    getOverview.mockResolvedValueOnce({ ...overview, last_run: { ...run, status: 'running' } })
      .mockResolvedValue({ ...overview, last_run: { ...run, id: 43 } })
    getRunVideos.mockImplementation((id: number) => id === 42
      ? new Promise((resolve) => { resolveOld = resolve })
      : Promise.resolve({ videos: [video('new', 'r1')], totalPages: 1 }))
    renderBoard()
    await waitFor(() => expect(getRunVideos).toHaveBeenCalledWith(42, expect.anything()))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(await screen.findByText('Video new')).toBeInTheDocument()
    await act(async () => { resolveOld({ videos: [video('old', 'r1')], totalPages: 1 }) })
    expect(screen.queryByText('Video old')).not.toBeInTheDocument()
    expect(screen.getByText('Video new')).toBeInTheDocument()
  })

  it('ignores an older same-haul request that finishes after the refresh', async () => {
    let resolveOld!: (value: unknown) => void
    getOverview.mockResolvedValueOnce({ ...overview, last_run: { ...run, id: 44, status: 'running' } })
      .mockResolvedValue({ ...overview, last_run: { ...run, id: 45, status: 'running' } })
    getRunVideos.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValue({ videos: [video('new', 'r1')], totalPages: 1 })
    renderBoard()
    await waitFor(() => expect(getRunVideos).toHaveBeenCalledTimes(1))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(getRunVideos).toHaveBeenCalledTimes(2))
    const table = await boardRows()
    await waitFor(() => expect(rowText(table, /New Discoveries/)).toContain('+1'))
    await act(async () => { resolveOld({ videos: [video('old', 'r1'), video('old2', 'r1')], totalPages: 1 }) })
    expect(rowText(table, /New Discoveries/)).toContain('+1')
  })

  it.each([
    [4, 0, 'rejected', 'Turned away'],
    [0, 4, 'excluded', 'No entry'],
    [4, 2, 'rejected', 'Turned away'],
    [0, 0, 'rejected', 'Turned away'],
  ])('links %i turned away and %i no entry to %s', async (rejected, excluded, outcome, destination) => {
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, videos_rejected: rejected, videos_excluded: excluded } })
    renderBoard()
    const table = await boardRows()
    const row = within(table).getByRole('rowheader', { name: /Turned away/ }).closest('tr')!
    const primary = within(row).getByRole('link', { name: /^Turned away \/ No entry/ })
    expect(primary).toHaveAccessibleName(`Turned away / No entry, ${rejected} turned away, ${excluded} no entry, open ${destination}`)
    expect(primary).toHaveAttribute('href', `/runs/42?outcome=${outcome}`)
    const secondary = within(row).queryByRole('link', { name: 'No entry →' })
    expect(within(row).getAllByRole('link')).toHaveLength(rejected > 0 && excluded > 0 ? 2 : 1)
    if (rejected > 0 && excluded > 0) {
      expect(secondary).toHaveAttribute('href', '/runs/42?outcome=excluded')
      expect(secondary).toHaveClass('board-narrow-none')
    } else {
      expect(secondary).not.toBeInTheDocument()
    }
  })

  it('shows route rows with delivered counts and statuses, then the queue rows', async () => {
    renderBoard()
    const table = await boardRows()
    expect(rowText(table, /New Discoveries/)).toBe('01 New Discoveries LAST STOP+2● ON TIME')
    expect(rowText(table, /Ambient/)).toBe('02 Ambient0▲ NOTHING IN 14 DAYS')
    expect(rowText(table, /Rotation/)).toBe('03 Rotation+1● ON TIME')
    expect(rowText(table, /Old stuff/)).toBe('– Old stuff0PARKED')
    expect(rowText(table, /Holding bay/)).toMatch(/^Holding bay \(deferred\)12◷ AFTER \S/)
    expect(rowText(table, /^Errors$/)).toBe('Errors0● CLEAR')
    expect(rowText(table, /Turned away/)).toBe('Turned away / No entry30 / 7No entry →')
    expect(within(table).getByRole('link', { name: /Ambient/ })).toHaveAttribute('href', '/routes/r2')
    const holding = within(table).getByRole('link', { name: 'Holding bay (deferred)' })
    expect(holding).toHaveAttribute('href', '/errors?tab=deferred')
    expect(holding).toHaveAttribute('aria-label', 'Holding bay (deferred)')
    expect(holding.querySelector('.board-narrow-none')?.textContent).toBe(' (deferred)')
    expect(within(table).getByRole('link', { name: 'Errors' })).toHaveAttribute('href', '/errors')
    expect(within(table).getByRole('link', { name: /^Turned away \/ No entry/ })).toHaveAttribute('href', '/runs/42?outcome=rejected')
    expect(getRunVideos).toHaveBeenCalledWith(42, expect.objectContaining({ outcome: 'accepted' }))
  })

  it('shows the Christmas countdown in December', async () => {
    renderBoard()
    await boardRows()
    expect(screen.getByText('🎄 15 days to Christmas Eve')).toBeInTheDocument()
  })

  it('keeps the Christmas lights and countdown on Lucia day (13 Dec), when only Yu’s outfit changes', async () => {
    vi.setSystemTime(new Date(2026, 11, 13, 12, 0))
    const { container } = renderBoard()
    await boardRows()
    expect(screen.getByText('🎄 11 days to Christmas Eve')).toBeInTheDocument()
    expect(container.querySelector('.board-wrap')).toHaveClass('board-wrap--christmas')
    expect(container.querySelector('svg.yu')).toHaveAttribute('data-outfit', 'lucia')
  })

  it('falls back to counts only when match rates cannot be read', async () => {
    getRouteMatchRates.mockRejectedValue(new Error('down'))
    renderBoard()
    const table = await boardRows()
    expect(rowText(table, /Ambient/)).toBe('02 Ambient0')
    expect(rowText(table, /New Discoveries/)).toContain('● ON TIME')
    expect(screen.queryByText(/hasn't added anything/)).not.toBeInTheDocument()
  })

  it('reads Unknown, never 0, when the delivered videos cannot be read', async () => {
    getRunVideos.mockRejectedValue(new Error('down'))
    renderBoard()
    const table = await boardRows()
    expect(rowText(table, /New Discoveries/)).toBe('01 New Discoveries LAST STOPUnknownRoute status unavailable')
    expect(screen.getByText('The delivered videos of haul 42 could not be read.')).toBeInTheDocument()
  })

  it('adds the quiet-route bubble for a route quiet more than 14 days', async () => {
    getRouteMatchRates.mockResolvedValue({ routes: [rate('r1', 8), rate('r2', 20, 10), rate('r3', 8)] })
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText("Route 02 · Ambient hasn't added anything in 19 days.")).toBeInTheDocument()
  })
})

// The phone fold (§9.1 "The phone fold (US-101)"): at 480 px and narrower
// compact words, one line per row; the words left out stay readable. The
// width switch is CSS, so these check the markup the CSS acts on and the rules.
describe('Phone fold layout (≤ 480 px)', () => {
  const css = readFileSync(join(process.cwd(), 'src/views/board.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const compact = css.split('@media (max-width: 640px) {')[1].split('\n}\n')[0]
  const narrow = css.split('@media (max-width: 480px) {')[1].split('\n}\n')[0]
  const rule = (block: string, sel: string) => [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(',').map((x) => x.trim()).includes(sel)).map((m) => m[2]).join(';')

  it('"▲ NOTHING IN {d} DAYS" shows "▲ {d} DAYS" with "NOTHING IN" visually hidden but read', async () => {
    renderBoard()
    const table = await boardRows()
    const status = within(table).getByRole('rowheader', { name: /Ambient/ }).closest('tr')!.querySelector('td:last-child')!
    expect(status).toHaveTextContent('▲ NOTHING IN 14 DAYS')
    expect(status.querySelector('.board-narrow-sr')).toHaveTextContent('NOTHING IN')
  })

  it('the last-stop tag shows "LAST" and still reads "last stop"', async () => {
    renderBoard()
    const table = await boardRows()
    const tag = within(table).getByRole('link', { name: /New Discoveries/ }).querySelector('.board-tag')!
    expect(tag).toHaveTextContent('LAST STOP')
    expect(tag.querySelector('.board-narrow-sr')).toHaveTextContent('STOP')
  })

  it('Turned away / No entry hides the secondary link on phones; the row link names its destination', async () => {
    renderBoard()
    const table = await boardRows()
    const row = within(table).getByRole('rowheader', { name: /Turned away/ }).closest('tr')!
    const link = within(row).getByRole('link', { name: /^Turned away/ })
    expect(link).toHaveAccessibleName('Turned away / No entry, 30 turned away, 7 no entry, open Turned away')
    expect(within(row).getByText('No entry →')).toHaveClass('board-narrow-none')
  })

  it('the header drops its visible "Departures · " prefix; the caption still names the board', async () => {
    renderBoard()
    const table = await boardRows()
    const header = document.querySelector('.ui-board__header')!
    expect(header.querySelector('.board-narrow-sr')).toHaveTextContent('Departures ·')
    expect(table.querySelector('caption')).toHaveTextContent('Departures for haul 42')
  })

  it('the Christmas countdown has a compact form "🎄 {n} DAYS" read as "{n} days to Christmas Eve"', async () => {
    renderBoard()
    await boardRows()
    const compact = document.querySelector('.board-countdown--narrow')!
    expect(compact.querySelector('[aria-hidden="true"]')).toHaveTextContent('🎄 15 DAYS')
    expect(compact.querySelector('.sr-only')).toHaveTextContent('15 days to Christmas Eve')
    expect(screen.getByText('🎄 15 days to Christmas Eve')).toHaveClass('board-narrow-none')
  })

  // The header's own width depends on whether the countdown is in it, as in a
  // browser: a decision that re-measures the header after hiding the countdown
  // finds room again and flips back (PR #40 recheck). A ResizeObserver that
  // reports on observe, as browsers do, exposes that.
  function narrowHeader(headerWidth: number) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 480px'), media: query, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    const HAUL = 200
    const COUNTDOWN = 80
    const shown = (h: HTMLElement) => {
      const c = h.querySelector<HTMLElement>('.board-countdown--narrow')
      return c !== null && c.style.visibility !== 'hidden'
    }
    const spies = [
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('ui-board__header')) return HAUL + (shown(this) ? 8 + COUNTDOWN : 0)
        return this.classList.contains('board-header-haul') ? HAUL : 0
      }),
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('ui-board__header') ? headerWidth : 0
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('board-countdown--narrow')) return COUNTDOWN
        return this.classList.contains('board-header-haul') ? HAUL : 0
      }),
    ]
    const RO = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      constructor(private cb: () => void) {}
      observe() { queueMicrotask(() => this.cb()) }
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver
    return () => { spies.forEach((sp) => sp.mockRestore()); globalThis.ResizeObserver = RO }
  }
  const countdownState = () => {
    const c = document.querySelector<HTMLElement>('.board-countdown--narrow')
    return c === null ? 'absent' : c.style.visibility === 'hidden' ? 'hidden' : 'shown'
  }

  it('hides the compact countdown when the header line can\'t hold it, and keeps it hidden', async () => {
    const restore = narrowHeader(260)
    renderBoard()
    await boardRows()
    await waitFor(() => expect(countdownState()).toBe('hidden'))
    // Stays hidden after the observer's first report and later checks.
    await new Promise((r) => setTimeout(r, 50))
    expect(countdownState()).toBe('hidden')
    // Hidden from assistive technology too while not shown.
    expect(document.querySelector('.board-countdown--narrow')).toHaveAttribute('aria-hidden', 'true')
    restore()
  })

  it('shows the compact countdown when the header line holds it', async () => {
    const restore = narrowHeader(300)
    renderBoard()
    await boardRows()
    await new Promise((r) => setTimeout(r, 50))
    expect(countdownState()).toBe('shown')
    expect(document.querySelector('.board-countdown--narrow')).not.toHaveAttribute('aria-hidden')
    restore()
  })

  it('CSS at ≤ 480 px: compact words, one line per row, no seasonal height, tight spacing', () => {
    expect(rule(css, '.board-wrap .ui-board__row th a')).toMatch(/min-height:\s*24px/)
    expect(rule(css, '.board-why')).toMatch(/min-height:\s*24px/)
    // Visually hidden but read; or not shown at all.
    expect(rule(narrow, '.board-narrow-sr')).toMatch(/clip-path:\s*inset\(50%\)/)
    expect(rule(narrow, '.board-narrow-none')).toMatch(/display:\s*none/)
    expect(rule(css, '.board-wide-none')).toMatch(/display:\s*none/)
    expect(rule(narrow, '.board-wide-none')).toMatch(/display:\s*inline/)
    // Route, count and status share one line when they fit. Allow enlarged text to wrap.
    expect(rule(compact, '.board-wrap .ui-board__row')).toMatch(/grid-template-columns:\s*minmax\(7rem, 1fr\) auto auto/)
    expect(rule(compact, '.board-wrap .ui-board__row td')).toMatch(/overflow-wrap:\s*anywhere/)
    // The header is one line, the countdown at its right end.
    expect(rule(narrow, '.board-wrap .ui-board__header')).toMatch(/flex-wrap:\s*nowrap/)
    expect(rule(narrow, '.board-countdown--narrow')).toMatch(/margin-left:\s*auto/)
    // Lights on the top border, snow cap over the top edge: no extra height.
    const xmas = rule(narrow, '.board-wrap--christmas .ui-board')
    expect(xmas).toMatch(/border-top:\s*0/)
    expect(xmas).toMatch(/padding-top:\s*8px/)
    // Spacing.
    expect(rule(narrow, '.board-wrap .ui-board')).toMatch(/margin-bottom:\s*8px/)
    expect(rule(css, '.board-wrap > p[role="status"]:empty')).toMatch(/margin:\s*0/)
    expect(rule(narrow, '.board-delivered')).toMatch(/padding:\s*10px 12px 12px/)
    expect(rule(narrow, '.board-delivered .source-row')).toMatch(/row-gap:\s*0/)
    // Rule 1: 28 px rows, one 18 px text line with 5 px above and below.
    expect(rule(compact, '.board-wrap .ui-board__row th')).toMatch(/padding:\s*5px 6px/)
    expect(rule(compact, '.board-wrap .ui-board__row th')).toMatch(/line-height:\s*1\.125rem/)
    // Rule 7: one counter per width; at ≤ 480 px it sits on the label's line, left.
    expect(rule(narrow, '.postcards__info .postcards__counter')).toMatch(/display:\s*none/)
    expect(rule(css, '.postcards__counter--phone')).toMatch(/display:\s*none/)
    expect(rule(narrow, '.postcards__counter--phone')).toMatch(/display:\s*block/)
    expect(rule(narrow, '.postcards__counter--phone')).toMatch(/font-size:\s*12\.5px/)
    expect(rule(narrow, '.postcards__counter--phone')).toMatch(/font-variant-numeric:\s*tabular-nums/)
    expect(rule(narrow, '.board-delivered .source-row')).toMatch(/column-gap:\s*8px/)
    // The heading has its own line; the counter and the label share the next.
    expect(rule(narrow, '.board-delivered .source-row')).toMatch(/display:\s*grid/)
    expect(rule(narrow, '.board-delivered .source-row > .ui-panel__title')).toMatch(/grid-column:\s*1 \/ -1/)
    expect(rule(narrow, '.board-delivered .source-row .source-label')).toMatch(/grid-column:\s*2/)
  })
})

describe('Latest production haul', () => {
  // A simulation is never a delivery (design §9.1, §6.2): the Board reads the
  // latest finished production haul even when a test drive is newer.
  it('ignores a newer test drive for the header, counts, Just delivered and proud', async () => {
    const drive: Run = { ...run, id: 50, run_type: 'dry_run', videos_accepted: 9, videos_rejected: 1, videos_excluded: 1 }
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: drive })
    listRuns.mockResolvedValue([drive, run])
    renderBoard()
    const table = await boardRows()
    expect(rowText(table, /Turned away/)).toBe('Turned away / No entry30 / 7No entry →')
    expect(getRunVideos).toHaveBeenCalledWith(42, expect.anything())
    expect(getRunVideos).not.toHaveBeenCalledWith(50, expect.anything())
    const panel = (await screen.findByRole('heading', { name: 'Just delivered' })).closest('section')!
    expect(within(panel).getByRole('link', { name: 'Video a' })).toHaveAttribute('href', '/runs/42/video/a')
    const stage = screen.getByRole('region', { name: "Yu's summary" })
    expect(within(stage).getByText('Yu · proud')).toBeInTheDocument()
    expect(within(stage).getByText('I delivered 3 videos in haul 42.')).toBeInTheDocument()
    expect(screen.queryByText(/haul 50/)).not.toBeInTheDocument()
  })

  it('shows no deliveries when only simulations exist', async () => {
    const drive: Run = { ...run, id: 50, run_type: 'backtest', videos_accepted: 9 }
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: drive })
    listRuns.mockResolvedValue([drive])
    renderBoard()
    const table = await screen.findByRole('table', { name: 'Departures' })
    expect(await within(table).findByText('No production hauls yet.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Just delivered' })).not.toBeInTheDocument()
    expect(getRunVideos).not.toHaveBeenCalled()
    const stage = screen.getByRole('region', { name: "Yu's summary" })
    expect(within(stage).getByText('Yu · ready')).toBeInTheDocument()
  })
})

describe('Board reading order (§9.1, decision by General 2026-12-10)', () => {
  // On a phone the first delivered video must follow the board directly, so
  // Just delivered comes before Haul Now, the latest-haul status and Quota.
  it('board, Just delivered, Haul Now, latest haul status, then Quota', async () => {
    renderBoard()
    await boardRows()
    const panel = (await screen.findByRole('heading', { name: 'Just delivered' })).closest('section')!
    await within(panel).findAllByText('Postcard 1 of 3')
    const order = [
      screen.getByRole('table', { name: 'Departures for haul 42' }),
      panel,
      screen.getByRole('button', { name: /Haul Now/ }),
      screen.getByRole('region', { name: 'Latest haul' }),
      screen.getByRole('heading', { name: 'Quota today' }),
    ]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('while a haul executes, its phase region takes Just delivered\'s place under the board', async () => {
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: { ...run, status: 'running', current_phase: 'routing' } })
    renderBoard()
    const phases = await screen.findByRole('list', { name: 'Haul phases' })
    const table = screen.getByRole('table')
    expect(table.compareDocumentPosition(phases) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(phases.compareDocumentPosition(screen.getByRole('button', { name: /Haul Now/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Just delivered', () => {
  it('shows the postcard stack of the latest haul, numbered by today\'s board, with Yu cover art', async () => {
    renderBoard()
    const panel = (await screen.findByRole('region', { name: 'Just delivered' }))
    await within(panel).findAllByText('Postcard 1 of 3')
    expect(within(panel).getByRole('link', { name: 'Video a' })).toHaveAttribute('href', '/runs/42/video/a')
    expect(within(panel).getByText('Chan · 1:00')).toBeInTheDocument()
    expect(within(panel).getByText('→ route 01 · r1')).toBeInTheDocument()
    expect(panel.querySelector('.postcard__postmark')).toHaveTextContent(/^ROUTE 01/)
    // No YouTube image anywhere: the picture is YuHaul's own art.
    expect(panel.querySelectorAll('img')).toHaveLength(0)
    expect(panel.querySelector('.postcard--top svg.cover-art')).not.toBeNull()
    // The next titles include one the depot no longer holds; the video ID is never passed off as a title.
    const next = within(panel).getByRole('list', { name: 'Up next' })
    expect(within(next).getByRole('button', { name: 'Show postcard 2: Video title unavailable — local metadata expired · Video ID b' })).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'All 3 in haul 42 ›' })).toHaveAttribute('href', '/runs/42?outcome=accepted')
  })

  // BR-048: the label follows the heading, before the data; each video has
  // Watch on YouTube, and the title still opens the Journey.
  it('credits YouTube and YuHaul\'s art after its heading and offers the top postcard on YouTube', async () => {
    renderBoard()
    const panel = await screen.findByRole('region', { name: 'Just delivered' })
    await within(panel).findAllByText('Postcard 1 of 3')
    const info = within(panel).getByRole('button', { name: 'About the sources' })
    expect(info).toHaveAccessibleDescription('Titles and channel names come from YouTube. Cover art is drawn by YuHaul.')
    expect(within(panel).getByText('from YouTube · art by YuHaul')).toBeInTheDocument()
    const order = Array.from(panel.querySelectorAll('h2, button, a:not([tabindex="-1"])')).map((e) => e.textContent)
    expect(order.slice(0, 4)).toEqual(['Just delivered', 'ⓘ', 'Video a', 'Watch on YouTube ↗'])
    expect(within(panel).getAllByRole('link', { name: /^Watch on YouTube/ })).toHaveLength(1)
    expect(within(panel).getByRole('link', { name: 'Watch on YouTube: Video a (opens in a new tab)' })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=a')
    // The departures board shows nothing from YouTube.
    expect(screen.getAllByRole('button', { name: 'About the sources' })).toHaveLength(1)
  })

  it('has no source label when nothing was delivered', async () => {
    getRunVideos.mockResolvedValue({ videos: [], total: 0, totalPages: 1 })
    renderBoard()
    expect(await screen.findByText('Nothing delivered in haul 42.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'About the sources' })).not.toBeInTheDocument()
    expect(screen.queryByText('from YouTube')).not.toBeInTheDocument()
  })

  it('is replaced by the phase list while a haul is executing', async () => {
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 }, last_run: { ...run, status: 'running', current_phase: 'routing' } })
    renderBoard()
    const phases = await screen.findByRole('list', { name: 'Haul phases' })
    expect(within(phases).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '✓picking up (done)', '✓no-entry check (done)', '✓duplicate check (done)', '●routes (now)', '○playlists (not yet)',
    ])
    expect(screen.queryByRole('heading', { name: 'Just delivered' })).not.toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })
})

describe('Account', () => {
  it('makes Yu need you when the account needs reconnecting', async () => {
    getAccountStatus.mockResolvedValue({ connected: false, authorization_state: 'reconnect_required' })
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 10 } })
    renderBoard()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · needs you')).toBeInTheDocument()
    expect(within(stage).getByText("YouTube isn't accepting my access. Can you reconnect me?")).toBeInTheDocument()
    expect(within(stage).getByRole('link', { name: 'Reconnect' })).toHaveAttribute('href', '/settings#youtube-account')
  })
})

describe('Motion', () => {
  // §8 limit (decision by General, PR #28): nothing moving in front of text or
  // controls. Board particles and confetti sit in a layer under the board's
  // and the panel's content, above their backgrounds.
  it('board particles and confetti are layered behind the text and controls', () => {
    const boardCss = readFileSync(join(process.cwd(), 'src/views/board.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const z = (selector: string) => {
      const rule = [...boardCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].split(',').map((x) => x.trim()).includes(selector))
      return rule ? Number(rule[2].match(/z-index:\s*(\d+)/)?.[1]) : NaN
    }
    expect(z('.board-particles')).toBe(1)
    expect(z('.board-confetti')).toBe(1)
    expect(z('.board-wrap .ui-board > *')).toBe(2)
    expect(z('.board-delivered > :not(.board-confetti)')).toBe(2)
    // The board itself makes no stacking context, so the layers interleave.
    expect(boardCss).not.toMatch(/\.board-wrap \.ui-board \{[^}]*z-index/)
  })

  it('Lively adds board particles and confetti once for new deliveries', async () => {
    setMotion('lively')
    const first = renderBoard()
    await screen.findByTestId('board-particles')
    expect(await screen.findByTestId('board-confetti')).toBeInTheDocument()
    first.unmount()
    renderBoard()
    await screen.findByTestId('board-particles')
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0))
    expect(screen.queryByTestId('board-confetti')).not.toBeInTheDocument()
  })

  it.each([
    ['reduced motion', 'lively', true],
    ['Still', 'still', false],
  ] as const)('%s disables particles, confetti and the pulsing phase dot', async (_n, level, reduced) => {
    setMotion(level, reduced)
    getOverview.mockResolvedValue({ ...overview, last_run: { ...run, status: 'running', current_phase: 'routing' } })
    renderBoard()
    await screen.findByRole('list', { name: 'Haul phases' })
    expect(screen.queryByTestId('board-particles')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-confetti')).not.toBeInTheDocument()
    expect(document.querySelector('.board-phase__mark--pulse')).toBeNull()
  })
})

// Next haul (§9.1) and the schedule's Needs you (§6.2, §6.3), BR-016 AC6–AC7.8.
describe('Next haul on the Board', () => {
  // An instant written with a given offset (minutes east), as the server
  // writes next_run_at in the schedule zone.
  function withOffset(at: Date, minutes: number): string {
    const sign = minutes < 0 ? '-' : '+'
    const abs = Math.abs(minutes)
    const wall = new Date(at.getTime() + minutes * 60000).toISOString().slice(0, 19)
    return `${wall}${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
  }
  const next = new Date(2026, 11, 9, 12, 0)
  const localOffset = -next.getTimezoneOffset()
  const clock = next.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const zone = { source: 'saved' as const, name: 'Europe/Oslo', utc_offset_seconds: 3600 }

  it('says when the next haul is and links to Settings → Schedule', async () => {
    localStorage.setItem('yuhaul.yu.proud-seen-run', '42') // Ready, not Proud
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 5000 }, schedule_status: { state: 'on', enabled: true, next_run_at: withOffset(next, localOffset), zone } })
    renderBoard()
    const link = await screen.findByRole('link', { name: `Next haul today at ${clock}` })
    expect(link).toHaveAttribute('href', '/settings#schedule')
    expect(link.querySelector('time')).toHaveAttribute('datetime', withOffset(next, localOffset))
    expect(await screen.findByText(new RegExp(`Next haul at ${clock}\\.`))).toBeInTheDocument()
  })

  it('names the viewer zone when its clock differs from the schedule zone', async () => {
    getOverview.mockResolvedValue({ ...overview, schedule_status: { state: 'on', enabled: true, next_run_at: withOffset(next, localOffset + 60), zone } })
    renderBoard()
    const viewer = Intl.DateTimeFormat().resolvedOptions().timeZone
    const link = await screen.findByRole('link', { name: /^Next haul today at / })
    // Wider than 480 px the full zone name; at 480 px and narrower its place (only one is displayed).
    // (In a zone such as UTC both forms read the same.)
    expect(link.querySelector('.board-narrow-none')!.textContent).toBe(` · ${viewer} time`)
    expect(link.querySelector('.board-wide-none')!.textContent).toBe(` · ${zonePlace(viewer)} time`)
    expect(link.textContent!.startsWith(`Next haul today at ${clock}`)).toBe(true)
  })

  it('says scheduling is off, and shows no line when the read has no schedule', async () => {
    getOverview.mockResolvedValue({ ...overview, schedule_status: { state: 'off', enabled: false, next_run_at: null, zone } })
    const { unmount } = renderBoard()
    expect(await screen.findByRole('link', { name: 'Scheduling is off.' })).toBeInTheDocument()
    unmount()
    getOverview.mockResolvedValue(overview)
    renderBoard()
    await boardRows()
    expect(screen.queryByRole('link', { name: /Next haul|Scheduling|Scheduled hauls/ })).not.toBeInTheDocument()
  })

  it('makes Yu need you when the saved schedule zone cannot be loaded', async () => {
    getOverview.mockResolvedValue({ ...overview, schedule_status: { state: 'zone_unavailable', enabled: true, next_run_at: null, zone: { ...zone, utc_offset_seconds: null } } })
    renderBoard()
    expect(await screen.findByRole('link', { name: "▲ Scheduled hauls stopped: the time zone can't be loaded" })).toBeInTheDocument()
    expect(await screen.findByText('Yu · needs you')).toBeInTheDocument()
    expect(screen.getByText("I can't start scheduled hauls: this server can't load their time zone, Europe/Oslo.")).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Fix the schedule' })[0]).toHaveAttribute('href', '/settings#schedule')
  })

  it('keeps a schedule with no upcoming time visible while Yu stays calm', async () => {
    getOverview.mockResolvedValue({ ...overview, quota: { ...overview.quota, remaining: 5000 }, schedule_status: { state: 'no_upcoming_time', enabled: true, next_run_at: null, zone } })
    renderBoard()
    expect(await screen.findByRole('link', { name: '▲ Scheduled hauls stopped: no time in the coming year' })).toBeInTheDocument()
    expect(screen.queryByText('Yu · needs you')).not.toBeInTheDocument()
  })
})
