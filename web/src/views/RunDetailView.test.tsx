import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { RunDetailView, RUN_POLL_INTERVAL_MS } from './RunDetailView'
import { ToastProvider } from '../components/ToastProvider'
import * as sourceApi from '../api/source-failures'
import { DepotContext, type DepotState } from '../yu/depot'
import type { Overview } from '../api/overview'

// The outcome filter is a group of chips (radios) over the same server filter.
function chooseOutcome(group: string, value: string) {
  const radio = within(screen.getByRole('group', { name: group })).getAllByRole('radio').find((r) => (r as HTMLInputElement).value === value)!
  fireEvent.click(radio)
}
import type { Run, RunStatus, VideoFinalOutcome, VideoOutcome } from '../types'
import { setYuPrefs } from '../yu/prefs'

const mockGetRun = vi.fn()
const mockGetRunVideos = vi.fn()

vi.mock('../api/client', () => ({
  getRun: (...args: unknown[]) => mockGetRun(...args),
  getRunVideos: (...args: unknown[]) => mockGetRunVideos(...args),
}))

const runFixture: Run = {
  id: 7,
  started_at: '2026-09-08T06:00:00Z',
  run_type: 'manual',
  status: 'completed',
  videos_discovered: 6,
  videos_accepted: 1,
  videos_rejected: 1,
  videos_excluded: 1,
  videos_deferred: 1,
  videos_failed: 1,
  videos_not_yet_evaluated: 0,
  quota_cost: 10,
}

function videoFixture(
  id: number,
  videoId: string,
  processingState: VideoOutcome['processing_state'],
  finalOutcome: VideoOutcome['final_outcome'],
): VideoOutcome {
  return {
    id,
    video_id: videoId,
    channel_id: 'c1',
    current_local_metadata: {
      attribution: 'current_local_not_necessarily_evaluated',
      title: `Title ${videoId}`, title_availability: 'current_local',
      channel_name: 'Channel One', channel_name_availability: 'current_local',
      duration_seconds: 0, duration_availability: 'current_local',
    },
    metadata_context_status: 'available',
    processing_state: processingState,
    final_outcome: finalOutcome,
  }
}

// One video per BR-032 outcome category. Excluded shares processing_state
// "evaluated" with rejected, so category identity lives in final_outcome.
const allVideos: VideoOutcome[] = [
  videoFixture(1, 'v-accepted', 'completed', 'accepted'),
  videoFixture(2, 'v-rejected', 'evaluated', 'rejected'),
  videoFixture(3, 'v-excluded', 'evaluated', 'excluded'),
  videoFixture(4, 'v-deferred', 'deferred', 'deferred'),
  videoFixture(5, 'v-failed', 'failed', 'failed'),
  videoFixture(6, 'v-pending', 'not_yet_evaluated', 'not_yet_evaluated'),
]

// Server-side filter/pagination stand-in: mirrors GET /api/runs/:id/videos
// ?outcome=&page=&page_size=, including the filtered total and page bounds
// the empty state and paging controls depend on. Like the Go handler, an
// out-of-range page returns an empty slice rather than being clamped.
function serveVideos(videos: VideoOutcome[], pageSize = 100) {
  mockGetRunVideos.mockImplementation(
    (_id: number, query?: { outcome?: VideoFinalOutcome; page?: number; pageSize?: number }) => {
      const filtered = query?.outcome ? videos.filter((v) => v.final_outcome === query.outcome) : videos
      const size = query?.pageSize ?? pageSize
      const totalPages = Math.max(1, Math.ceil(filtered.length / size))
      const page = Math.max(1, query?.page ?? 1)
      const start = (page - 1) * size
      return Promise.resolve({
        videos: filtered.slice(start, start + size),
        total: filtered.length,
        totalPages,
      })
    },
  )
}

function renderView(entry = '/runs/7', depot: DepotState = { overview: null, account: null }) {
  return render(
    <ToastProvider>
      <DepotContext.Provider value={depot}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/runs/:id" element={<RunDetailView />} />
          </Routes>
        </MemoryRouter>
      </DepotContext.Provider>
    </ToastProvider>,
  )
}

describe('RunDetailView unavailable_on_youtube copy (BR-032 AC1)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
  })

  it('shows row text, filter option and count line', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, videos_unavailable: 3 })
    serveVideos([videoFixture(1, 'v-gone', 'completed', 'unavailable_on_youtube')])
    renderView()
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Unavailable on YouTube')).toBeInTheDocument()
    expect(within(table).getByText('YouTube did not return this video.')).toBeInTheDocument()
    expect(within(table).queryByText('No routes were evaluated.')).not.toBeInTheDocument()
    expect(screen.getByText('Unavailable on YouTube: 3')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Unavailable on YouTube' })).toBeInTheDocument()
  })

  it('omits the count line when the count is zero or absent and no filter is active', async () => {
    mockGetRun.mockResolvedValue(runFixture)
    serveVideos(allVideos)
    renderView()
    await screen.findByRole('table')
    expect(screen.queryByText(/Unavailable on YouTube:/)).not.toBeInTheDocument()
  })
})

describe('RunDetailView outcome filter (BR-032 AC5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    mockGetRun.mockResolvedValue(runFixture)
    serveVideos(allVideos)
  })

  afterEach(() => {
    vi.useRealTimers()
    setYuPrefs({ timeFormat: 'default' })
  })

  it('uses the selected 24-hour format for haul header timestamps', async () => {
    setYuPrefs({ timeFormat: '24-hour' })
    renderView()
    const expected = new Date(runFixture.started_at).toLocaleString(undefined, { hourCycle: 'h23' })
    expect(await screen.findByText(new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument()
  })

  it.each([undefined, 'future_mode'])('gates results when haul type is %s and retries context', async (runType) => {
    mockGetRun.mockResolvedValueOnce({ ...runFixture, run_type: runType })
      .mockResolvedValueOnce({ ...runFixture, run_type: 'backtest' })
    renderView()
    expect(await screen.findByRole('alert')).toHaveTextContent('Haul context unavailable. Results cannot be interpreted safely.')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('Haul completed')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Hypothetical video outcomes')).toBeInTheDocument()
    expect(screen.getByText(/Simulation only/)).toBeInTheDocument()
    expect(mockGetRun).toHaveBeenCalledTimes(2)
  })

  it('offers every BR-032 outcome category in the filter', async () => {
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    const group = screen.getByRole('group', { name: 'Outcome' })
    const options = within(group).getAllByRole('radio').map((o) => o.closest('label')!.textContent)
    expect(options).toEqual([
      'All outcomes',
      'Delivered',
      'Turned away',
      'No entry',
      'Holding bay',
      'Returned',
      'Unavailable on YouTube',
      'Not evaluated',
    ])
  })

  it('shows requested-run playlist uncertainty and authorization pending beside recorded outcomes', async () => {
    const uncertain = { ...videoFixture(11, 'guarded-video', 'failed', 'failed'), unresolved_mutations: [
      { action_type: 'add_to_playlist' as const, target_playlist_id: 'PLguard', application_state: 'unknown' as const },
    ] }
    const pending = { ...videoFixture(12, 'pending-video', 'deferred', 'deferred'), deferred_reason: 'authorization_pending' }
    serveVideos([uncertain, pending])
    renderView()
    await screen.findByText('Playlist outcome unknown')
    expect(screen.getByText('Waiting for YouTube access')).toBeInTheDocument()
    expect(screen.getAllByText('Returned').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Holding bay').length).toBeGreaterThan(1)
  })

  it.each(['backtest', 'replay', 'dry_run'] as const)('shows hypothetical requested-run results for %s', async (run_type) => {
    mockGetRun.mockResolvedValue({ ...runFixture, run_type })
    serveVideos([
      videoFixture(1, 'simulation-accepted', 'evaluated', 'accepted'),
      videoFixture(2, 'simulation-rejected', 'completed', 'rejected'),
    ])
    renderView()
    await screen.findByText('Hypothetical delivered')
    const title = run_type === 'dry_run' ? 'Test drive 7 (dry run)' : `${run_type === 'backtest' ? 'Backtest' : 'Replay'} haul 7`
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: title })).toHaveFocus())
    expect(screen.getByText('Hypothetical turned away')).toBeInTheDocument()
    expect(screen.getByText('Simulation only. Results are hypothetical; no playlist actions were executed by this haul.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hypothetical results' })).toBeInTheDocument()
    expect(screen.getByText('Evaluated videos')).toBeInTheDocument()
    chooseOutcome('Hypothetical outcome', 'rejected')
    await waitFor(() => expect(screen.queryByText('Hypothetical delivered')).not.toBeInTheDocument())
    expect(screen.getByText('Hypothetical turned away')).toBeInTheDocument()
  })

  it('explains deferred and failed simulation evaluations rather than production lifecycle', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, run_type: 'backtest' })
    serveVideos([
      videoFixture(1, 'deferred', 'completed', 'deferred'),
      videoFixture(2, 'failed', 'completed', 'failed'),
    ])
    renderView()
    await screen.findByText('Simulation evaluation was deferred.')
    expect(screen.getByText('Simulation evaluation failed.')).toBeInTheDocument()
    expect(within(screen.getByRole('table')).queryByText('Delivered')).not.toBeInTheDocument()
  })

  it('loads the haul videos with the page-size cap and no filter initially', async () => {
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    expect(mockGetRunVideos).toHaveBeenCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 })
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(allVideos.length + 1)
  })

  it('filters the haul videos by the selected outcome category', async () => {
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    chooseOutcome('Outcome', 'excluded')

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: 'excluded', pageSize: 100, page: 1 }),
    )
    const table = screen.getByRole('table')
    expect(within(table).getByText('Title v-excluded')).toBeInTheDocument()
    // Excluded is a category distinct from rejected and not-yet-evaluated.
    expect(within(table).getByText('No entry')).toBeInTheDocument()
    expect(within(table).queryByText('Title v-rejected')).not.toBeInTheDocument()
    expect(within(table).queryByText('Title v-pending')).not.toBeInTheDocument()
    expect(within(table).queryByText('Not evaluated')).not.toBeInTheDocument()
  })

  it('keeps not-yet-evaluated distinct from rejected when filtered', async () => {
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    chooseOutcome('Outcome', 'not_yet_evaluated')

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: 'not_yet_evaluated', pageSize: 100, page: 1 }),
    )
    const table = screen.getByRole('table')
    expect(within(table).getByText('Title v-pending')).toBeInTheDocument()
    expect(within(table).queryByText('Title v-rejected')).not.toBeInTheDocument()
  })

  it('keeps expired rows individually identifiable and retries only local list context', async () => {
    const first = videoFixture(21, 'expired-one', 'evaluated', 'excluded')
    const second = videoFixture(22, 'expired-two', 'evaluated', 'excluded')
    for (const video of [first, second]) {
      video.title = 'Old title is not display context'
      video.channel_name = 'Old channel is not display context'
      video.current_local_metadata = {
        attribution: 'current_local_not_necessarily_evaluated',
        title: null, title_availability: 'known_expired',
        channel_name: null, channel_name_availability: 'known_expired',
        duration_seconds: null, duration_availability: 'known_expired',
      }
    }
    const failed = { ...first, metadata_context_status: 'context_read_failed' }
    mockGetRunVideos.mockResolvedValueOnce({ videos: [failed, second], total: 2, totalPages: 1 })
      .mockResolvedValueOnce({ videos: [first, second], total: 2, totalPages: 1 })
    renderView()
    expect(await screen.findByText('· Video ID expired-one')).toBeInTheDocument()
    expect(screen.getByText('· Video ID expired-two')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Video title unavailable — local metadata expired, video ID expired-one' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Video title unavailable — local metadata expired, video ID expired-two' })).toBeInTheDocument()
    expect(screen.getAllByText('Source channel name unavailable — local metadata expired')).toHaveLength(2)
    expect(screen.queryByText('Old title is not display context')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry local information' }))
    await waitFor(() => expect(mockGetRunVideos).toHaveBeenCalledTimes(2))
  })

  it('shows a filtered empty state, distinct from the unfiltered one, when nothing matches', async () => {
    // The run has no failed videos, so a failed filter matches nothing.
    serveVideos(allVideos.filter((v) => v.final_outcome !== 'failed'))
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    chooseOutcome('Outcome', 'failed')

    await waitFor(() => expect(screen.getByText('No videos match the current filters.')).toBeInTheDocument())
    expect(screen.queryByText('No video outcomes yet.')).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('keeps the unfiltered empty state when the haul itself has no videos', async () => {
    serveVideos([])
    renderView()

    await waitFor(() => expect(screen.getByText('No video outcomes yet.')).toBeInTheDocument())
    expect(screen.queryByText('No videos match the current filters.')).not.toBeInTheDocument()
  })

  describe('quota stop before or during discovery (quota-stop ARS-012 section 5.2)', () => {
    afterEach(() => vi.restoreAllMocks())
    const COPY = 'Discovery stopped early because the daily YouTube quota was used up. It continues after the quota resets.'

    it('shows the sentence for a completed haul whose scan was cut short', async () => {
      vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [], next_before_id: null })
      mockGetRun.mockResolvedValue({ ...runFixture, status: 'completed', discovery_scan: 'cut_short' })
      serveVideos([])
      renderView()

      expect(await screen.findByText(COPY)).toBeInTheDocument()
      expect(screen.getByText('Haul completed')).toBeInTheDocument()
    })

    it.each([
      ['a completed haul with a finished scan', 'Haul completed', { status: 'completed' as const, discovery_scan: 'completed' as const }],
      ['a completed haul with no recorded scan outcome', 'Haul completed', { status: 'completed' as const, discovery_scan: null }],
      ['a failed haul with a cut-short scan', 'Haul failed', { status: 'failed' as const, discovery_scan: 'cut_short' as const, interrupt_reason: 'diag:v1 phase=discovery operation=discover code=unknown_error' }],
    ])('does not show the sentence for %s', async (_name, statusLine, overrides) => {
      vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [], next_before_id: null })
      mockGetRun.mockResolvedValue({ ...runFixture, ...overrides })
      serveVideos([])
      renderView()

      await screen.findByText(statusLine)
      expect(screen.queryByText(COPY)).not.toBeInTheDocument()
    })
  })

  describe('channel scan coverage (discovery ARS-010)', () => {
    afterEach(() => vi.restoreAllMocks())
    const CH_B = `UC${'B'.repeat(22)}`
    const row = {
      id: 5, run_id: 7, channel_id: CH_B, channel_name: 'Channel B', occurred_at: '2026-11-20T12:00:00Z',
      category: 'permanent' as const, operation: 'playlist_items_list' as const, http_status: 404, reason: 'playlistNotFound',
    }

    it('lists the failed channel on a completed haul, beside the unchanged "Haul completed" status', async () => {
      vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [row], next_before_id: null })
      mockGetRun.mockResolvedValue({ ...runFixture, discovery_scan: 'completed' })
      serveVideos([])
      renderView()

      expect(await screen.findByRole('heading', { name: 'Some channels could not be scanned. Results are incomplete.' })).toBeInTheDocument()
      expect(screen.getByText('Channel B')).toBeInTheDocument()
      expect(screen.getByText('Haul completed')).toBeInTheDocument()
      expect(screen.queryByText('Haul failed')).not.toBeInTheDocument()
    })

    it('says nothing about channels for a haul with no recorded failure', async () => {
      const spy = vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [], next_before_id: null })
      mockGetRun.mockResolvedValue(runFixture)
      serveVideos([])
      renderView()

      await screen.findByText('Haul completed')
      await waitFor(() => expect(spy).toHaveBeenCalledWith(7, { beforeId: undefined }))
      expect(screen.queryByText(/channels/i)).not.toBeInTheDocument()
    })

    it('does not read channel scans for a test drive', async () => {
      const spy = vi.spyOn(sourceApi, 'getRunSourceFailures')
      mockGetRun.mockResolvedValue({ ...runFixture, run_type: 'dry_run', videos_selected: 1, videos_evaluated: 1 })
      serveVideos([])
      renderView()

      await screen.findByText('Haul completed')
      expect(spy).not.toHaveBeenCalled()
    })

    it('renders no_source_scanned as the accepted sentence and lists the channel', async () => {
      vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [row], next_before_id: null })
      mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', discovery_scan: 'no_source_scanned', interrupt_reason: 'diag:v1 phase=discovery operation=discover code=no_source_scanned' })
      serveVideos([])
      renderView()

      expect(await screen.findByRole('heading', { name: 'Haul failed. No channels were scanned successfully.' })).toBeInTheDocument()
      expect(screen.getByText('No channels were scanned successfully.')).toBeInTheDocument()
      expect(screen.getByText('Channel B')).toBeInTheDocument()
    })
  })

  // Design, "Added codes": in the run's own Run Detail the two retry-run codes
  // say "this run", point at the videos below and offer no link to itself.
  it.each([
    ['retry_claim_unverifiable', 'YuHaul could not verify which queue items this haul had claimed, so it stopped instead of continuing that work. The videos below show what was recorded.'],
    ['retry_work_removed', 'This retry stopped because the item it was working on was removed by you. The videos below show what was recorded.'],
  ])("shows %s in the haul's own Haul Detail with no link", async (code, sentence) => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', interrupt_reason: `diag:v1 phase=unknown operation=retry code=${code}` })
    serveVideos([])
    renderView()
    expect(await screen.findByText(sentence)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^View haul/ })).toBeNull()
    expect(screen.queryByText(/Open the haul/)).toBeNull()
  })

  it('explains a completed test drive with a recorded empty selection', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      run_type: 'dry_run',
      status: 'completed',
      videos_selected: 0,
      videos_evaluated: 0,
    })
    serveVideos([])
    renderView()

    await screen.findByText('No videos were selected for this test drive.')
    expect(screen.getByText('Test drives evaluate stored videos awaiting their first evaluation. They do not discover new videos or re-evaluate previously processed videos.')).toBeInTheDocument()
  })

  it('waits for the initial unfiltered outcomes response before claiming an empty selection', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      run_type: 'dry_run',
      status: 'completed',
      videos_selected: 0,
      videos_evaluated: 0,
    })
    let resolveVideos!: (result: { videos: VideoOutcome[]; total: number; totalPages: number }) => void
    mockGetRunVideos.mockReturnValue(new Promise((resolve) => { resolveVideos = resolve }))
    renderView()

    expect(await screen.findByText('Loading hypothetical video outcomes…')).toBeInTheDocument()
    expect(screen.queryByText('No videos were selected for this test drive.')).not.toBeInTheDocument()

    resolveVideos({ videos: [], total: 0, totalPages: 1 })
    await screen.findByText('No videos were selected for this test drive.')
  })

  it('shows a delayed initial outcomes failure instead of claiming an empty selection', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      run_type: 'dry_run',
      status: 'completed',
      videos_selected: 0,
      videos_evaluated: 0,
    })
    let rejectVideos!: (error: Error) => void
    mockGetRunVideos.mockReturnValue(new Promise((_resolve, reject) => { rejectVideos = reject }))
    renderView()

    expect(await screen.findByText('Loading hypothetical video outcomes…')).toBeInTheDocument()
    expect(screen.queryByText('No videos were selected for this test drive.')).not.toBeInTheDocument()

    rejectVideos(new Error('network down'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load hypothetical video outcomes')
    expect(screen.queryByText('No videos were selected for this test drive.')).not.toBeInTheDocument()
  })

  it.each([
    ['running', null, null, 'No hypothetical video outcomes recorded yet.'],
    ['completed', null, null, 'No hypothetical video outcomes were recorded for this haul.'],
    ['failed', 0, 0, 'No hypothetical video outcomes were recorded for this haul.'],
    ['interrupted', 0, 0, 'No hypothetical video outcomes were recorded for this haul.'],
  ] as const)('keeps empty test drive copy neutral for %s with selection %s and evaluation %s', async (status, selected, evaluated, copy) => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      run_type: 'dry_run',
      status,
      videos_selected: selected,
      videos_evaluated: evaluated,
    })
    serveVideos([])
    renderView()

    await screen.findByText(copy)
    expect(screen.queryByText('No videos were selected for this test drive.')).not.toBeInTheDocument()
  })

  it('restores the full list when the filter is reset through the select', async () => {
    serveVideos(allVideos.filter((v) => v.final_outcome !== 'failed'))
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    chooseOutcome('Outcome', 'failed')
    await waitFor(() => expect(screen.getByText('No videos match the current filters.')).toBeInTheDocument())

    chooseOutcome('Outcome', '')

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 }),
    )
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('No videos match the current filters.')).not.toBeInTheDocument()
  })

  it('resets the filter from the filtered empty state via the clear button', async () => {
    serveVideos(allVideos.filter((v) => v.final_outcome !== 'failed'))
    renderView()
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())

    chooseOutcome('Outcome', 'failed')
    await waitFor(() => expect(screen.getByText('No videos match the current filters.')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Clear outcome filter' }))

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 }),
    )
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('No videos match the current filters.')).not.toBeInTheDocument()
  })

  it('reports how many videos remain beyond the loaded page', async () => {
    mockGetRunVideos.mockResolvedValue({ videos: allVideos.slice(0, 2), total: 5 })
    renderView()

    await waitFor(() => expect(screen.getByText('Showing 2 of 5 videos.')).toBeInTheDocument())
  })

  it('shows a fetch error instead of a false filtered-empty state when the video fetch fails', async () => {
    mockGetRunVideos.mockRejectedValue(new Error('network down'))
    renderView()

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Failed to load video outcomes/))
    expect(screen.queryByText('No videos match the current filters.')).not.toBeInTheDocument()
    expect(screen.queryByText('No video outcomes yet.')).not.toBeInTheDocument()
  })
})

describe('RunDetailView lifecycle', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
    return { promise, resolve }
  }

  // Deterministic async control under fake timers (see RunsView tests): the
  // clock only moves when the test says so, and `flush` drains the promise
  // chain, so no assertion depends on wall-clock auto-advance.
  async function flush() {
    await act(async () => {
      for (let i = 0; i < 25; i++) await Promise.resolve()
      await vi.advanceTimersByTimeAsync(0)
    })
  }

  function advance(ms: number) {
    return act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
      for (let i = 0; i < 25; i++) await Promise.resolve()
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    mockGetRun.mockResolvedValue(runFixture)
    serveVideos(allVideos)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps polling a running haul until the stored status turns terminal, then stops', async () => {
    vi.useFakeTimers()
    mockGetRun
      .mockResolvedValueOnce({ ...runFixture, status: 'running', current_phase: 'discovery', videos_selected: null, videos_discovered: 0 })
      .mockResolvedValueOnce({ ...runFixture, status: 'failed', interrupt_reason: 'diag:v1 phase=discovery operation=discover code=timeout' })

    renderView()
    await flush()
    expect(screen.getByText(/Haul in progress/)).toBeInTheDocument()
    expect(screen.getByText('Haul in progress — Current phase: Discovering videos')).toBeInTheDocument()
    expect(screen.getByText(/there is no known completion total/)).toBeInTheDocument()
    expect(screen.queryByText('Haul failed')).not.toBeInTheDocument()

    await advance(RUN_POLL_INTERVAL_MS)

    // Terminal display follows the stored state, with the safe run-level
    // failure reason — no success toast from the earlier "running" phase.
    expect(screen.getByText('Haul failed')).toBeInTheDocument()
    expect(screen.getByText('YuHaul stopped waiting because a step took too long.')).toBeInTheDocument()
    expect(screen.queryByText(/Haul in progress/)).not.toBeInTheDocument()

    const readsAfterTerminal = mockGetRun.mock.calls.length
    await advance(RUN_POLL_INTERVAL_MS * 2)
    expect(mockGetRun.mock.calls.length).toBe(readsAfterTerminal)
  })

  it('coalesces slow status polling so an in-flight terminal read is not invalidated', async () => {
    vi.useFakeTimers()
    const running = { ...runFixture, status: 'running' as RunStatus, current_phase: 'discovery' }
    const slowTerminal = deferred<Run | undefined>()
    const unusedFollowup = deferred<Run | undefined>()
    mockGetRun
      .mockResolvedValueOnce(running)
      .mockReturnValueOnce(slowTerminal.promise)
      .mockReturnValueOnce(unusedFollowup.promise)

    renderView()
    await flush()
    expect(screen.getByText(/Haul in progress/)).toBeInTheDocument()

    await advance(RUN_POLL_INTERVAL_MS)
    expect(mockGetRun).toHaveBeenCalledTimes(2)
    // Simulate an API read taking longer than the poll interval. The next
    // interval must coalesce instead of starting a newer invalidating read.
    await advance(RUN_POLL_INTERVAL_MS)
    expect(mockGetRun).toHaveBeenCalledTimes(2)

    await act(async () => {
      slowTerminal.resolve({ ...runFixture, status: 'failed', current_phase: 'discovery' })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByText('Haul failed')).toBeInTheDocument()
    expect(screen.getByText('Last recorded phase: Discovering videos')).toBeInTheDocument()
  })

  it('shows an unknown status with a visible retry when the initial status read fails', async () => {
    mockGetRun.mockRejectedValueOnce(new Error('network down'))

    renderView()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Failed to load haul status. The haul's current state is unknown")
    expect(screen.queryByText(/Haul in progress/)).not.toBeInTheDocument()
    expect(screen.queryByText('Haul completed')).not.toBeInTheDocument()

    // Retry recovers from the read failure.
    mockGetRun.mockResolvedValue(runFixture)
    fireEvent.click(within(alert).getByRole('button', { name: /^Retry$/ }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Haul 7' })).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reports a missing haul instead of loading forever', async () => {
    mockGetRun.mockResolvedValue(undefined)

    renderView()
    expect(await screen.findByText('Haul 7 was not found.')).toBeInTheDocument()
    expect(screen.queryByText('Loading haul...')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to hauls' })).toBeInTheDocument()
  })

  it('keeps the last stored status visible with a retry when a background refresh fails', async () => {
    vi.useFakeTimers()
    const running = { ...runFixture, status: 'running' as RunStatus, current_phase: 'routing' }
    mockGetRun
      .mockResolvedValueOnce(running)
      .mockRejectedValueOnce(new Error('network down'))

    renderView()
    await flush()
    expect(screen.getByText('Haul in progress — Current phase: Evaluating routes')).toBeInTheDocument()

    await advance(RUN_POLL_INTERVAL_MS)

    // The read failure does not become completion and does not clear the
    // last known status; it shows a visible retry instead.
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Could not refresh status. This haul may still be processing. Last known status: running.')
    expect(screen.getByText('Haul in progress — Last known phase: Evaluating routes')).toBeInTheDocument()
    expect(screen.queryByText('Haul completed')).not.toBeInTheDocument()

    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed' })
    fireEvent.click(within(alert).getByRole('button', { name: /^Retry$/ }))
    await flush()
    expect(screen.getByText('Haul failed')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows interrupted with its safe reason on the haul itself', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      status: 'interrupted',
      interrupt_reason: 'diag:v1 phase=unknown operation=unknown code=canceled',
    })

    renderView()
    expect(await screen.findByText('Haul interrupted')).toBeInTheDocument()
    expect(screen.getByText('The work was cancelled before YuHaul got a result.')).toBeInTheDocument()
  })

  it('keeps a readable safe phase after failure', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', current_phase: 'action_execution' })
    renderView()
    expect(await screen.findByText('Last recorded phase: Processing playlist actions')).toBeInTheDocument()
  })

  it('does not expose an unrecognized raw phase string', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'running', current_phase: 'future_internal_phase' })
    renderView()
    expect(await screen.findByText('Haul in progress — Current phase unavailable.')).toBeInTheDocument()
    expect(screen.queryByText(/future_internal_phase/)).not.toBeInTheDocument()
  })

  it('marks a withheld failure reason as unavailable instead of leaking or omitting it', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      status: 'failed',
      interrupt_reason: null,
      failure_reason_unavailable: true,
    })

    renderView()
    expect(await screen.findByText('Haul failed')).toBeInTheDocument()
    expect(
      screen.getByText("A reason was recorded for this haul, but it can't be shown safely."),
    ).toBeInTheDocument()
    expect(screen.queryByText(/No failure reason was recorded/)).not.toBeInTheDocument()
  })

  it('says no failure reason was recorded when a failed haul has neither a reason nor a flag', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      status: 'failed',
      interrupt_reason: null,
    })

    renderView()
    expect(await screen.findByText('Haul failed')).toBeInTheDocument()
    expect(screen.getByText('No failure reason was recorded for this haul.')).toBeInTheDocument()
  })
})

// Admin design “Run Detail — Why a Haul Failed” (2026-12-11) and SC-104.
describe('RunDetailView: why a haul failed', () => {
  const HAUL_109 = 'diag:v1 phase=discovery operation=discover code=unknown_error'
  const region = () => screen.getByRole('heading', { name: /^Haul (failed|interrupted)/ }).closest('.card') as HTMLElement
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    serveVideos([])
  })

  it('haul 109: cause not identified, where it failed, what happens next; never the withheld sentence', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, id: 109, run_type: 'scheduled', status: 'failed', videos_failed: 0, current_phase: 'discovery',
      interrupt_reason: HAUL_109, failure_reason_unavailable: true })
    renderView('/runs/109')
    await screen.findByRole('heading', { name: 'Haul failed' })
    const text = region().textContent
    expect(text).toContain("YuHaul didn't identify the cause of this failure. It failed while discovering new videos.")
    expect(text).toContain("YuHaul won't resume this haul. The next scheduled haul or Haul Now starts a new one.")
    expect(text).toContain('If this keeps happening, the support code under Technical details helps when reporting it.')
    expect(text).not.toMatch(/can't be shown safely|cannot be displayed/)
    expect(text).not.toMatch(/of its videos failed/)
    expect(within(region()).getByText(HAUL_109)).toBeInTheDocument()

    // Yu (SC-104 step 2): ill, where, then the unidentified cause with Read why.
    const yu = screen.getByRole('region', { name: "Yu's summary" })
    expect(within(yu).getByText('Yu · ill')).toBeInTheDocument()
    expect([...yu.querySelectorAll('.ui-bubble__text')].map((b) => b.textContent)).toEqual([
      'Haul 109 failed while discovering new videos.',
      "I couldn't tell what went wrong.",
    ])
    fireEvent.click(within(yu).getByRole('link', { name: 'Read why' }))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Haul failed' }))
  })

  it('a specific cause: its sentence, then where; failed videos point to Errors', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', videos_failed: 2,
      interrupt_reason: 'diag:v1 phase=discovery operation=subscriptions_list code=provider_error status=403 reason=quotaExceeded' })
    renderView()
    await screen.findByRole('heading', { name: 'Haul failed' })
    expect(region().textContent).toContain("YouTube's API quota was used up. It failed while reading your subscriptions from YouTube.")
    expect(region().textContent).toContain('2 of its videos failed. Any still waiting are in Errors.')
    expect(within(region()).getByRole('link', { name: 'Open errors' })).toHaveAttribute('href', '/errors')
  })

  it('withheld: only the withheld sentence, no support-code line', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', videos_failed: 0, interrupt_reason: null, failure_reason_unavailable: true })
    renderView()
    await screen.findByRole('heading', { name: 'Haul failed' })
    expect(region().textContent).toContain("A reason was recorded for this haul, but it can't be shown safely.")
    expect(region().textContent).toContain("YuHaul won't resume this haul.")
    expect(region().textContent).not.toMatch(/support code/)
  })

  it('an unknown operation falls back to the phase; unknown everywhere adds no where sentence', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', interrupt_reason: 'diag:v1 phase=routing operation=parse_response code=timeout' })
    const first = renderView()
    await screen.findByRole('heading', { name: 'Haul failed' })
    expect(region().textContent).toContain('It failed while evaluating routes.')
    first.unmount()
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', interrupt_reason: 'diag:v1 phase=unknown operation=unknown code=unknown_error' })
    renderView()
    await screen.findByRole('heading', { name: 'Haul failed' })
    expect(region().textContent).not.toMatch(/It failed while/)
  })

  it('interrupted: stopped-while wording and no resume sentence', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'interrupted', interrupt_reason: 'diag:v1 phase=routing operation=evaluate_video code=unknown_error' })
    renderView()
    await screen.findByRole('heading', { name: 'Haul interrupted' })
    expect(region().textContent).toContain("YuHaul didn't identify why this haul stopped. It stopped while evaluating routes.")
    expect(region().textContent).not.toMatch(/won't resume/)
    expect(screen.queryByText('Yu · ill')).not.toBeInTheDocument()
  })

  it('a discarded haul keeps its accepted line, adds no cause sentence, and Yu says the person ended it', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'failed', interrupt_reason: 'diag:v1 phase=unknown operation=discard_run code=snapshot_unreadable' })
    renderView()
    await screen.findByRole('heading', { name: 'Haul failed — discarded by user.' })
    expect(region().textContent).not.toMatch(/identify the cause|won't resume this haul\. The next/)
    const yu = screen.getByRole('region', { name: "Yu's summary" })
    expect(within(yu).getByText('Yu · ill')).toBeInTheDocument()
    expect(within(yu).getByText(/^You discarded haul 7/)).toBeInTheDocument()
    expect(within(yu).queryByRole('link', { name: 'Read why' })).toBeNull()
  })

  it.each(['completed', 'stopped'] as const)('a %s haul does not make Yu ill', async (status) => {
    mockGetRun.mockResolvedValue({ ...runFixture, status })
    renderView()
    await screen.findByText(status === 'completed' ? 'Haul completed' : 'Haul stopped by user')
    expect(screen.queryByText('Yu · ill')).not.toBeInTheDocument()
  })
})

describe('RunDetailView counts (BR-020 / ARD-010)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    mockGetRun.mockResolvedValue(runFixture)
    serveVideos(allVideos)
  })

  // Reads the number/label inside the summary card that owns `label`, so an
  // assertion can never be satisfied by a different card or by prose.
  function metricValue(label: string): string {
    const labelEl = screen.getByText(label, { selector: '.ui-count-strip dt' })
    return labelEl.nextElementSibling!.textContent ?? ''
  }

  it('shows selected as Unknown when never captured, 0 only when captured empty', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, videos_selected: null, videos_evaluated: 3 })

    renderView()
    await waitFor(() => expect(screen.getByText('Selected')).toBeInTheDocument())
    // null → Unknown, never 0.
    expect(metricValue('Selected')).toBe('Unknown')
    // Evaluated is the decision-bearing count.
    expect(metricValue('Evaluated')).toBe('3')
    // Discovered remains its own production count.
    expect(metricValue('Picked up')).toBe('6')
  })

  it('shows a captured empty selection as 0', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, videos_selected: 0, videos_evaluated: 0 })

    renderView()
    await waitFor(() => expect(screen.getByText('Selected')).toBeInTheDocument())
    expect(metricValue('Selected')).toBe('0')
  })

  it('does not reuse production videos_discovered as the simulation selected or evaluated count', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      run_type: 'backtest',
      videos_discovered: 42,
      videos_selected: 14,
      videos_evaluated: 13,
    })

    renderView()
    await waitFor(() => expect(screen.getByText('Hypothetical results')).toBeInTheDocument())

    // Simulation shows its own selected/evaluated inputs, not discovered.
    expect(metricValue('Selected')).toBe('14')
    expect(metricValue('Evaluated videos')).toBe('13')
    expect(screen.queryByText('Picked up', { selector: '.ui-count-strip dt' })).not.toBeInTheDocument()
    // 42 (production discovered) is not shown anywhere in the summary.
    expect(screen.queryByText('42')).not.toBeInTheDocument()
  })

  it('shows an em dash for a legacy haul without an evaluated count instead of a number', async () => {
    mockGetRun.mockResolvedValue({
      ...runFixture,
      videos_selected: undefined,
      videos_evaluated: undefined,
    })

    renderView()
    await waitFor(() => expect(screen.getByText('Selected')).toBeInTheDocument())
    expect(metricValue('Selected')).toBe('Unknown')
    expect(metricValue('Evaluated')).toBe('—')
  })
})

describe('RunDetailView pagination (ARS-001)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    mockGetRun.mockResolvedValue(runFixture)
  })

  function manyVideos(count: number): VideoOutcome[] {
    return Array.from({ length: count }, (_, i) =>
      videoFixture(i + 1, `v-${i + 1}`, 'completed', 'accepted'),
    )
  }

  it('exposes every page of a haul with more than 100 videos', async () => {
    serveVideos(manyVideos(150))
    renderView()

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    // Page 1 holds the 100-item cap.
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(101)
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–100 of 150 videos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(mockGetRunVideos).toHaveBeenCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 })

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: undefined, pageSize: 100, page: 2 }),
    )
    await waitFor(() => expect(screen.getByText('Page 2 of 2')).toBeInTheDocument())
    // The second page shows the remaining 50 rows, not an empty list.
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(51)
    expect(screen.getByText('Showing 101–150 of 150 videos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled()
  })

  it('resets to page 1 when the outcome filter changes and keeps filtered totals', async () => {
    serveVideos(manyVideos(150))
    renderView()
    await waitFor(() => expect(screen.getByText('Page 1 of 2')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(screen.getByText('Page 2 of 2')).toBeInTheDocument())

    chooseOutcome('Outcome', 'accepted')

    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: 'accepted', pageSize: 100, page: 1 }),
    )
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–100 of 150 videos.')).toBeInTheDocument()
  })

  it('clamps to the last available page when the current page falls outside the server total', async () => {
    // First read reports 2 pages; after the user advances, the server says
    // only 1 page remains (run changed underneath).
    mockGetRunVideos
      .mockResolvedValueOnce({ videos: manyVideos(100), total: 150, totalPages: 2 })
      .mockResolvedValueOnce({ videos: [], total: 6, totalPages: 1 })
      .mockResolvedValue({ videos: allVideos, total: 6, totalPages: 1 })

    renderView()
    await waitFor(() => expect(screen.getByText('Page 1 of 2')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    // Instead of a false "No video outcomes yet", it re-reads the last page.
    await waitFor(() =>
      expect(mockGetRunVideos).toHaveBeenLastCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 }),
    )
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    expect(screen.queryByText('No video outcomes yet.')).not.toBeInTheDocument()
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(7)
  })
})

describe('RunDetailView saved published-date range (BR-027 AC13)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    serveVideos([])
  })

  it.each([
    ['both days', { from: '2026-10-01', to: '2026-10-31' }, 'from 2026-10-01 to 2026-10-31'],
    ['start only', { from: '2026-10-01', to: null }, 'from 2026-10-01 to none'],
    ['end only', { from: null, to: '2026-10-31' }, 'from none to 2026-10-31'],
    ['no filter', { from: null, to: null }, 'No date filter was applied'],
  ])('shows the saved range for a backtest haul: %s', async (_name, range, text) => {
    mockGetRun.mockResolvedValue({ ...runFixture, run_type: 'backtest', published_range: range })
    renderView()
    expect(await screen.findByTestId('published-range')).toHaveTextContent(text)
  })

  it('shows no range line for a haul that has none', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, published_range: null })
    renderView()
    await screen.findByText('Haul completed')
    expect(screen.queryByTestId('published-range')).not.toBeInTheDocument()
  })
})

describe('Haul detail layout (Depot Board §9.3)', () => {
  beforeEach(() => {
    mockGetRun.mockResolvedValue(runFixture)
  })

  it('starts on the outcome a Board row links to, through the same server filter', async () => {
    serveVideos([videoFixture(1, 'v1', 'evaluated', 'excluded')])
    renderView('/runs/7?outcome=excluded')
    await waitFor(() => expect(mockGetRunVideos).toHaveBeenCalledWith(7, { outcome: 'excluded', pageSize: 100, page: 1 }))
    expect(within(screen.getByRole('group', { name: 'Outcome' })).getByRole('radio', { name: 'No entry' })).toBeChecked()
  })

  it('ignores an outcome outside the closed set', async () => {
    serveVideos([])
    renderView('/runs/7?outcome=bogus')
    await waitFor(() => expect(mockGetRunVideos).toHaveBeenCalledWith(7, { outcome: undefined, pageSize: 100, page: 1 }))
    expect(within(screen.getByRole('group', { name: 'Outcome' })).getByRole('radio', { name: 'All outcomes' })).toBeChecked()
  })

  it('makes the title the row\'s stretched link to the Journey, then Watch on YouTube, and the header its quota line', async () => {
    serveVideos([videoFixture(1, 'v1', 'evaluated', 'accepted')])
    renderView()
    const row = (await screen.findByText('Title v1')).closest('tr')!
    const links = within(row).getAllByRole('link')
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAccessibleName('Title v1')
    expect(links[0]).toHaveAttribute('href', '/runs/7/video/v1')
    expect(links[0]).toHaveClass('haul-row__title')
    expect(links[1]).toHaveAccessibleName('Watch on YouTube: Title v1 (opens in a new tab)')
    expect(links[1]).toHaveAttribute('href', 'https://www.youtube.com/watch?v=v1')
    expect(links[1]).toHaveAttribute('target', '_blank')
    expect(links[1]).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByText('Journey ›')).not.toBeInTheDocument()
    expect(screen.getByTestId('haul-meta')).toHaveTextContent(`used ${runFixture.quota_cost} quota`)
  })

  it('states how long the haul took in whole minutes and seconds', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, duration_seconds: 1432.63881967499992 })
    serveVideos([])
    renderView()
    expect(await screen.findByTestId('haul-meta')).toHaveTextContent('took 23 min 53 s ·')
  })

  it('shows Yu hauling with the live phase while this haul executes', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, status: 'running', executing: true, current_phase: 'routing' })
    serveVideos([])
    renderView()
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · hauling')).toBeInTheDocument()
    expect(within(stage).getByText(/Haul 7 is on the road: .+\./)).toBeInTheDocument()
  })

  // Decision by General (§7): on a haul's own page Yu describes that haul.
  // Another haul on the road elsewhere changes neither the mood nor the
  // bubbles here; needs you, stuck and offline still apply everywhere.
  const otherHaulOnTheRoad = (over: Partial<Overview> = {}): DepotState => ({
    account: null,
    overview: {
      last_run: { ...runFixture, id: 108, run_type: 'scheduled', status: 'running', endable: false } as Overview['last_run'],
      runs_today: 2, error_count: 0, deferred_count: 0,
      quota: { daily_limit: 100, consumed_today: 10, remaining: 90 }, ...over,
    },
  })

  it('a finished haul is not "hauling" because another haul is on the road', async () => {
    serveVideos([])
    renderView('/runs/7', otherHaulOnTheRoad())
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText(/Haul 7: 6 picked up/)).toBeInTheDocument()
    expect(within(stage).queryByText(/Yu · hauling/)).not.toBeInTheDocument()
    expect(within(stage).queryByText(/Haul 108/)).not.toBeInTheDocument()
  })

  it('needs you still applies on a haul page', async () => {
    serveVideos([])
    renderView('/runs/7', otherHaulOnTheRoad({ error_count: 2 }))
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · needs you', { selector: 'p' })).toBeInTheDocument()
    expect(within(stage).getByText(/2 things went wrong and are waiting in Errors\./)).toBeInTheDocument()
  })
})

// Admin design, "Run Detail — Simplified Video Outcomes List"; OC-005
// Guarantee 8 rulings (a) and (b); ARS-008 list action facts.
describe('Simplified video outcomes list', () => {
  const zero = { succeeded: 0, failed: 0, deferred: 0, not_attempted: 0 }
  const rid = (n: number) => `${String(n).repeat(8)}-0000-0000-0000-000000000000`
  const decision = (n: number, over: Record<string, unknown> = {}) => ({
    id: rid(n), route_id: rid(n), route_name: `Route ${n}`, route_name_source: 'run_snapshot',
    evaluation_order: n, decision: 'matched' as const, action_counts: { ...zero }, ...over,
  })
  const excluded = (n: number, value: string | null) => decision(n, {
    decision: 'skipped', skip_reason: 'exclusion',
    causal_exclusion: value === null ? null : {
      status: 'available', config_version_id: 4, exclusion_index: n, semantics_version: 1,
      exclusion_type: 'word', field: 'title', comparison: 'lowercase_substring',
      configured_value: value, configured_value_status: 'available', matched: true, compared_input_status: 'unavailable',
    },
  })
  const row = (title: string) => screen.getByText(title).closest('tr')!

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRun.mockReset()
    mockGetRun.mockResolvedValue(runFixture)
  })

  it('credits YouTube after the list heading only while a video is listed', async () => {
    serveVideos([videoFixture(1, 'v1', 'evaluated', 'accepted')])
    const { unmount } = renderView()
    await screen.findByText('Title v1')
    const heading = screen.getByRole('heading', { name: 'Video outcomes' })
    const info = screen.getByRole('button', { name: 'About the sources' })
    expect(heading.nextElementSibling).toContainElement(info)
    expect(heading.parentElement).toHaveTextContent('Video outcomesfrom YouTube')
    expect(info).toHaveAccessibleDescription('Titles, channel names and durations come from YouTube.')
    unmount()
    serveVideos([])
    renderView()
    await screen.findByRole('heading', { name: 'Video outcomes' })
    await waitFor(() => expect(mockGetRunVideos).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'About the sources' })).not.toBeInTheDocument()
  })

  it('gives each video one compact row: title link, channel and duration, outcome and one reason', async () => {
    serveVideos([
      { ...videoFixture(1, 'v1', 'completed', 'accepted'), continued_decision_run_ids: [], route_decisions: [
        decision(1, { action_counts: { ...zero, succeeded: 1 } }),
        decision(2, { action_counts: { ...zero, failed: 1 } }),
      ] },
    ])
    renderView()
    expect(await screen.findByRole('columnheader', { name: 'Video' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'What happened' })).toBeInTheDocument()
    const r = row('Title v1')
    expect(r).toHaveTextContent('Channel One · 0:00')
    expect(r).toHaveTextContent('Delivered')
    expect(r).toHaveTextContent('to Route 1 (11111111)')
    expect(r).not.toHaveTextContent('Route 2')
    for (const gone of ['Video ID', 'Channel ID', 'Observed at', 'Current/local information', 'Route results', 'Details']) {
      expect(r).not.toHaveTextContent(gone)
    }
  })

  it('shows one page note tied to the list, with the No entry sentence only when a No entry row is shown', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'rejected'), route_decisions: [decision(1, { decision: 'not_matched' })] }])
    const { unmount } = renderView()
    const table = await screen.findByRole('table')
    expect(table).toHaveAccessibleDescription(/^Titles, channels and durations are YuHaul's current information, not necessarily what this haul saw\. Open a video for its journey/)
    expect(table).not.toHaveAccessibleDescription(/No entry/)
    expect(screen.queryByText(/Video information is current\/local display context/)).not.toBeInTheDocument()
    unmount()

    serveVideos([{ ...videoFixture(2, 'v2', 'evaluated', 'excluded'), route_decisions: [excluded(1, 'reaction')] }])
    renderView()
    expect(await screen.findByRole('table')).toHaveAccessibleDescription(/A rule shown under No entry is the recorded rule, not the value that was compared\./)
  })

  it('names live status in the simulation note', async () => {
    mockGetRun.mockResolvedValue({ ...runFixture, run_type: 'backtest' })
    serveVideos([videoFixture(1, 'v1', 'evaluated', 'rejected')])
    renderView()
    expect(await screen.findByRole('table')).toHaveAccessibleDescription(/^Titles, channels, durations and live status are YuHaul's current information/)
  })

  it('No entry: first exclusion with an exact visible count, expanded in the row without a request, navigation or focus move', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'excluded'), route_decisions: [
      excluded(4, null), decision(1, { decision: 'not_matched' }), excluded(2, 'reaction'), excluded(3, 'live'),
    ] }])
    renderView()
    const r = await waitFor(() => row('Title v1'))
    expect(r).toHaveTextContent('Route 2 (22222222): title contains “reaction” (any case)')
    expect(r).toHaveTextContent('(+2 more routes)')
    const toggle = within(r).getByRole('button', { name: 'Show all 3 route exclusions for Title v1' })
    expect(toggle).toHaveTextContent('Show all 3 route exclusions')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const region = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(region).not.toBeVisible()
    const calls = mockGetRunVideos.mock.calls.length
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveFocus()
    expect(mockGetRunVideos).toHaveBeenCalledTimes(calls)
    expect(within(r).getAllByRole('link')[0]).toHaveAttribute('href', '/runs/7/video/v1')
    const lines = within(region).getAllByRole('listitem').map((li) => li.textContent)
    expect(lines).toEqual([
      'Route 2 (22222222) — excluded: title contains “reaction” (any case)title contains reaction, any case',
      'Route 3 (33333333) — excluded: title contains “live” (any case)title contains live, any case',
      'Route 4 (44444444) — excluded: rule unavailable (record incomplete)',
    ])
  })

  it('No entry with a single exclusion has no count and no button', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'excluded'), route_decisions: [excluded(1, 'reaction')] }])
    renderView()
    const r = await waitFor(() => row('Title v1'))
    expect(r).toHaveTextContent('Route 1 (11111111): title contains “reaction” (any case)')
    expect(r).not.toHaveTextContent('more routes')
    expect(within(r).queryByRole('button')).not.toBeInTheDocument()
  })

  it('No entry from a response without route decisions claims no completeness', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'excluded'), route_decisions: undefined }])
    renderView()
    const r = await waitFor(() => row('Title v1'))
    expect(r).toHaveTextContent('route details unavailable in this list')
    expect(r).not.toHaveTextContent('more routes')
    expect(within(r).queryByRole('button')).not.toBeInTheDocument()
  })

  it('Turned away says "no route took it" when an exclusion was recorded', async () => {
    serveVideos([
      { ...videoFixture(1, 'v1', 'evaluated', 'rejected'), route_decisions: [decision(1, { decision: 'not_matched' }), excluded(2, 'x')] },
      { ...videoFixture(2, 'v2', 'evaluated', 'rejected'), route_decisions: [decision(1, { decision: 'not_matched' })] },
    ])
    renderView()
    await screen.findByRole('table')
    expect(row('Title v1')).toHaveTextContent('Turned away no route took it')
    expect(row('Title v2')).toHaveTextContent('Turned away no route matched')
  })

  it('a continuation names the earlier haul, a simulation says "would go to"', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'completed', 'accepted'), route_decisions: [], continued_decision_run_ids: [40] }])
    const { unmount } = renderView()
    expect(await screen.findByText("continues haul 40's decision")).toBeInTheDocument()
    unmount()

    mockGetRun.mockResolvedValue({ ...runFixture, run_type: 'dry_run' })
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'accepted'), continued_decision_run_ids: [], route_decisions: [decision(1, { action_counts: { ...zero, not_attempted: 1 } })] }])
    renderView()
    const r = await waitFor(() => row('Title v1'))
    expect(r).toHaveTextContent('Hypothetical delivered')
    expect(r).toHaveTextContent('would go to Route 1 (11111111)')
  })

  it('adds the video ID to repeated and unavailable titles, in text and accessible name', async () => {
    const noTitle = videoFixture(3, 'zz9', 'evaluated', 'rejected')
    noTitle.current_local_metadata = { ...noTitle.current_local_metadata!, title: null, title_availability: 'unknown', channel_name: null, channel_name_availability: 'unknown' }
    serveVideos([
      videoFixture(1, 'aa1', 'evaluated', 'rejected'),
      { ...videoFixture(2, 'bb2', 'evaluated', 'rejected'), current_local_metadata: { ...videoFixture(1, 'aa1', 'evaluated', 'rejected').current_local_metadata! } },
      noTitle,
    ])
    renderView()
    expect(await screen.findByRole('link', { name: 'Title aa1, video ID aa1' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Title aa1, video ID bb2' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Video title unavailable, video ID zz9' })).toBeInTheDocument()
    expect(screen.getByText('· Video ID zz9')).toBeInTheDocument()
    expect(screen.getByText('Channel ID c1 · 0:00')).toBeInTheDocument()
  })

  it('a stopped haul: a matched video left Not evaluated shows its route and "Playlist outcome unknown" (PR #36 review)', async () => {
    const unresolved = [{ action_type: 'add_to_playlist' as const, target_playlist_id: 'PLjazz', application_state: 'unknown' as const }]
    serveVideos([
      { ...videoFixture(2, 'V2', 'evaluated', 'not_yet_evaluated'), continued_decision_run_ids: [], unresolved_mutations: unresolved, route_decisions: [decision(1)] },
      { ...videoFixture(3, 'V3', 'failed', 'failed'), unresolved_mutations: unresolved },
    ])
    renderView()
    await screen.findByRole('table')
    const v2 = row('Title V2')
    expect(v2).toHaveTextContent('Not evaluated')
    expect(v2).toHaveTextContent('matched Route 1 (11111111), not finished in this haul')
    expect(within(v2).getByText('Playlist outcome unknown')).toBeInTheDocument()
    expect(v2).not.toHaveTextContent('not reached in this haul')
    expect(within(row('Title V3')).getAllByText('Playlist outcome unknown')).toHaveLength(1)
  })

  it('says "+1 more route" in the singular', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'excluded'), route_decisions: [excluded(1, 'a'), excluded(2, 'b')] }])
    renderView()
    const r = await waitFor(() => row('Title v1'))
    expect(r).toHaveTextContent('(+1 more route)')
    expect(r).not.toHaveTextContent('more routes')
  })

  it('leaves the No entry sentence out when no No entry row shows a rule', async () => {
    serveVideos([{ ...videoFixture(1, 'v1', 'evaluated', 'excluded'), route_decisions: undefined }])
    renderView()
    expect(await screen.findByRole('table')).not.toHaveAccessibleDescription(/No entry/)
  })

  it('keeps the required reasons for Holding bay, Returned and unavailable on YouTube', async () => {
    serveVideos([
      { ...videoFixture(1, 'v1', 'deferred', 'deferred'), deferred_reason: 'quota_exhausted' },
      { ...videoFixture(2, 'v2', 'failed', 'failed'), unresolved_mutations: [{ action_type: 'add_to_playlist' as const, target_playlist_id: 'PL', application_state: 'unknown' as const }] },
      videoFixture(3, 'v3', 'failed', 'failed'),
      { ...videoFixture(4, 'v4', 'not_yet_evaluated', 'not_yet_evaluated'), route_decisions: [] },
    ])
    renderView()
    await screen.findByRole('table')
    expect(row('Title v1')).toHaveTextContent('YouTube quota used up')
    expect(row('Title v2')).toHaveTextContent('Playlist outcome unknown')
    expect(row('Title v3')).toHaveTextContent("a playlist addition didn't succeed")
    expect(row('Title v4')).toHaveTextContent('not reached in this haul')
  })
})
