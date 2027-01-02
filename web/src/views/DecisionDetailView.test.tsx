import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom'
import { DecisionDetailView } from './DecisionDetailView'
import { JustDelivered } from './JustDelivered'
import { outfitForDate } from '../yu/calendar'
import { ToastProvider } from '../components/ToastProvider'
import type { DecisionDetail } from '../types'
import { DepotContext, type DepotState } from '../yu/depot'
import type { Overview } from '../api/overview'
import { defaultYuPrefs, setYuPrefs } from '../yu/prefs'

const mockGetDecisionDetail = vi.fn()
const mockGetRun = vi.fn()

const mockGetSavedPlaylists = vi.fn(() => Promise.resolve({ status: 'loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: [{ playlist_id: 'PLmusic', playlist_name: 'Music' }] }))
const mockRefreshPlaylists = vi.fn(() => Promise.resolve({ kind: 'unknown' }))
vi.mock('../api/client', () => ({
  getDecisionDetail: (...args: [number, string]) => mockGetDecisionDetail(...args),
  getRun: (...args: unknown[]) => mockGetRun(...args),
  getSavedPlaylists: () => mockGetSavedPlaylists(),
  refreshPlaylists: () => mockRefreshPlaylists(),
}))

const ROUTE_A = '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce'
const ROUTE_B = '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51'

const baseDetail: DecisionDetail = {
  video: {
    id: 1001,
    video_id: 'dQw4w9WgXcQ',
    channel_id: 'UCdemo1',
    current_local_metadata: {
      attribution: 'current_local_not_necessarily_evaluated',
      title: 'Late Night Jazz Mix', title_availability: 'current_local',
      channel_name: 'Jazz Club', channel_name_availability: 'current_local',
      duration_seconds: 184, duration_availability: 'current_local',
    },
    metadata_context_status: 'available',
    processing_state: 'completed',
    final_outcome: 'accepted',
  },
  processing_state: 'completed',
  final_outcome: 'accepted',
  continued_actions: [],
  route_decisions: [
    {
      id: ROUTE_A,
      route_id: ROUTE_A,
      route_name: 'Music Discovery',
      evaluation_order: 1,
      decision: 'matched',
      condition_audits: [
        { id: 0, condition_index: 0, field: 'title', operator: 'contains', expected_value: 'music', actual_value: 'Late Night Jazz Mix', matched: true },
        { id: 1, condition_index: 1, field: 'duration_seconds', operator: 'gt', expected_value: '180', actual_value: '184', matched: true },
      ],
      actions: [{ id: 0, action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', outcome: 'succeeded' }],
    },
    {
      id: ROUTE_B,
      route_id: ROUTE_B,
      route_name: 'Ambient',
      evaluation_order: 2,
      decision: 'skipped',
      skip_reason: 'final_route_matched',
      condition_audits: [],
      actions: [],
    },
  ],
}

describe('DecisionDetailView', () => {
  beforeEach(() => {
    mockGetRun.mockReset().mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockReset()
  })
  function renderView(runId: string, videoId: string, depot: DepotState = { overview: null, account: null }) {
    return render(
      <DepotContext.Provider value={depot}>
        <MemoryRouter initialEntries={[`/runs/${runId}/video/${videoId}`]}>
          <ToastProvider>
            <Routes>
              <Route path="/runs/:id/video/:videoId" element={<DecisionDetailView />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </DepotContext.Provider>,
    )
  }

  // Decision by General (§7): a journey belongs to one haul, so another haul
  // on the road elsewhere changes neither Yu's mood nor its bubbles here.
  // Needs you, stuck and offline still apply.
  const otherHaulOnTheRoad = (over: Partial<Overview> = {}): DepotState => ({
    account: null,
    overview: {
      last_run: { id: 108, started_at: '', run_type: 'scheduled', status: 'running', endable: false } as Overview['last_run'],
      runs_today: 2, error_count: 0, deferred_count: 0,
      quota: { daily_limit: 100, consumed_today: 10, remaining: 90 }, ...over,
    },
  })

  it('Yu on a journey is not "hauling" because another haul is on the road', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ', otherHaulOnTheRoad())
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    await within(stage).findByText(/Late Night Jazz Mix/)
    expect(within(stage).queryByText(/Yu · hauling/)).toBeNull()
    expect(within(stage).queryByText(/Haul 108/)).toBeNull()
  })

  it('a journey of a failed haul: Yu is ill, the lead names the haul, the video sentence stays (§6.3)', async () => {
    mockGetRun.mockResolvedValue({ id: 109, run_type: 'scheduled', status: 'failed' })
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('109', 'dQw4w9WgXcQ', otherHaulOnTheRoad())
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · ill')).toBeInTheDocument()
    const texts = [...stage.querySelectorAll('.ui-bubble__text')].map((b) => b.textContent)
    expect(texts[0]).toBe('This video is from haul 109, which failed.')
    expect(texts[1]).toMatch(/Late Night Jazz Mix/)
    expect(within(stage).getByRole('link', { name: 'Open haul 109' })).toHaveAttribute('href', '/runs/109')
  })

  it('needs you still applies on a journey', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ', otherHaulOnTheRoad({ error_count: 2 }))
    const stage = await screen.findByRole('region', { name: "Yu's summary" })
    expect(await within(stage).findByText('Yu · needs you', { selector: 'p' })).toBeInTheDocument()
    expect(within(stage).getByText(/2 things went wrong and are waiting in Errors\./)).toBeInTheDocument()
  })

  it('shows plain evidence rows and ends the road with the playlists the video was added to (§9.4, SC-101)', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    const road = await screen.findByRole('list', { name: 'Journey' })
    expect(within(road).getByText('Duration longer than 3 min → yes (3:04)')).toBeInTheDocument()
    expect(within(road).getByText('Title contains "music" → yes ("Late Night Jazz Mix")')).toBeInTheDocument()
    expect(road.textContent).not.toMatch(/duration_seconds|\bgt\b/)
    expect(await within(road).findByText('Added to the playlist of route 01 · Music Discovery (3a554e96).')).toBeInTheDocument()
    // Viewing a journey never spends YouTube quota on playlist names.
    expect(mockGetSavedPlaylists).not.toHaveBeenCalled()
    expect(mockRefreshPlaylists).not.toHaveBeenCalled()
  })

  it('credits YouTube and YuHaul\'s cover art right after the h1, before Yu, and offers the video on YouTube', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Journey of Late Night Jazz Mix' })
    const info = screen.getByRole('button', { name: 'About the sources' })
    expect(h1.nextElementSibling).toBe(info.parentElement)
    expect(info.parentElement).toHaveTextContent(/^from YouTube · art by YuHaul/)
    expect(info).toHaveAccessibleDescription('Titles, channel names and durations come from YouTube. Cover art is drawn by YuHaul.')
    expect(screen.getByRole('link', { name: 'Watch on YouTube: Late Night Jazz Mix (opens in a new tab)' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  })

  it('renders the outcome, the road of route stops and the action outcomes for an accepted video', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(screen.getByText('Delivered')).toBeInTheDocument()

    const road = screen.getByRole('list', { name: 'Journey' })
    expect(within(road).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Picked up',
      'Route 01 · Music Discovery (3a554e96): matched',
      'Route 02 · Ambient (4c7c3b7e): skipped, an earlier last-stop route added it',
      'End of the road',
    ])
    expect(screen.getAllByText('Music Discovery').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('heading', { level: 2, name: /: matched$/ })).toBeInTheDocument()
    expect(screen.getByText('Conditions evaluated')).toBeInTheDocument()
    expect(screen.getByText('Actions')).toBeInTheDocument()

    expect(screen.getAllByText('Succeeded').length).toBeGreaterThanOrEqual(1)
    // Public action representations use the canonical API action type (ADR-007).
    expect(screen.getAllByText('add_to_playlist → PLmusic').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Source channel: Jazz Club')).toBeInTheDocument()
    // One attribution notice per video context block, not one per field.
    expect(screen.getAllByText(/Current\/local information/)).toHaveLength(1)
    expect(screen.queryByText('Current/local information')).not.toBeInTheDocument()
    expect(screen.getByText('Current/local information — not necessarily the information evaluated by this haul.')).toBeInTheDocument()
    expect(screen.queryByText((_, el) => el?.tagName === 'P' && /^Observed at /.test(el.textContent ?? ''))).not.toBeInTheDocument()
  })

  it('shows unresolved playlist application as unknown without inventing an attempt', async () => {
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      video: {
        ...baseDetail.video,
        unresolved_mutations: [{ action_type: 'add_to_playlist', target_playlist_id: 'PLuncertain', prepared_at: '2026-11-07T10:00:00Z', application_state: 'unknown' }],
      },
      route_decisions: [{
        ...baseDetail.route_decisions[0],
        actions: [{ id: 1, action_type: 'add_to_playlist', target_playlist_id: 'PLpending', outcome: 'deferred', outcome_reason: 'authorization_pending' }],
      }],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await screen.findAllByText('Waiting for YouTube access')
    expect(screen.getByText('Playlist outcome unknown')).toBeInTheDocument()
    expect(screen.queryByText('Not attempted — unresolved playlist action')).not.toBeInTheDocument()
    expect(screen.getByText('YuHaul cannot confirm whether this playlist action was sent or applied. Repeating it could add the video again, so it remains blocked.')).toBeInTheDocument()
    expect(screen.getByText('Playlist PLuncertain')).toBeInTheDocument()
    expect(screen.getByText(/Prepared .* — not an attempt time\./)).toBeInTheDocument()
    expect(screen.queryByText(/Attempted /)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry|replay/i })).not.toBeInTheDocument()
  })

  it('does not claim a guard-only playlist action was or was not sent', async () => {
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      video: {
        ...baseDetail.video,
        unresolved_mutations: [{ action_type: 'add_to_playlist', target_playlist_id: 'PLguard', application_state: 'unknown' }],
      },
      route_decisions: [],
    })
    renderView('1', 'dQw4w9WgXcQ')

    expect(await screen.findByText('Playlist outcome unknown')).toBeInTheDocument()
    expect(screen.getByText('YuHaul cannot confirm whether this playlist action was sent or applied. Repeating it could add the video again, so it remains blocked.')).toBeInTheDocument()
    expect(screen.queryByText(/Not attempted/)).not.toBeInTheDocument()
    expect(screen.getByText('An unresolved playlist action is recorded above; no action outcome was recorded.')).toBeInTheDocument()
  })

  it.each(['backtest', 'replay', 'dry_run'] as const)('preserves %s context on a direct video URL', async (run_type) => {
    mockGetRun.mockResolvedValue({ id: 1, run_type })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      processing_state: 'evaluated',
      route_decisions: baseDetail.route_decisions.map((d) => ({
        ...d, actions: d.actions?.map((a) => ({ ...a, outcome: 'not_attempted' })),
      })),
    })
    renderView('1', 'dQw4w9WgXcQ')
    await screen.findByText('Hypothetical delivered')
    const title = run_type === 'dry_run' ? 'Test drive' : run_type === 'backtest' ? 'Backtest' : 'Replay'
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: `${title} journey of Late Night Jazz Mix` })).toHaveFocus())
    expect(mockGetRun).toHaveBeenCalledWith(1)
    expect(screen.getByText('Haul 1')).toBeInTheDocument()
    expect(screen.getByText('Simulated actions')).toBeInTheDocument()
    expect(screen.getByText("These actions were not executed. Accepted means the video matched this simulation's routing rules, not that a playlist was changed.")).toBeInTheDocument()
    expect(screen.getAllByText('Not attempted')).toHaveLength(1)
    expect(screen.queryByText(/Processing state:/)).not.toBeInTheDocument()
    expect(screen.queryByText('Actions executed')).not.toBeInTheDocument()
  })

  it('shows requested-run rejection and empty simulated actions without production annotations', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'backtest' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      video: { ...baseDetail.video, deferred_reason: 'production deferral', error_message: 'production error' },
      final_outcome: 'rejected',
      route_decisions: [],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await screen.findByText('Hypothetical turned away')
    expect(screen.getByText('No simulated actions recorded for this video.')).toBeInTheDocument()
    expect(screen.queryByText(/production deferral|production error/)).not.toBeInTheDocument()
    expect(screen.queryByText('Delivered')).not.toBeInTheDocument()
  })

  // Requested-run production evidence (ARD-010): a real attempt shows its
  // outcome, safe error text, and the attempt timestamp — and only an
  // actually attempted action carries a timestamp.
  it('shows a failed production action with its safe error message and attempt timestamp', async () => {
    const executedAt = '2026-10-27T09:30:00Z'
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        {
          ...baseDetail.route_decisions[0],
          actions: [
            {
              id: 0,
              action_type: 'add_to_playlist',
              target_playlist_id: 'PLmusic',
              outcome: 'failed',
              error_message: 'diag:v1 phase=action_execution operation=execute_action code=provider_error status=403 reason=quotaExceeded',
              executed_at: executedAt,
            },
          ],
        },
        baseDetail.route_decisions[1],
      ],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(screen.getAllByText('Returned').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("YouTube's API quota was used up.").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(`Attempted ${new Date(executedAt).toLocaleString()}`).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Succeeded/)).not.toBeInTheDocument()
  })

  // already_completed is an idempotency suppression in THIS run: the prior
  // success is not a current-run success and has no attempt timestamp.
  it('presents already_completed as not attempted in this haul, never as a success', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        {
          ...baseDetail.route_decisions[0],
          actions: [
            {
              id: 0,
              action_type: 'add_to_playlist',
              target_playlist_id: 'PLmusic',
              outcome: 'not_attempted',
              outcome_reason: 'already_completed',
            },
          ],
        },
        baseDetail.route_decisions[1],
      ],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(screen.getAllByText('Not attempted').length).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByText('Not attempted in this haul — already completed by an earlier haul').length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Succeeded/)).not.toBeInTheDocument()
    // No attempt was made in this run, so no attempt timestamp appears.
    expect(screen.queryByText(/Attempted/)).not.toBeInTheDocument()
  })

  // A quota deferral is an explanation of a recorded outcome, with no
  // external attempt and therefore no attempt timestamp.
  it('shows a deferred action reason without an attempt timestamp', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        {
          ...baseDetail.route_decisions[0],
          actions: [
            {
              id: 0,
              action_type: 'add_to_playlist',
              target_playlist_id: 'PLmusic',
              outcome: 'deferred',
              outcome_reason: 'quota_exhausted',
            },
          ],
        },
        baseDetail.route_decisions[1],
      ],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(screen.getAllByText('Holding bay').length).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByText('Not attempted — the daily quota was exhausted before this action could run').length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Attempted/)).not.toBeInTheDocument()
  })

  // Withheld legacy error text is stated as unavailable, never rendered raw
  // and never treated as a fabricated success or rejection.
  it('marks a withheld action error reason as unavailable instead of showing raw text', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        {
          ...baseDetail.route_decisions[0],
          actions: [
            {
              id: 0,
              action_type: 'add_to_playlist',
              target_playlist_id: 'PLmusic',
              outcome: 'failed',
              error_message_unavailable: true,
            },
          ],
        },
        baseDetail.route_decisions[1],
      ],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(
      screen.getAllByText('An error reason was recorded for this action, but it cannot be displayed safely.').length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Succeeded/)).not.toBeInTheDocument()
  })

  // Video-level withheld legacy text (Layer 1) is stated as unavailable and
  // never rendered raw or inferred as a failure/success of its own.
  it('marks a withheld video error reason as unavailable on Layer 1', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      video: { ...baseDetail.video, error_message_unavailable: true },
    })
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(
      screen.getByText('An error reason was recorded for this video, but it cannot be displayed safely.'),
    ).toBeInTheDocument()
  })

  // Simulation rows are hypothetical even against adversarial input: a stored
  // outcome/timestamp from a simulation row must never read as execution
  // success or as an attempt (ARD-010 / Simulation Inspection).
  it('never presents a simulation action as executed or succeeded', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'backtest' })
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        {
          ...baseDetail.route_decisions[0],
          actions: [
            {
              id: 0,
              action_type: 'add_to_playlist',
              target_playlist_id: 'PLmusic',
              outcome: 'succeeded',
              executed_at: '2026-10-27T09:30:00Z',
              error_message: 'provider error text',
            },
          ],
        },
        baseDetail.route_decisions[1],
      ],
    })
    renderView('1', 'dQw4w9WgXcQ')
    await screen.findByText('Hypothetical delivered')

    expect(screen.getAllByText('Not attempted').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Succeeded')).not.toBeInTheDocument()
    expect(screen.queryByText(/Attempted/)).not.toBeInTheDocument()
    expect(screen.queryByText('provider error text')).not.toBeInTheDocument()
    expect(
      screen.getByText("These actions were not executed. Accepted means the video matched this simulation's routing rules, not that a playlist was changed."),
    ).toBeInTheDocument()
  })

  it('does not interpret results when the haul type is unsupported', async () => {
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'future_mode' })
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByRole('alert')).toHaveTextContent('Haul context unavailable.')
    expect(screen.queryByText('Delivered')).not.toBeInTheDocument()
    expect(screen.queryByText('Actions')).not.toBeInTheDocument()
  })

  it('withholds interpretation until context loads and supports failure retry', async () => {
    let rejectContext!: (error: Error) => void
    mockGetRun.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectContext = reject }))
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    expect(screen.getByText('Loading haul context…')).toBeInTheDocument()
    expect(screen.queryByText('Delivered')).not.toBeInTheDocument()
    rejectContext(new Error('offline'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Haul context unavailable. Results cannot be interpreted safely.')
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'replay' })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Hypothetical delivered')
  })

  it('shows a read error and retries the detail request without implying an outcome', async () => {
    mockGetDecisionDetail.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the journey.')
    expect(screen.queryByText('Delivered')).not.toBeInTheDocument()
    expect(screen.queryByText(/Turned away/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Late Night Jazz Mix')
    expect(mockGetDecisionDetail).toHaveBeenCalledTimes(2)
  })

  it('shows not-found as unavailable evidence, not a routing result', async () => {
    mockGetDecisionDetail.mockResolvedValue(undefined)
    renderView('1', 'missing-video')
    expect(await screen.findByRole('alert')).toHaveTextContent('Journey not found.')
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to haul' })).toHaveAttribute('href', '/runs/1')
    expect(screen.queryByText(/Delivered|Turned away|Succeeded/)).not.toBeInTheDocument()
  })

  it('ignores a stale detail response after navigating to another video', async () => {
    let resolveOld!: (value: DecisionDetail) => void
    mockGetDecisionDetail.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ ...baseDetail, video: {
        ...baseDetail.video, video_id: 'new-video',
        current_local_metadata: { ...baseDetail.video.current_local_metadata!, title: 'New video' },
      } })
    render(
      <MemoryRouter initialEntries={['/runs/1/video/old-video']}>
        <ToastProvider><Link to="/runs/1/video/new-video">Next video</Link><Routes>
          <Route path="/runs/:id/video/:videoId" element={<DecisionDetailView />} />
        </Routes></ToastProvider>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Next video' }))
    await screen.findByText('New video')
    resolveOld({ ...baseDetail, video: { ...baseDetail.video, current_local_metadata: { ...baseDetail.video.current_local_metadata!, title: 'Stale video' } } })
    expect(screen.queryByText('Stale video')).not.toBeInTheDocument()
  })

  it('shows skipped route reason after a final route matched', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    expect(screen.getByRole('heading', { level: 2, name: /: skipped, an earlier last-stop route added it$/ })).toBeInTheDocument()
    expect(screen.getByText(/A prior last-stop route already matched this video/)).toBeInTheDocument()
  })

  it('shows condition mismatch for a rejected video', async () => {
    const rejectedDetail: DecisionDetail = {
      video: {
        id: 1002,
        video_id: 'abc123',
        channel_id: 'UCdemo2',
        current_local_metadata: {
          attribution: 'current_local_not_necessarily_evaluated',
          title: 'Ambient Study Session', title_availability: 'current_local',
          channel_name: 'Focus Sounds', channel_name_availability: 'current_local',
          duration_seconds: 620, duration_availability: 'current_local',
        },
        processing_state: 'evaluated',
        final_outcome: 'rejected',
      },
      processing_state: 'evaluated',
      final_outcome: 'rejected',
      route_decisions: [
        {
          id: ROUTE_A,
          route_id: ROUTE_A,
          route_name: 'Music Discovery',
          evaluation_order: 1,
          decision: 'not_matched',
          rejection_reason: 'title does not contain "music"',
          condition_audits: [
            { id: 0, condition_index: 0, field: 'title', operator: 'contains', expected_value: 'music', actual_value: 'Ambient Study Session', matched: false },
            { id: 1, condition_index: 1, field: 'duration_seconds', operator: 'gt', expected_value: '180', actual_value: '620', matched: true },
          ],
          actions: [],
        },
        {
          id: ROUTE_B,
          route_id: ROUTE_B,
          route_name: 'Ambient',
          evaluation_order: 2,
          decision: 'skipped',
          skip_reason: 'disabled',
          condition_audits: [],
          actions: [],
        },
      ],
    }
    mockGetDecisionDetail.mockResolvedValue(rejectedDetail)
    renderView('1', 'abc123')
    await waitFor(() => expect(screen.getByText('Ambient Study Session')).toBeInTheDocument())

    expect(screen.getByRole('heading', { level: 2, name: /: didn't match$/ })).toBeInTheDocument()
    expect(screen.getByText(/title does not contain/)).toBeInTheDocument()
    expect(screen.getByText(/This route is currently parked/)).toBeInTheDocument()
  })

  // Two routes may share a display name (BR-003 AC10); the decision rows must
  // stay distinguishable by their short UUID suffix.
  it('distinguishes same-named routes by short UUID suffix in decision rows and action outcomes', async () => {
    const ROUTE_C = 'b7e9d4f2-1c2a-4d3b-8e5f-9a0b1c2d3e4f'
    const duplicateDetail: DecisionDetail = {
      ...baseDetail,
      route_decisions: [
        {
          id: ROUTE_A,
          route_id: ROUTE_A,
          route_name: 'Music Discovery',
          evaluation_order: 1,
          decision: 'matched',
          condition_audits: [],
          actions: [{ id: 0, action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', outcome: 'succeeded' }],
        },
        {
          id: ROUTE_C,
          route_id: ROUTE_C,
          route_name: 'Music Discovery',
          evaluation_order: 2,
          decision: 'matched',
          condition_audits: [],
          actions: [{ id: 0, action_type: 'add_to_playlist', target_playlist_id: 'PLother', outcome: 'succeeded' }],
        },
      ],
    }
    mockGetDecisionDetail.mockResolvedValue(duplicateDetail)
    renderView('1', 'dQw4w9WgXcQ')
    await waitFor(() => expect(screen.getByText('Late Night Jazz Mix')).toBeInTheDocument())

    // Layer 2 decision rows show both same-named routes with distinct suffixes.
    expect((await screen.findAllByText('(3a554e96)')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText('(b7e9d4f2)')).length).toBeGreaterThanOrEqual(1)
    // Layer 3 attributes each action line to the right same-named route: only
    // the Layer 3 outcome rows pair the UUID suffix with the playlist target.
    const outcomeRows = Array.from(document.querySelectorAll('li')).filter(
      (li) =>
        li.textContent?.includes('add_to_playlist') &&
        /\([0-9a-f]{8}\)/.test(li.textContent ?? '')
    )
    expect(outcomeRows).toHaveLength(2)
    const rowFor = (suffix: string) =>
      outcomeRows.find((li) => li.textContent?.includes(suffix))
    expect(rowFor('(3a554e96)')?.textContent).toContain('PLmusic')
    expect(rowFor('(b7e9d4f2)')?.textContent).toContain('PLother')
  })

  it('does not present legacy names when current/local metadata is missing', async () => {
    mockGetDecisionDetail.mockResolvedValue({ ...baseDetail, video: { ...baseDetail.video, current_local_metadata: undefined } })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('Video title unavailable')).toBeInTheDocument()
    expect(screen.getByText('Source channel name unavailable')).toBeInTheDocument()
    expect(screen.getByText('UCdemo1')).toBeInTheDocument()
    expect(screen.getByText('Duration unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Late Night Jazz Mix' })).not.toBeInTheDocument()
  })

  it.each(['known_expired', 'withheld'] as const)('shows %s availability without exposing a legacy value', async (availability) => {
    mockGetDecisionDetail.mockResolvedValue({ ...baseDetail, video: {
      ...baseDetail.video,
      current_local_metadata: {
        ...baseDetail.video.current_local_metadata!, title: null, title_availability: availability,
        channel_name: null, channel_name_availability: availability,
        duration_seconds: null, duration_availability: availability,
      },
    } })
    renderView('1', 'dQw4w9WgXcQ')
    const expected = availability === 'known_expired'
      ? ['Video title unavailable — local metadata expired', 'Source channel name unavailable — local metadata expired', 'Duration unavailable — local metadata expired']
      : ['Video title unavailable for display', 'Source channel name unavailable for display', 'Duration unavailable for display']
    for (const label of expected) expect(await screen.findByText(label)).toBeInTheDocument()
    expect(screen.queryByText((_, el) => el?.tagName === 'P' && /^Observed at /.test(el.textContent ?? ''))).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Late Night Jazz Mix' })).not.toBeInTheDocument()
  })

  it('shows current duration zero as known and distinguishes metadata read failure', async () => {
    mockGetDecisionDetail.mockResolvedValue({ ...baseDetail, video: {
      ...baseDetail.video,
      metadata_context_status: 'context_read_failed',
      current_local_metadata: {
        ...baseDetail.video.current_local_metadata!,
        source_fetched_at: '2026-11-07T10:15:30Z',
        title: null, title_availability: 'unknown',
        channel_name: null, channel_name_availability: 'unknown',
        duration_seconds: 0, duration_availability: 'current_local',
      },
    } })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('0 seconds')).toBeInTheDocument()
    expect(screen.getByText('Video title unavailable')).toBeInTheDocument()
    const observed = screen.getByText((_, el) => el?.tagName === 'P' && /^Observed at /.test(el.textContent ?? ''))
    expect(observed).not.toHaveTextContent('2026-11-07T10:15:30Z')
    expect(observed.querySelector('time')).toHaveAttribute('datetime', '2026-11-07T10:15:30.000Z')
  })

  it('retries only local context while preserving haul evidence and identity', async () => {
    mockGetDecisionDetail.mockResolvedValueOnce({ ...baseDetail, video: { ...baseDetail.video, metadata_context_status: 'context_read_failed', current_local_metadata: null } })
      .mockResolvedValueOnce({ ...baseDetail, video: { ...baseDetail.video, title: 'Untrusted old title', current_local_metadata: { ...baseDetail.video.current_local_metadata!, title: 'Recovered local title' } } })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('Could not load local video information. Decision evidence remains available.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry local information' }))
    expect(await screen.findByText('Recovered local title')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /: matched$/ })).toBeInTheDocument()
    expect(mockGetDecisionDetail).toHaveBeenNthCalledWith(2, 1, 'dQw4w9WgXcQ')
  })

  it('keeps route-scoped exclusion separate from a hypothetical accepted outcome', async () => {
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      route_decisions: [
        { ...baseDetail.route_decisions[0], decision: 'skipped', skip_reason: 'exclusion', condition_audits: [], actions: [] },
        { ...baseDetail.route_decisions[1], decision: 'matched', skip_reason: undefined },
      ],
    })
    mockGetRun.mockResolvedValue({ id: 1, run_type: 'backtest' })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('Hypothetical delivered')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /: no entry$/ })).toBeInTheDocument()
    expect(screen.getByText('Route exclusion recorded; rule unavailable. This explanation is incomplete.')).toBeInTheDocument()
    expect(screen.getByText('Compared input unavailable in this rule-reference record.')).toBeInTheDocument()
    expect(screen.queryByText('This video was excluded')).not.toBeInTheDocument()
  })

  it('shows the captured cause in the excluded route card', async () => {
    const route = baseDetail.route_decisions[0]
    mockGetDecisionDetail.mockResolvedValue({ ...baseDetail, route_decisions: [{ ...route, route_name_source: 'run_snapshot', decision: 'skipped', skip_reason: 'exclusion', condition_audits: [], actions: [], causal_exclusion: { status: 'available', config_version_id: 42, exclusion_index: 2, semantics_version: 1, exclusion_type: 'word', field: 'title', comparison: 'lowercase_substring', configured_value: 'live', configured_value_status: 'available', matched: true, compared_input_status: 'unavailable' } }] })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('Recorded causal exclusion: configuration 42, exclusion #3.')).toBeInTheDocument()
    expect(screen.getByText('Matched rule: Title contains configured substring “live”, ignoring case.')).toBeInTheDocument()
    expect(screen.getByText(`Route: ${route.route_name} (ID: ${route.route_id})`)).toBeInTheDocument()
  })

  describe('continued actions (BR-039)', () => {
    const continuedDetail = (over: Partial<DecisionDetail> = {}): DecisionDetail => ({
      ...baseDetail,
      route_decisions: [],
      continued_actions: [
        { id: 0, action_type: 'add_to_playlist', target_playlist_id: 'PL2', outcome: 'succeeded', executed_at: '2026-11-12T10:00:00Z', decision_run_id: 1, route_decision_id: 9, route_id: ROUTE_A, route_name: 'Music Discovery' },
        { id: 1, action_type: 'add_to_playlist', target_playlist_id: 'PL3', outcome: 'deferred', outcome_reason: 'quota_exhausted', decision_run_id: 1, route_decision_id: 9, route_id: ROUTE_B, route_name: null },
        { id: 2, action_type: 'add_to_playlist', target_playlist_id: 'PL4', outcome: 'failed', outcome_reason: 'mutation_application_uncertain', decision_run_id: 1, route_decision_id: 9, route_id: ROUTE_B, route_name: 'Ambient' },
      ],
      ...over,
    })

    it('shows the continued group as a stop before the end of the road, with the no-routes text and each row labelled', async () => {
      mockGetRun.mockResolvedValue({ id: 2, run_type: 'manual' })
      mockGetDecisionDetail.mockResolvedValue(continuedDetail())
      renderView('2', 'dQw4w9WgXcQ')
      const group = await screen.findByRole('region', { name: 'Continued from an earlier haul' })
      expect(within(group).getByRole('heading', { level: 3 })).toBeInTheDocument()
      expect(within(group).getByText('Haul 2 did not evaluate this video again. These playlist additions finish a decision made by haul 1.')).toBeInTheDocument()
      expect(screen.getByText("No routes were evaluated for this video in this haul. Its routes were decided in haul 1.")).toBeInTheDocument()
      // The group replaces the usual empty Layer 3 text.
      expect(screen.queryByText('No action outcomes recorded for this video.')).toBeNull()

      const stop = group.closest('li')!
      expect(within(stop).getByRole('heading', { level: 2, name: "Continues haul 1's decision" })).toBeInTheDocument()
      const pickedUp = screen.getByRole('heading', { level: 2, name: 'Picked up' })
      const end = screen.getByRole('heading', { level: 2, name: 'End of the road' })
      expect(pickedUp.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(end.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()

      const first = within(group).getByRole('group', { name: "PL2 — Continues haul 1's decision" })
      expect(within(first).getByText('Succeeded')).toBeInTheDocument()
      expect(within(first).getByText("Continues haul 1's decision")).toBeInTheDocument()
      expect(within(first).getByText('Route: Music Discovery')).toBeInTheDocument()
      expect(within(first).getByRole('link', { name: "See haul 1's decision" })).toHaveAttribute('href', '/runs/1/video/dQw4w9WgXcQ')

      const second = within(group).getByRole('group', { name: "PL3 — Continues haul 1's decision" })
      expect(within(second).getByText('Holding bay')).toBeInTheDocument()
      expect(within(second).getByText('Route name unavailable')).toBeInTheDocument()
      // An uncertain continued addition keeps its existing presentation.
      expect(within(group).getByText('Playlist outcome unknown')).toBeInTheDocument()
    })

    it('keeps the haul\'s own actions in their usual place and the usual Layer 2', async () => {
      mockGetDecisionDetail.mockResolvedValue(continuedDetail({ route_decisions: baseDetail.route_decisions }))
      renderView('2', 'dQw4w9WgXcQ')
      const group = await screen.findByRole('region', { name: 'Continued from an earlier haul' })
      expect(screen.getByText('Routes evaluated in order. Numbers show evaluation sequence.')).toBeInTheDocument()
      expect(screen.queryByText(/No routes were evaluated for this video in this haul/)).toBeNull()
      expect(screen.getAllByText('add_to_playlist → PLmusic').length).toBeGreaterThanOrEqual(1)
      expect(within(group).queryByText('add_to_playlist → PLmusic')).toBeNull()
    })

    it('shows no group and the usual empty text when nothing was continued', async () => {
      mockGetDecisionDetail.mockResolvedValue({ ...baseDetail, route_decisions: [] })
      renderView('1', 'dQw4w9WgXcQ')
      await screen.findByRole('heading', { level: 2, name: 'End of the road' })
      expect(screen.queryByRole('region', { name: 'Continued from an earlier haul' })).toBeNull()
      expect(screen.getByText('No action outcomes recorded for this video.')).toBeInTheDocument()
    })

    it('never shows the group in a simulation', async () => {
      mockGetRun.mockResolvedValue({ id: 2, run_type: 'dry_run' })
      mockGetDecisionDetail.mockResolvedValue(continuedDetail())
      renderView('2', 'dQw4w9WgXcQ')
      await screen.findByText("These actions were not executed. Accepted means the video matched this simulation's routing rules, not that a playlist was changed.")
      expect(screen.queryByRole('region', { name: 'Continued from an earlier haul' })).toBeNull()
    })

    it('names the hauls when the additions finish decisions of more than one haul', async () => {
      const d = continuedDetail()
      d.continued_actions[1] = { ...d.continued_actions[1], decision_run_id: 5 }
      mockGetDecisionDetail.mockResolvedValue(d)
      renderView('7', 'dQw4w9WgXcQ')
      expect(await screen.findByText('Haul 7 did not evaluate this video again. These playlist additions finish decisions made by hauls 1 and 5.')).toBeInTheDocument()
      expect(screen.getByText('No routes were evaluated for this video in this haul. Its routes were decided in hauls 1 and 5.')).toBeInTheDocument()
    })
  })

  it('shows a stored video failure as a sentence with the support code only under Technical details', async () => {
    const stored = 'diag:v1 phase=discovery operation=discover code=timeout'
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      processing_state: 'failed',
      final_outcome: 'failed',
      video: { ...baseDetail.video, final_outcome: 'failed', error_message: stored },
    })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText('YuHaul stopped waiting because a step took too long.')).toBeInTheDocument()
    const summary = screen.getByText('Technical details')
    expect(summary.closest('details')!.open).toBe(false)
    expect(summary.getAttribute('aria-label')).toMatch(/^Technical details for .+/)
    expect(screen.getByText(stored)).toBeInTheDocument()
    expect(summary.closest('p')).toBeNull()
  })

  it('replaces the diagnostic of an unreadable original decision with the plain reason', async () => {
    mockGetDecisionDetail.mockResolvedValue({
      ...baseDetail,
      processing_state: 'failed',
      final_outcome: 'failed',
      video: { ...baseDetail.video, final_outcome: 'failed', error_message: 'diag:v1 phase=action_execution operation=load_run code=original_decision_unavailable' },
    })
    renderView('1', 'dQw4w9WgXcQ')
    expect(await screen.findByText("Playlist additions not finished: the earlier haul's decision could not be read.")).toBeInTheDocument()
    expect(screen.queryByText(/diag:v1/)).toBeNull()
  })
})

describe('Journey road (Depot Board §7, §8, §9.4)', () => {
  const rejected: DecisionDetail = {
    ...baseDetail,
    final_outcome: 'rejected',
    route_decisions: [{
      ...baseDetail.route_decisions[0],
      decision: 'not_matched',
      actions: [],
      condition_audits: [
        { id: 0, condition_index: 0, field: 'duration_seconds', operator: 'gt', expected_value: '600', actual_value: '400', matched: false },
        { id: 1, condition_index: 1, field: 'title', operator: 'contains', expected_value: 'music', matched: true },
      ],
    }],
  }
  function setReducedMotion(reduce: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion: reduce'),
      media: query, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
  }
  function renderJourney() {
    return render(
      <MemoryRouter initialEntries={['/runs/1/video/dQw4w9WgXcQ']}>
        <ToastProvider>
          <Routes><Route path="/runs/:id/video/:videoId" element={<DecisionDetailView />} /></Routes>
        </ToastProvider>
      </MemoryRouter>,
    )
  }
  beforeEach(() => {
    localStorage.clear()
    setYuPrefs(defaultYuPrefs)
    sessionStorage.clear()
    setReducedMotion(false)
    mockGetRun.mockReset().mockResolvedValue({ id: 1, run_type: 'manual' })
    mockGetDecisionDetail.mockReset()
  })

  it('tells the outcome in Yu\'s bubble with the came-closest sentence in plain words for a single near miss', async () => {
    mockGetDecisionDetail.mockResolvedValue(rejected)
    renderJourney()
    expect(await screen.findByText(/Late Night Jazz Mix was turned away: no route matched\. It came closest on Music Discovery: duration longer than 10 min was not met\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "Open Music Discovery's sheet" })).toHaveAttribute('href', `/routes/${ROUTE_A}`)
    const road = screen.getByRole('list', { name: 'Journey' })
    expect(within(road).getByRole('heading', { level: 2, name: "Route 01 · Music Discovery (3a554e96): didn't match" })).toBeInTheDocument()
    expect(within(road).getByText('Turned away. Nothing was added to any playlist.')).toBeInTheDocument()
  })

  it('leaves out the came-closest sentence when the route failed by more than one condition', async () => {
    const audits = rejected.route_decisions[0].condition_audits.map((a) => ({ ...a, matched: false }))
    mockGetDecisionDetail.mockResolvedValue({ ...rejected, route_decisions: [{ ...rejected.route_decisions[0], condition_audits: audits }] })
    renderJourney()
    expect(await screen.findByText(/Late Night Jazz Mix was turned away: no route matched\./)).toBeInTheDocument()
    expect(screen.queryByText(/came closest/)).toBeNull()
  })

  it('shows the video\'s Yu cover art in the header, the same card as its postcard, never a YouTube image', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderJourney()
    const header = await screen.findByTestId('journey-thumb')
    expect(header).toHaveAttribute('aria-hidden', 'true')
    expect(header.querySelector('img')).toBeNull()
    const art = header.querySelector('svg.cover-art')!
    expect(art).not.toBeNull()
    // Journey is always at rest (§9.1 "Yu After Hours"): the same art as the postcard, never moving.
    expect(art).toHaveAttribute('data-motion', 'still')
    // The postcard for the same video, as the Board's list read gives it
    // (route decisions with action counts), drawn by the stack itself.
    const listForm = {
      ...baseDetail.video,
      continued_decision_run_ids: [],
      route_decisions: baseDetail.route_decisions.map(({ actions, condition_audits: _audits, ...d }) => ({
        ...d,
        action_counts: { succeeded: actions.filter((x) => x.outcome === 'succeeded').length, failed: 0, deferred: 0, not_attempted: 0 },
      })),
    }
    const postcard = render(
      <MemoryRouter>
        <JustDelivered runId={1} videos={[listForm]} routeNumbers={new Map()} motion="still" look="tv-cart" outfit={outfitForDate(new Date())} />
      </MemoryRouter>,
    )
    expect(art.outerHTML).toBe(postcard.container.querySelector('.postcard--top svg.cover-art')!.outerHTML)
  })

  it('hides the road\'s Yu from assistive technology and drives it in at Cozy', async () => {
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderJourney()
    const yu = await screen.findByTestId('journey-yu')
    expect(yu).toHaveAttribute('aria-hidden', 'true')
    expect(yu).toHaveClass('journey-yu--drive')
    // The TV cart's four casters turn while it rolls in, then stop (§7).
    expect(yu.querySelectorAll('.yu-wheel')).toHaveLength(4)
    const css = readFileSync(join(process.cwd(), 'src/views/journey.css'), 'utf8')
    expect(css).toMatch(/\.journey-yu--drive \.yu-wheel \{ animation: yu-spin [\d.]+s linear \d+;/)
    expect(css.split('@media (prefers-reduced-motion: reduce)')[1]).toMatch(/\.journey-yu--drive \.yu-wheel \{ animation: none; \}/)
  })

  it('does not drive in when the system asks for reduced motion', async () => {
    setReducedMotion(true)
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderJourney()
    expect(await screen.findByTestId('journey-yu')).not.toHaveClass('journey-yu--drive')
  })

  it('does not drive in when Motion is Still', async () => {
    setYuPrefs({ motion: 'still' })
    mockGetDecisionDetail.mockResolvedValue(baseDetail)
    renderJourney()
    expect(await screen.findByTestId('journey-yu')).not.toHaveClass('journey-yu--drive')
  })
})
