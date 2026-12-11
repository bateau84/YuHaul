// ADR-039 W1–W5 and the design checks for the playlist pickers: opening a
// page only reads the saved list; only the load/refresh button asks YouTube.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RouteEditor } from './RouteEditor'
import { ToastProvider } from './ToastProvider'
import { BacktestView } from '../views/BacktestView'
import { SettingsView } from '../views/SettingsView'
import * as mock from '../api/mock'
import { loadedList, notConnected, notLoaded } from '../test/playlists'
import type { Route } from '../types'
import { setYuPrefs } from '../yu/prefs'

const ROUTE_UUID = '11111111-2222-4333-8444-555555555555'

function route(overrides: Partial<Route> = {}): Route {
  return {
    id: ROUTE_UUID,
    name: 'New Discoveries',
    description: '',
    evaluation_order: 1,
    is_final: false,
    is_enabled: true,
    condition_composition: 'AND',
    conditions: [{ id: 101, route_id: ROUTE_UUID, condition_index: 0, field: 'title', operator: 'contains', value: 'music' }],
    actions: [{ id: 201, route_id: ROUTE_UUID, action_type: 'add_to_playlist', target_playlist_id: 'PLa1b2', action_index: 0 }],
    exclusions: [],
    created_at: '2026-08-01T10:00:00Z',
    updated_at: '2026-09-08T10:00:00Z',
    ...overrides,
  }
}

const NEW_DISCOVERIES = { playlist_id: 'PLa1b2', playlist_name: 'New Discoveries' }
const AMBIENT = { playlist_id: 'PLambient', playlist_name: 'Ambient' }

function okRefresh(playlists = [NEW_DISCOVERIES, AMBIENT]) {
  return { status: 200, body: loadedList(playlists, '2026-12-10T09:15:00Z') }
}

function renderSheet(r: Route = route(), onSave = vi.fn()) {
  render(
    <MemoryRouter>
      <RouteEditor route={r} onSave={onSave} onCancel={() => {}} />
    </MemoryRouter>,
  )
  return onSave
}

function settingsConnected(connected: boolean) {
  vi.spyOn(mock, 'getSettings').mockResolvedValue({
    schedule: '0 6 * * *',
    quota_limit: 10000,
    duplicate_threshold: 0.5,
    duplicate_behavior: 'continue',
    account_connected: connected,
  })
}

describe('playlist pickers: saved list and explicit refresh', () => {
  let refresh: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.restoreAllMocks()
    refresh = vi.spyOn(mock, 'refreshPlaylists')
  })
  afterEach(() => vi.restoreAllMocks())

  describe('W1: opening a page never asks YouTube', () => {
    for (const [name, body] of [['loaded', loadedList([AMBIENT])], ['not loaded', notLoaded()], ['not connected', notConnected()]] as const) {
      it(`delivery sheet (${name})`, async () => {
        const read = vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(body)
        renderSheet()
        await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
        await screen.findByText(/Playlists from YouTube as of|isn't loaded yet|isn't connected/)
        expect(refresh).not.toHaveBeenCalled()
      })
    }

    it('delivery sheet: Try again after a failed read repeats only the free read', async () => {
      const read = vi.spyOn(mock, 'getSavedPlaylists')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(notLoaded())
      renderSheet()
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent("Couldn't load your saved playlist list.")
      fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
      await screen.findByText(/isn't loaded yet/)
      expect(read).toHaveBeenCalledTimes(2)
      expect(refresh).not.toHaveBeenCalled()
    })

    it('Backtest editor reads once for the page and shows one line', async () => {
      vi.spyOn(mock, 'listRoutes').mockResolvedValue([route(), route({ id: '22222222-2222-4333-8444-555555555555', name: 'Two' })])
      const read = vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
      render(
        <MemoryRouter>
          <ToastProvider>
            <BacktestView />
          </ToastProvider>
        </MemoryRouter>,
      )
      await screen.findAllByLabelText('Playlist')
      await screen.findByText(/isn't loaded yet/)
      expect(screen.getAllByRole('button', { name: 'Load playlists from YouTube' })).toHaveLength(1)
      expect(read).toHaveBeenCalledTimes(1)
      expect(refresh).not.toHaveBeenCalled()
    })

    for (const connected of [true, false]) {
      it(`Settings (${connected ? 'connected' : 'not connected'})`, async () => {
        settingsConnected(connected)
        vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([])
        const read = vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
        render(
          <MemoryRouter>
            <ToastProvider>
              <SettingsView />
            </ToastProvider>
          </MemoryRouter>,
        )
        if (connected) {
          await screen.findByRole('button', { name: 'Load playlists from YouTube' })
          expect(read).toHaveBeenCalledTimes(1)
        } else {
          await screen.findByText('Connect your YouTube account to choose your playlists for retention.')
          expect(read).not.toHaveBeenCalled()
        }
        expect(refresh).not.toHaveBeenCalled()
      })
    }
  })

  it('W2: in not_loaded, Load sends one refresh and fills every picker on the sheet', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
    refresh.mockResolvedValue(okRefresh())
    const twoRows = route({
      actions: [
        { action_type: 'add_to_playlist', target_playlist_id: 'PLa1b2', action_index: 0 },
        { action_type: 'add_to_playlist', target_playlist_id: '', action_index: 1 },
      ],
    })
    renderSheet(twoRows)
    const button = await screen.findByRole('button', { name: 'Load playlists from YouTube' })
    button.focus()
    fireEvent.click(button)
    await screen.findByText('✓ Loaded 2 playlists from YouTube.')
    expect(refresh).toHaveBeenCalledTimes(1)
    const [first, second] = screen.getAllByLabelText('Playlist') as HTMLSelectElement[]
    expect(within(first).getByRole('option', { name: 'New Discoveries' }).selected).toBe(true)
    expect(within(second).getByRole('option', { name: 'Ambient' })).toBeInTheDocument()
    // The same element becomes the refresh button and keeps focus.
    expect(button).toHaveTextContent('Refresh from YouTube')
    expect(button).toHaveFocus()
    expect(screen.getByText(/Playlists from YouTube as of/).querySelector('time')).toHaveAttribute('datetime', '2026-12-10T09:15:00Z')
    // BR-048: once names are shown, Deliver to carries the names-only label after its title.
    const deliver = screen.getByRole('heading', { name: 'Deliver to' })
    expect(deliver.nextElementSibling).toHaveTextContent('names from YouTube')
    expect(within(deliver.parentElement!).getByRole('button', { name: 'About the sources' }))
      .toHaveAccessibleDescription('Playlist names come from YouTube.')
  })

  it('W3: a 429 keeps the previous list selectable and shows the quota message with the reset time', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([NEW_DISCOVERIES, AMBIENT]))
    refresh.mockResolvedValue({ status: 429, body: { error: 'quota_exhausted' } })
    const resetAt = new Date(2026, 11, 11, 9, 0).toISOString()
    vi.spyOn(mock, 'getOverview').mockResolvedValue({
      last_run: null, runs_today: 0, error_count: 0, deferred_count: 0,
      quota: { daily_limit: 10000, consumed_today: 10000, remaining: 0, reset_at: resetAt },
    } as Awaited<ReturnType<typeof mock.getOverview>>)
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    const status = await screen.findByText(/YouTube quota is used up for today, so the list wasn't refreshed\./)
    const clock = new Date(resetAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    expect(status).toHaveTextContent(`Try again after ${clock}.`)
    expect(status).toHaveTextContent(/The list from .* still works\./)
    const select = screen.getByLabelText('Playlist') as HTMLSelectElement
    expect(select).toBeEnabled()
    expect(within(select).getByRole('option', { name: 'Ambient' })).toBeInTheDocument()
  })

  it('W3: with no reset time, the quota message says to wait for the reset', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([AMBIENT]))
    refresh.mockResolvedValue({ status: 429, body: { error: 'quota_exhausted' } })
    vi.spyOn(mock, 'getOverview').mockRejectedValue(new Error('down'))
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    expect(await screen.findByText(/Try again after the quota resets\./)).toBeInTheDocument()
  })

  it('W4: while a refresh is in flight the button is aria-disabled and a double press sends one request', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
    let finish!: (v: { status: number; body: unknown }) => void
    refresh.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderSheet()
    const button = await screen.findByRole('button', { name: 'Load playlists from YouTube' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveTextContent('Loading…')
    expect(button).toBeEnabled() // never `disabled`, so focus stays
    expect(screen.getByRole('status')).toHaveTextContent('Loading playlists from YouTube…')
    await act(async () => finish(okRefresh()))
    await screen.findByText('✓ Loaded 2 playlists from YouTube.')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('under the Still motion setting the busy spinner does not rotate', async () => {
    setYuPrefs({ motion: 'still' })
    try {
      vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
      refresh.mockReturnValue(new Promise(() => {}))
      renderSheet()
      const button = await screen.findByRole('button', { name: 'Load playlists from YouTube' })
      fireEvent.click(button)
      const icon = button.querySelector('svg')
      expect(button).toHaveTextContent('Loading…')
      expect(icon).not.toBeNull()
      expect(icon).not.toHaveClass('spinner')
    } finally {
      setYuPrefs({ motion: 'cozy' })
    }
  })

  it('W5: a stored target with no loaded list is shown as "Playlist {id}" with no claim', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
    const onSave = renderSheet()
    const select = (await screen.findByLabelText('Playlist')) as HTMLSelectElement
    await screen.findByText(/isn't loaded yet/)
    expect(within(select).getByRole('option', { name: 'Playlist PLa1b2' }).selected).toBe(true)
    expect(screen.queryByText(/unavailable/i)).toBeNull()
    expect(screen.queryByText(/not in the list/)).toBeNull()
    // No playlist name is shown yet, so no source label.
    expect(screen.queryByRole('button', { name: 'About the sources' })).toBeNull()
    // Changing a condition and saving keeps the target.
    fireEvent.change(screen.getByLabelText('Condition 1 value'), { target: { value: 'jazz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save sheet' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].actions[0].target_playlist_id).toBe('PLa1b2')
  })

  it('D3: a loaded list without the target labels it "(not in the list)" with the explanation', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([AMBIENT]))
    renderSheet()
    const select = (await screen.findByLabelText('Playlist')) as HTMLSelectElement
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Playlist PLa1b2 (not in the list)' }).selected).toBe(true))
    const note = screen.getByText(/This playlist isn't in the list from/)
    expect(note).toHaveTextContent('If you created it on YouTube after that, refresh the list.')
    expect(select.getAttribute('aria-describedby')).toContain(note.id)
  })

  it('409 shows the not-connected message and the connect link', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([AMBIENT]))
    refresh.mockResolvedValue({ status: 409, body: { error: 'not_connected' } })
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    expect(await screen.findByText("⚠ YouTube isn't connected, so the list can't be loaded.")).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Connect YouTube account' })
    expect(link).toHaveAttribute('href', '/settings#youtube-account')
    expect(screen.queryByRole('button', { name: /from YouTube/ })).toBeNull()
    // The button that had focus is gone; focus moves to the link that replaces it.
    await waitFor(() => expect(link).toHaveFocus())
  })

  it('502 keeps the list and offers View account status', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([AMBIENT]))
    refresh.mockResolvedValue({ status: 502, body: { error: 'failed to refresh playlists' } })
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    expect(await screen.findByText(/Couldn't get the list from YouTube\. Try again later\./)).toHaveTextContent(/still works/)
    expect(screen.getByRole('link', { name: 'View account status' })).toHaveAttribute('href', '/settings#youtube-account')
  })

  it('500 says the new list could not be saved', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([AMBIENT]))
    refresh.mockResolvedValue({ status: 500, body: { error: 'failed to save playlists' } })
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    expect(await screen.findByText(/YuHaul couldn't save the new list\./)).toBeInTheDocument()
  })

  it('a dropped connection is followed by exactly one free read and no second refresh; the line, button and status stay', async () => {
    let finishRead!: (v: ReturnType<typeof loadedList>) => void
    const read = vi.spyOn(mock, 'getSavedPlaylists')
      .mockResolvedValueOnce(loadedList([AMBIENT]))
      .mockReturnValueOnce(new Promise((resolve) => { finishRead = resolve }))
    refresh.mockRejectedValue(new TypeError('Failed to fetch'))
    renderSheet()
    const button = await screen.findByRole('button', { name: 'Refresh from YouTube' })
    const status = screen.getByRole('status')
    button.focus()
    fireEvent.click(button)
    expect(await screen.findByText(/Couldn't confirm whether the list was refreshed/)).toBeInTheDocument()
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    // While the follow-up read runs, the current line, button and status region stay.
    expect(button).toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(screen.getByRole('status')).toBe(status)
    await act(async () => finishRead(loadedList([AMBIENT, NEW_DISCOVERIES])))
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    expect(button).toHaveFocus()
    expect(screen.getByRole('status')).toBe(status)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a dropped connection whose follow-up read fails shows Read failed', async () => {
    vi.spyOn(mock, 'getSavedPlaylists')
      .mockResolvedValueOnce(loadedList([AMBIENT]))
      .mockRejectedValueOnce(new Error('offline'))
    refresh.mockRejectedValue(new TypeError('Failed to fetch'))
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from YouTube' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your saved playlist list.")
  })

  it('loaded but empty: create link opens a new tab and refresh is offered', async () => {
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([]))
    renderSheet()
    expect(await screen.findByText(/Your YouTube account had no playlists as of/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Create a playlist on YouTube \(opens in a new tab\)/ })
    expect(link).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('button', { name: 'Refresh from YouTube' })).toBeInTheDocument()
  })

  it('Settings: a load fills the retention picker; all-chosen disables it', async () => {
    settingsConnected(true)
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([
      { id: 1, playlist_id: 'PLambient', playlist_name: 'Ambient', designated_at: '2026-08-01T10:00:00Z', is_active: true },
    ])
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(notLoaded())
    refresh.mockResolvedValue(okRefresh([AMBIENT]))
    render(
      <MemoryRouter>
        <ToastProvider>
          <SettingsView />
        </ToastProvider>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Load playlists from YouTube' }))
    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    await waitFor(() =>
      expect(within(select).getByRole('option', { name: 'All listed playlists are already retention playlists' })).toBeInTheDocument(),
    )
    expect(select).toBeDisabled()
    expect(refresh).toHaveBeenCalledTimes(1)
    // BR-048: a playlist is listed by name, so the section credits YouTube.
    const heading = screen.getByRole('heading', { name: 'Retention playlists' })
    expect(heading.nextElementSibling).toHaveTextContent('names from YouTube')
  })
})
