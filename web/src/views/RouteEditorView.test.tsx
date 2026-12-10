import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { RouteEditorView } from './RouteEditorView'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import { loadedList } from '../test/playlists'
import type { Route as RouteModel } from '../types'

const ROUTE_A = '11111111-2222-4333-8444-555555555555'
const ROUTE_B = 'aaaabbbb-cccc-4ddd-8eee-ffff00000000'
const ROUTE_C = 'bbbbcccc-dddd-4eee-8fff-000011112222'

const routeFixture = (overrides: Partial<RouteModel> = {}): RouteModel => ({
  id: ROUTE_A,
  name: 'Music Discovery',
  description: 'Route music-related uploads to the discovery playlist.',
  evaluation_order: 1,
  is_final: false,
  is_enabled: true,
  condition_composition: 'AND',
  conditions: [
    { id: 101, route_id: ROUTE_A, condition_index: 0, field: 'title', operator: 'contains', value: 'music' },
  ],
  actions: [
    { id: 201, route_id: ROUTE_A, action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', action_index: 0 },
  ],
  exclusions: [],
  created_at: '2026-08-01T10:00:00Z',
  updated_at: '2026-09-08T10:00:00Z',
  ...overrides,
})

function renderWithToast(ui: React.ReactElement) {
  return render(<ToastProvider>{ui}</ToastProvider>)
}

function renderAt(path: string) {
  return renderWithToast(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/routes" element={<div data-testid="routes-list">Routes list</div>} />
        <Route path="/routes/new" element={<RouteEditorView />} />
        <Route path="/routes/:id" element={<RouteEditorView />} />
        <Route path="/runs/:id" element={<div data-testid="run-detail">Haul detail</div>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('RouteEditorView', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/')
    sessionStorage.clear()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    HTMLDialogElement.prototype.showModal = vi.fn()
    HTMLDialogElement.prototype.close = vi.fn()
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([
      { playlist_id: 'PLmusic', playlist_name: 'Music Discovery' },
      { playlist_id: 'PLambient', playlist_name: 'Ambient' },
    ]))
  })

  it('creates a new route with the next evaluation order and opens it for editing', async () => {
    vi.spyOn(mock, 'listRoutes').mockResolvedValueOnce([
      routeFixture({ id: ROUTE_A, name: 'A', evaluation_order: 1 }),
      routeFixture({ id: ROUTE_B, name: 'B', evaluation_order: 2 }),
    ])
    const createSpy = vi.spyOn(mock, 'createRoute').mockResolvedValueOnce(routeFixture({ id: ROUTE_C, name: 'New Test Route', evaluation_order: 3 }))
    vi.spyOn(mock, 'getRoute').mockResolvedValueOnce(routeFixture({ id: ROUTE_C, name: 'New Test Route', evaluation_order: 3 }))

    renderAt('/routes/new')

    await waitFor(() => expect(screen.queryByText('Loading route...')).not.toBeInTheDocument())

    fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'New Test Route' } })

    fireEvent.click(screen.getByRole('button', { name: /Add condition/i }))
    fireEvent.change(screen.getByLabelText(/Condition 1 value/i), { target: { value: 'test' } })

    fireEvent.click(screen.getByRole('button', { name: /Add playlist action/i }))
    const playlistSelect = await waitFor(() => screen.getByLabelText('Playlist'))
    fireEvent.change(playlistSelect, { target: { value: 'PLmusic' } })

    fireEvent.click(screen.getByRole('button', { name: /Save sheet/i }))

    await waitFor(() => expect(createSpy).toHaveBeenCalled())

    const submitted = createSpy.mock.calls[0][0]
    expect(submitted.name).toBe('New Test Route')
    expect(submitted.evaluation_order).toBe(3)
    expect(submitted.conditions).toHaveLength(1)
    expect(submitted.actions).toHaveLength(1)
    // The browser sends only the canonical public action type (ADR-007/ARS-001).
    expect(submitted.actions[0].action_type).toBe('add_to_playlist')

    await waitFor(() => expect(screen.getByText('Delivery sheet · New Test Route (bbbbcccc)')).toBeInTheDocument())
    expect(document.querySelector('.toast-region')).toHaveTextContent('Route created')
  })

  it('shows an error toast when route creation fails', async () => {
    vi.spyOn(mock, 'listRoutes').mockResolvedValueOnce([])
    vi.spyOn(mock, 'createRoute').mockRejectedValueOnce(new Error('duplicate evaluation order'))

    renderAt('/routes/new')

    await waitFor(() => expect(screen.queryByText('Loading route...')).not.toBeInTheDocument())

    fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'Failing Route' } })
    fireEvent.click(screen.getByRole('button', { name: /Add condition/i }))
    fireEvent.change(screen.getByLabelText(/Condition 1 value/i), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: /Add playlist action/i }))
    const playlistSelect = await waitFor(() => screen.getByLabelText('Playlist'))
    fireEvent.change(playlistSelect, { target: { value: 'PLmusic' } })
    fireEvent.click(screen.getByRole('button', { name: /Save sheet/i }))

    await waitFor(() => expect(document.querySelector('.toast')).toHaveTextContent(/duplicate evaluation order/i))
    expect(screen.queryByTestId('routes-list')).not.toBeInTheDocument()
  })

  it('edits an existing route, calls update, and stays on the editor', async () => {
    vi.spyOn(mock, 'getRoute').mockResolvedValueOnce(routeFixture())
    const updateSpy = vi.spyOn(mock, 'updateRoute').mockResolvedValueOnce(routeFixture({ name: 'Updated Music' }))

    renderAt(`/routes/${ROUTE_A}`)

    await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'Updated Music' } })
    fireEvent.click(screen.getByRole('button', { name: /Save sheet/i }))

    await waitFor(() => expect(updateSpy).toHaveBeenCalled())

    const [routeId, submitted] = updateSpy.mock.calls[0]
    expect(routeId).toBe(ROUTE_A)
    expect(submitted.name).toBe('Updated Music')
    // A reloaded route is re-submitted with the canonical public action type.
    expect(submitted.actions[0].action_type).toBe('add_to_playlist')

    expect(screen.queryByTestId('routes-list')).not.toBeInTheDocument()
    // Accepted copy (admin design, Route Editor): "Route saved".
    await waitFor(() => expect(document.querySelector('.toast-region')).toHaveTextContent('Route saved'))
  })

  it('deletes an existing route and calls the delete endpoint', async () => {
    vi.spyOn(mock, 'getRoute').mockResolvedValueOnce(routeFixture())
    const deleteSpy = vi.spyOn(mock, 'deleteRoute').mockResolvedValueOnce(undefined)

    renderAt(`/routes/${ROUTE_A}`)

    await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Delete this route…' }))

    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeInTheDocument())
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^Delete$/i }))

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(ROUTE_A))
    await waitFor(() => expect(screen.getByTestId('routes-list')).toBeInTheDocument())
    expect(document.querySelector('.toast-region')).toHaveTextContent('Route deleted')
  })

  it('shows route not found for an unknown id', async () => {
    vi.spyOn(mock, 'listRoutes').mockResolvedValueOnce([routeFixture()])
    vi.spyOn(mock, 'getRoute').mockResolvedValueOnce(undefined)

    renderAt('/routes/00000000-0000-4000-8000-000000000000')

    await waitFor(() => expect(screen.queryByText('Loading route...')).not.toBeInTheDocument())
    expect(screen.getByText('Route not found')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Back to Routes/i })).toBeInTheDocument()
  })

  it('shows a network error with retry', async () => {
    vi.spyOn(mock, 'listRoutes').mockRejectedValueOnce(new Error('network error'))

    renderAt(`/routes/${ROUTE_A}`)

    await waitFor(() => expect(screen.queryByText('Loading route...')).not.toBeInTheDocument())
    expect(screen.getByText('Failed to load route')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
  })

  describe('Test drive this sheet', () => {
    function setup() {
      const saved = [
        routeFixture({ id: ROUTE_A, name: 'Music Discovery', evaluation_order: 1 }),
        routeFixture({ id: ROUTE_B, name: 'Ambient', evaluation_order: 2 }),
      ]
      vi.spyOn(mock, 'listRoutes').mockResolvedValue(saved)
      vi.spyOn(mock, 'getRoute').mockResolvedValue(routeFixture())
      vi.spyOn(mock, 'getDuplicateThreshold').mockResolvedValue({
        threshold: 0.42,
        default_threshold: 0.5,
        duplicate_behavior: 'skip',
        range: { min: 0, max: 1 },
      })
      return {
        createSpy: vi.spyOn(mock, 'createRoute'),
        updateSpy: vi.spyOn(mock, 'updateRoute'),
      }
    }

    async function startTestDrive() {
      fireEvent.click(screen.getByRole('button', { name: 'Test drive this sheet' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Start test drive', hidden: true }))
    }

    it('sends the unsaved draft without saving, opens the new haul, and keeps the edits on return', async () => {
      const { createSpy, updateSpy } = setup()
      const dryRunSpy = vi.spyOn(mock, 'startDryRun').mockResolvedValue({ run_id: 77, status: 'running' })

      const first = renderAt(`/routes/${ROUTE_A}`)
      await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'Music Draft' } })
      fireEvent.change(screen.getByLabelText(/Condition 1 value/i), { target: { value: 'synth' } })

      await startTestDrive()

      await waitFor(() => expect(screen.getByTestId('run-detail')).toBeInTheDocument())
      expect(dryRunSpy).toHaveBeenCalledTimes(1)
      const draft = dryRunSpy.mock.calls[0][0]!
      expect(draft.duplicate_threshold).toBe(0.42)
      // The whole configuration, in order, with this sheet's unsaved form in place of its saved version.
      expect(draft.routes.map((r) => r.id)).toEqual([ROUTE_A, ROUTE_B])
      expect(draft.routes[0].name).toBe('Music Draft')
      expect(draft.routes[0].conditions[0].value).toBe('synth')
      expect(draft.routes[1].name).toBe('Ambient')
      expect(createSpy).not.toHaveBeenCalled()
      expect(updateSpy).not.toHaveBeenCalled()

      // Coming back to the sheet finds the unsaved edits, still unsaved.
      first.unmount()
      renderAt(`/routes/${ROUTE_A}`)
      await waitFor(() => expect(screen.getByDisplayValue('Music Draft')).toBeInTheDocument())
      expect(screen.getByDisplayValue('synth')).toBeInTheDocument()
      expect(screen.getByText(/unsaved changes from the test drive are back/i)).toHaveAttribute('role', 'status')
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent('Discard unsaved changes?')
    })

    it('adds a new route to the end of the draft configuration', async () => {
      const { createSpy } = setup()
      const dryRunSpy = vi.spyOn(mock, 'startDryRun').mockResolvedValue({ run_id: 78, status: 'running' })

      renderAt('/routes/new')
      await waitFor(() => expect(screen.queryByText('Loading route...')).not.toBeInTheDocument())
      fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'Brand New' } })
      fireEvent.click(screen.getByRole('button', { name: /Add condition/i }))
      fireEvent.change(screen.getByLabelText(/Condition 1 value/i), { target: { value: 'x' } })
      fireEvent.click(screen.getByRole('button', { name: /Add playlist action/i }))
      fireEvent.change(await waitFor(() => screen.getByLabelText('Playlist')), { target: { value: 'PLambient' } })

      await startTestDrive()

      await waitFor(() => expect(screen.getByTestId('run-detail')).toBeInTheDocument())
      const draft = dryRunSpy.mock.calls[0][0]!
      expect(draft.routes.map((r) => r.name)).toEqual(['Music Discovery', 'Ambient', 'Brand New'])
      expect(draft.routes[2].evaluation_order).toBe(3)
      expect(createSpy).not.toHaveBeenCalled()
    })

    it('shows an error and keeps the edits when the test drive cannot start', async () => {
      setup()
      vi.spyOn(mock, 'startDryRun').mockRejectedValue(new Error('A haul is already in progress.'))

      renderAt(`/routes/${ROUTE_A}`)
      await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: 'Music Draft' } })

      await startTestDrive()

      expect(await screen.findByRole('alert')).toHaveTextContent(/did not start: A haul is already in progress\./)
      expect(screen.getByDisplayValue('Music Draft')).toBeInTheDocument()
      expect(screen.queryByTestId('run-detail')).not.toBeInTheDocument()
    })

    it('does not start a test drive from an invalid sheet', async () => {
      setup()
      const dryRunSpy = vi.spyOn(mock, 'startDryRun')

      renderAt(`/routes/${ROUTE_A}`)
      await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText(/Truck name/i), { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: 'Test drive this sheet' }))

      expect(await screen.findByText('Truck name is required')).toBeInTheDocument()
      expect(dryRunSpy).not.toHaveBeenCalled()
    })
  })

  it('shows the sheet sections, switches and the route order strip with this route highlighted', async () => {
    vi.spyOn(mock, 'listRoutes').mockResolvedValue([
      routeFixture({ id: ROUTE_A, name: 'Music Discovery', evaluation_order: 1 }),
      routeFixture({ id: ROUTE_B, name: 'Ambient', evaluation_order: 2, is_enabled: false }),
    ])
    vi.spyOn(mock, 'getRoute').mockResolvedValue(routeFixture())

    renderAt(`/routes/${ROUTE_A}`)
    await waitFor(() => expect(screen.getByDisplayValue('Music Discovery')).toBeInTheDocument())

    expect(screen.getByRole('heading', { name: 'Add a video when ALL of these are true' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: "Never add (this route's no-entry list)" })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Deliver to' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'On the road' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('switch', { name: 'Last stop' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: 'Save sheet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete this route…' })).toBeInTheDocument()

    expect(screen.getByRole('group', { name: 'Condition composition' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Any may be true/ }))
    expect(screen.getByRole('heading', { name: 'Add a video when ANY of these are true' })).toBeInTheDocument()

    const strip = screen.getByRole('navigation', { name: 'Route order' })
    const chips = within(strip).getAllByRole('link')
    expect(chips.map((c) => c.textContent)).toEqual(['01 · Music Discovery (11111111)', '02 · Ambient (aaaabbbb) · Parked'])
    expect(chips[0]).toHaveAttribute('aria-current', 'page')
    expect(chips[1]).not.toHaveAttribute('aria-current')
  })
})
