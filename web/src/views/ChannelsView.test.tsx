import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { ChannelsView } from './ChannelsView'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import * as api from '../api/client'
import type { ChannelDetail } from '../types'

describe('ChannelsView', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderView(initialEntry = '/analytics/channels') {
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <Routes>
            <Route path="/analytics/channels" element={<ChannelsView />} />
            <Route path="/analytics/channels/:channelId" element={<ChannelsView />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    )
  }

  it('renders the channel list with advisory badges', async () => {
    renderView()
    await waitFor(() => expect(screen.getByText('Jazz Club')).toBeInTheDocument())

    expect(screen.getByText('Focus Sounds')).toBeInTheDocument()
    expect(screen.getByText('Low usefulness')).toBeInTheDocument()
    expect(screen.getByText('High duplicate rate')).toBeInTheDocument()
  })

  describe('sorting the channel table', () => {
    const rows = [
      { channel_id: 'UCa', channel_name: 'beta', total_discovered: 9, total_routed: 1, total_retained: 1, usefulness_rate: 0.5, yield: 0 },
      { channel_id: 'UCb', channel_name: 'Alpha', total_discovered: 100, total_routed: 2, total_retained: 2, usefulness_rate: 0.9, yield: 0 },
      { channel_id: 'UCc', channel_name: 'gamma', total_discovered: 20, total_routed: 3, total_retained: 3, usefulness_rate: 0.1, yield: 0 },
    ]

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

    function renderSorted(initialEntry = '/analytics/channels') {
      vi.spyOn(mock, 'listChannels').mockResolvedValue(rows.map((r) => ({ ...r })))
      return render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <ToastProvider>
            <Routes>
              <Route path="/analytics/channels" element={<><ChannelsView /><LocationProbe /></>} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>,
      )
    }

    const order = () => within(screen.getByRole('table')).getAllByRole('link').map((a) => a.textContent)
    const header = (name: string) => screen.getByRole('columnheader', { name: new RegExp(`^${name}`) })
    const sortButton = (name: string) => within(header(name)).getByRole('button')

    it('defaults to usefulness, highest first, with aria-sort only on that column', async () => {
      renderSorted()
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      expect(order()).toEqual(['Alpha', 'beta', 'gamma'])
      expect(header('Usefulness')).toHaveAttribute('aria-sort', 'descending')
      for (const n of ['Channel', 'Discovered', 'Routed', 'Retained']) expect(header(n)).not.toHaveAttribute('aria-sort')
    })

    it('sorts by a column, reverses on a second activation and keeps the sort in the URL', async () => {
      renderSorted('/analytics/channels?tab=keep')
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())

      fireEvent.click(sortButton('Discovered'))
      expect(order()).toEqual(['Alpha', 'gamma', 'beta'])
      expect(header('Discovered')).toHaveAttribute('aria-sort', 'descending')
      expect(header('Usefulness')).not.toHaveAttribute('aria-sort')
      let search = new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1])
      expect(Object.fromEntries(search)).toEqual({ tab: 'keep', sort: 'discovered', dir: 'desc' })

      fireEvent.click(sortButton('Discovered'))
      expect(order()).toEqual(['beta', 'gamma', 'Alpha'])
      expect(header('Discovered')).toHaveAttribute('aria-sort', 'ascending')
      search = new URLSearchParams((screen.getByTestId('location').textContent ?? '').split('?')[1])
      expect(search.get('dir')).toBe('asc')
    })

    it('restores the sort from the URL', async () => {
      renderSorted('/analytics/channels?sort=channel&dir=desc')
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      expect(order()).toEqual(['gamma', 'beta', 'Alpha'])
      expect(header('Channel')).toHaveAttribute('aria-sort', 'descending')
    })

    it('falls back to the default for invalid URL values', async () => {
      renderSorted('/analytics/channels?sort=nope&dir=sideways')
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      expect(order()).toEqual(['Alpha', 'beta', 'gamma'])
      expect(header('Usefulness')).toHaveAttribute('aria-sort', 'descending')
    })

    it('sorts with real Enter and Space key presses on the focused header button', async () => {
      const user = userEvent.setup()
      renderSorted()
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      const button = sortButton('Channel')
      expect(button.tagName).toBe('BUTTON')
      expect(button).toHaveAttribute('type', 'button')

      button.focus()
      await user.keyboard('{Enter}')
      expect(order()).toEqual(['Alpha', 'beta', 'gamma'])
      expect(header('Channel')).toHaveAttribute('aria-sort', 'ascending')
      expect(sortButton('Channel')).toHaveFocus()

      await user.keyboard(' ')
      expect(order()).toEqual(['gamma', 'beta', 'Alpha'])
      expect(header('Channel')).toHaveAttribute('aria-sort', 'descending')

      await user.tab()
      expect(sortButton('Discovered')).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(header('Discovered')).toHaveAttribute('aria-sort', 'descending')
    })

    it('replaces the history entry when the sort changes', async () => {
      renderSorted()
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      expect(screen.getByTestId('navtype')).toHaveTextContent('POP')
      fireEvent.click(sortButton('Routed'))
      expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE')
    })

    it('shows a dash for a channel with no usefulness value and sorts it last', async () => {
      vi.spyOn(mock, 'listChannels').mockResolvedValue([
        ...rows.map((r) => ({ ...r })),
        { channel_id: 'UCn', channel_name: 'aardvark', total_discovered: 0, total_routed: 0, total_retained: 0, usefulness_rate: null, yield: 0 },
      ])
      render(
        <MemoryRouter initialEntries={['/analytics/channels?sort=usefulness&dir=asc']}>
          <ToastProvider>
            <Routes>
              <Route path="/analytics/channels" element={<ChannelsView />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>,
      )
      await waitFor(() => expect(screen.getByText('aardvark')).toBeInTheDocument())
      expect(order()).toEqual(['gamma', 'beta', 'Alpha', 'aardvark'])
      const row = screen.getByText('aardvark').closest('tr') as HTMLElement
      expect(within(row).getByText('—')).toBeInTheDocument()
    })

    it('labels the sort controls with a visible "Sort by"', async () => {
      renderSorted()
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      expect(screen.getByText('Sort by')).toBeInTheDocument()
    })

    it('returns from a channel to the list with the sort it had', async () => {
      vi.spyOn(api, 'getChannel').mockResolvedValue({
        ...rows[1],
        duplicate_provenance: { discovery_credit: 0, relevance_credit: 0 },
        retention_signals: { user_driven: 0, yuhaul_routed: 0 },
        recent_videos: [],
        matched_routes: [],
        advisories: [],
      })
      vi.spyOn(mock, 'listChannels').mockResolvedValue(rows.map((r) => ({ ...r })))
      render(
        <MemoryRouter initialEntries={['/analytics/channels?sort=channel&dir=desc']}>
          <ToastProvider>
            <Routes>
              <Route path="/analytics/channels" element={<><ChannelsView /><LocationProbe /></>} />
              <Route path="/analytics/channels/:channelId" element={<><ChannelsView /><LocationProbe /></>} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>,
      )
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument())
      fireEvent.click(screen.getByRole('link', { name: 'Alpha' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Back to channels' }))

      await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
      expect(screen.getByTestId('location')).toHaveTextContent('/analytics/channels?sort=channel&dir=desc')
      expect(order()).toEqual(['gamma', 'beta', 'Alpha'])
      expect(header('Channel')).toHaveAttribute('aria-sort', 'descending')
    })
  })

  it('renders channel detail with provenance breakdowns', async () => {
    renderView('/analytics/channels/UCdemo1')
    await waitFor(() => expect(screen.getByText('Jazz Club')).toBeInTheDocument())

    expect(screen.getByText('Discovery & Relevance Credit')).toBeInTheDocument()
    expect(screen.getByText('Retention Signal Provenance')).toBeInTheDocument()
    expect(screen.getByText('First discovered')).toBeInTheDocument()
    expect(screen.getByText('User-added')).toBeInTheDocument()
    expect(screen.getByText(/not counted as retention/)).toBeInTheDocument()
  })

  it('renders channel detail without crashing on sparse server response', async () => {
    const sparse: ChannelDetail = {
      channel_id: 'UCsparse',
      channel_name: 'Sparse Channel',
      total_discovered: 10,
      total_routed: 4,
      total_retained: 2,
      usefulness_rate: 0.2,
      yield: 0.4,
    } as unknown as ChannelDetail
    vi.spyOn(mock, 'getChannel').mockResolvedValueOnce(sparse)
    renderView('/analytics/channels/UCsparse')

    await waitFor(() => expect(screen.getByText('Sparse Channel')).toBeInTheDocument())
    expect(screen.getByText('Discovery & Relevance Credit')).toBeInTheDocument()
    expect(screen.getByText('Retention Signal Provenance')).toBeInTheDocument()
  })

  // The fixture below is the exact JSON emitted by GET /api/analytics/channels/UC1
  // on a real server with a seeded advisory + recent video (asserted by
  // internal/stats/handlers_test.go:TestHandler_GetChannel_RealResponseShape).
  // It proves the component renders the server's advisory_type/channel_id
  // vocabulary without the "Element type is invalid" crash the reviewer flagged.
  it('renders an advisory from the real server response shape', async () => {
    const realServerResponse: ChannelDetail = {
      channel_id: 'UC1',
      channel_name: 'Channel One',
      total_discovered: 100,
      total_routed: 40,
      total_retained: 5,
      yield: 0.4,
      usefulness_rate: 0.05,
      duplicate_rate: 0.01,
      duplicate_provenance: { discovery_credit: 0, relevance_credit: 1 },
      retention_signals: { user_driven: 0, yuhaul_routed: 0 },
      recent_videos: [
        {
          id: 1,
          video_id: 'v1',
          channel_id: 'UC1',
          title: 'Test Title',
          processing_state: 'completed',
          final_outcome: 'accepted',
          published_at: '2026-09-09T19:39:57.811402Z',
          discovered_at: '2026-09-10T19:39:57.811402Z',
          completed_at: '2026-09-10T19:39:57.811402Z',
        },
      ],
      recent_video_provenance: [],
      matched_routes: [{ route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', name: 'Music', match_count: 3 }],
      advisories: [
        {
          id: 1,
          channel_id: 'UC1',
          channel_name: 'Channel One',
          advisory_type: 'low_usefulness',
          status: 'active',
          generated_at: '2026-09-10T19:39:57.811402Z',
          evidence_snapshot: { window_days: 90, discovered: 100, retained: 5 },
        },
      ],
    }
    vi.spyOn(api, 'getChannel').mockResolvedValue(realServerResponse)
    renderView('/analytics/channels/UC1')

    await waitFor(() => expect(screen.getByText('Channel One')).toBeInTheDocument())

    // Advisory region renders the real advisory (label lookup from advisory_type).
    expect(screen.getByText('Low usefulness')).toBeInTheDocument()
    // Evidence line derived from evidence_snapshot.
    expect(screen.getByText(/5\.0% usefulness \(5 retained of 100 discovered\) over 90 days\./)).toBeInTheDocument()
    // Action buttons render (dismiss/ignore/act).
    expect(screen.getByRole('button', { name: /Dismiss/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Ignore 30 days/i })).toBeInTheDocument()
    // Recent video region renders title and outcome.
    expect(screen.getByText('Test Title')).toBeInTheDocument()
    expect(screen.getByText('Delivered')).toBeInTheDocument()
  })

  // Two routes may share a display name (BR-003 AC10); the matched-route
  // breakdown must keep them as separate rows keyed by route UUID.
  it('keeps same-named matched routes distinct with short UUID suffixes and counts', async () => {
    const duplicateNameDetail = {
      channel_id: 'UCdup',
      channel_name: 'Duplicate Routes Channel',
      total_discovered: 30,
      total_routed: 9,
      total_retained: 2,
      usefulness_rate: 0.067,
      yield: 0.222,
      duplicate_provenance: { discovery_credit: 0, relevance_credit: 0 },
      retention_signals: { user_driven: 0, yuhaul_routed: 0 },
      recent_videos: [],
      matched_routes: [
        { route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', name: 'Ambient', match_count: 7 },
        { route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', name: 'Ambient', match_count: 2 },
      ],
      advisories: [],
    } satisfies ChannelDetail
    vi.spyOn(api, 'getChannel').mockResolvedValue(duplicateNameDetail)

    renderView('/analytics/channels/UCdup')
    await waitFor(() => expect(screen.getByText('Duplicate Routes Channel')).toBeInTheDocument())

    expect(screen.getByText('(3a554e96)')).toBeInTheDocument()
    expect(screen.getByText('(4c7c3b7e)')).toBeInTheDocument()
    expect(screen.getByText(/— 7 matches/)).toBeInTheDocument()
    expect(screen.getByText(/— 2 matches/)).toBeInTheDocument()
  })

  it('dismisses an advisory from the detail view', async () => {
    const dismissSpy = vi.spyOn(mock, 'dismissAdvisory')
    renderView('/analytics/channels/UCdemo1')
    await waitFor(() => expect(screen.getByText('Jazz Club')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }))
    await waitFor(() => expect(dismissSpy).toHaveBeenCalledWith(1))
  })

  it('shows an accessible fetch-error state when the channel list fetch fails', async () => {
    vi.spyOn(mock, 'listChannels').mockRejectedValueOnce(new Error('network down'))

    renderView()

    const alert = await waitFor(() => screen.getByRole('alert'))
    expect(alert).toHaveTextContent('Failed to load channels. Check your connection and try again.')
    expect(alert).toHaveAttribute('aria-live', 'assertive')

    const retry = screen.getByRole('button', { name: /^Retry$/ })
    await waitFor(() => expect(retry).toHaveFocus())

    // A failed fetch never renders the empty state.
    expect(screen.queryByText(/No channel data yet/)).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('renders the empty state only when the fetch succeeds with an empty list', async () => {
    vi.spyOn(mock, 'listChannels').mockResolvedValueOnce([])

    renderView()

    await waitFor(() => expect(screen.getByText('No channel data yet.')).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('recovers to the channel list after a successful retry', async () => {
    vi.spyOn(mock, 'listChannels').mockRejectedValueOnce(new Error('network down'))

    renderView()

    const retry = await waitFor(() => screen.getByRole('button', { name: /^Retry$/ }))
    fireEvent.click(retry)

    await waitFor(() => expect(screen.getByText('Jazz Club')).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('stays in the fetch-error state and re-enables retry when retry also fails', async () => {
    vi.spyOn(mock, 'listChannels')
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce(new Error('still down'))

    renderView()

    const retry = await waitFor(() => screen.getByRole('button', { name: /^Retry$/ }))
    fireEvent.click(retry)

    await waitFor(() => expect(document.querySelector('.toast')).toHaveTextContent(/Retry failed. Please try again./i))
    expect(screen.getByText('Failed to load channels. Check your connection and try again.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Retry$/ })).toBeEnabled())
    expect(screen.queryByText(/No channel data yet/)).not.toBeInTheDocument()
  })
})
