import { beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ErrorsView } from './ErrorsView'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import * as queueApi from '../api/queue'
import type { ErrorEntry } from '../types'

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>
  )
}

describe('ErrorsView', () => {
  beforeEach(() => mock.resetMockDeferred())

  it('renders the server queue contract and sends the returned id to retry and remove', async () => {
    const entry = {
      id: 427,
      video_id: 12,
      external_video_id: 'yt-safe-id',
      run_id: 9,
      error_category: 'api_error' as const,
      error_message: 'diag:v1 phase=action_execution operation=execute_action code=provider_error status=403 reason=quotaExceeded',
      status: 'active' as const,
      created_at: '2026-10-01T00:00:00Z',
      retry_count: 0,
    }
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([entry])
    const retry = vi.spyOn(queueApi, 'retryError').mockResolvedValue(entry)
    const dismiss = vi.spyOn(queueApi, 'dismissError').mockResolvedValue(entry)

    renderWithProviders(<ErrorsView />)
    const row = await waitFor(() => screen.getByText('yt-safe-id').closest('tr'))
    expect(within(row!).getByText('YouTube API error')).toBeInTheDocument()
    expect(within(row!).getByText("YouTube's API quota was used up.")).toBeInTheDocument()
    fireEvent.click(within(row!).getByRole('button', { name: /^Retry / }))
    await waitFor(() => expect(retry).toHaveBeenCalledWith(427))

    // Reload the same real-shaped row to exercise the independent dismiss action.
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([entry])
    renderWithProviders(<ErrorsView />)
    const secondRow = await waitFor(() => screen.getByText('yt-safe-id').closest('tr'))
    fireEvent.click(within(secondRow!).getByRole('button', { name: 'Remove error: video yt-safe-id' }))
    await waitFor(() => expect(dismiss).toHaveBeenCalledWith(427))
  })

  // BR-048: a label after each list heading that shows titles, and Watch on YouTube per video.
  it('credits YouTube on Video errors and the deferred queue, and offers each video on YouTube', async () => {
    const entry = {
      id: 8, video_id: 12, external_video_id: 'yt-1', video_title: 'Late Night Jazz Mix', run_id: 9,
      error_category: 'api_error' as const, error_message: null, status: 'active' as const,
      created_at: '2026-10-01T00:00:00Z', retry_count: 0,
    }
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([entry])
    mock.resetMockDeferred([{
      id: 3, video_id: 13, external_video_id: 'yt-2', video_title: null, run_id: 1, deferral_reason: 'quota_exhausted',
      retry_after: '2026-09-09T06:00:00Z', status: 'pending', created_at: '2026-09-08T06:05:00Z', retry_count: 0,
    }, {
      id: 4, video_id: 14, external_video_id: 'yt-3', video_title: 'Pop Hit', run_id: 1, deferral_reason: 'quota_exhausted',
      retry_after: '2026-09-09T06:00:00Z', status: 'pending', created_at: '2026-09-08T06:05:00Z', retry_count: 0,
    }] as never)
    renderWithProviders(<ErrorsView />)
    const row = (await screen.findByText('Late Night Jazz Mix')).closest('tr')!
    const heading = screen.getByRole('heading', { name: 'Video errors' })
    expect(heading.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'About the sources' }))
    expect(screen.getByRole('button', { name: 'About the sources' })).toHaveAccessibleDescription('Titles come from YouTube.')
    expect(within(row).getByRole('link', { name: 'Watch on YouTube: Late Night Jazz Mix (opens in a new tab)' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=yt-1')
    fireEvent.click(screen.getByRole('tab', { name: /Holding bay \(deferred\)/i }))
    const deferred = await screen.findByRole('heading', { name: 'Deferred queue' })
    expect(deferred.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'About the sources' }))
    expect(await screen.findByRole('link', { name: 'Watch on YouTube: video yt-2 (opens in a new tab)' }))
      .toHaveAttribute('target', '_blank')
  })

  it('has no source label on an empty error list', async () => {
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([])
    renderWithProviders(<ErrorsView />)
    expect(await screen.findByText('No video errors in the queue.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'About the sources' })).not.toBeInTheDocument()
  })

  it('renders errors and deferred queues with retry/dismiss actions', async () => {
    renderWithProviders(<ErrorsView />)

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Errors' })).toBeInTheDocument())

    // Default errors tab should show the mock error.
    await waitFor(() => expect(screen.getByText('Ambient Study Session')).toBeInTheDocument())
    expect(screen.getByText("YouTube no longer accepts YuHaul's saved access.")).toBeInTheDocument()
    expect(screen.queryByText(/diag:v1/, { selector: ':not(code)' })).toBeNull()

    const errorRow = screen.getByText('Ambient Study Session').closest('tr')
    expect(errorRow).not.toBeNull()
    expect(within(errorRow!).getByRole('button', { name: /Retry/i })).toBeInTheDocument()
    expect(within(errorRow!).getByRole('button', { name: /Remove/i })).toBeInTheDocument()

    // Switch to deferred tab.
    fireEvent.click(screen.getByRole('tab', { name: /Holding bay \(deferred\)/i }))
    await waitFor(() => expect(screen.getByText('Pop Hit 2026')).toBeInTheDocument())
    const deferredRow = screen.getByText('Pop Hit 2026').closest('tr')
    expect(within(deferredRow!).getByText('Quota exhausted')).toBeInTheDocument()
    expect(deferredRow).not.toBeNull()
    expect(within(deferredRow!).getByRole('button', { name: /Retry now/i })).toBeInTheDocument()
    expect(within(deferredRow!).getByRole('button', { name: 'Dismiss deferred item: Pop Hit 2026' })).toBeInTheDocument()
    expect(within(deferredRow!).queryByRole('button', { name: /Discard/i })).not.toBeInTheDocument()
  })

  it('labels handed-over deferred items and falls back to the video id for the dismiss name', async () => {
    const base = { video_id: 5, status: 'pending' as const, created_at: '2026-10-01T00:00:00Z', retry_count: 0 }
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([])
    mock.resetMockDeferred([
      { ...base, id: 1, video_title: 'Stopped One', run_id: 41, deferral_reason: 'stopped_by_user' },
      { ...base, id: 2, video_title: 'Discarded One', run_id: 42, deferral_reason: 'discarded_by_user' },
      { ...base, id: 3, run_id: 43, deferral_reason: 'stopped_by_user', deferred_reason_unavailable: true },
    ])
    renderWithProviders(<ErrorsView />)
    await waitFor(() => expect(screen.getByRole('tab', { name: /Holding bay \(deferred\)/i })).toBeEnabled())
    fireEvent.click(screen.getByRole('tab', { name: /Holding bay \(deferred\)/i }))

    const stopped = (await screen.findByText('Stopped One')).closest('tr')!
    expect(within(stopped).getByText('Waiting for the next haul. Haul 41 was stopped by user.')).toBeInTheDocument()
    expect(within(stopped).getByText('Eligible for the next haul')).toBeInTheDocument()
    const discarded = screen.getByText('Discarded One').closest('tr')!
    expect(within(discarded).getByText('Waiting for the next haul. Haul 42 was discarded.')).toBeInTheDocument()
    expect(screen.getByText('Waiting for the next haul.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dismiss deferred item: video 5' })).toBeInTheDocument()
  })

  it('opens the Deferred tab from ?tab=deferred', async () => {
    vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([])
    mock.resetMockDeferred([
      { id: 1, video_id: 5, video_title: 'Waiting One', status: 'pending', created_at: '2026-10-01T00:00:00Z', retry_count: 0, run_id: 41, deferral_reason: 'stopped_by_user' },
    ])
    render(
      <MemoryRouter initialEntries={['/errors?tab=deferred']}>
        <ToastProvider><ErrorsView /></ToastProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Waiting One')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Holding bay \(deferred\)/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('warns that a handed-over item will not be retried and dismisses only after confirming', async () => {
    const show = HTMLDialogElement.prototype.showModal
    const close = HTMLDialogElement.prototype.close
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
    try {
      vi.spyOn(queueApi, 'listErrors').mockResolvedValueOnce([])
      mock.resetMockDeferred([
        { id: 7, video_id: 5, video_title: 'Handed One', status: 'pending', created_at: '2026-10-01T00:00:00Z', retry_count: 0, run_id: 41, deferral_reason: 'discarded_by_user' },
      ])
      const discard = vi.spyOn(queueApi, 'discardDeferred').mockResolvedValue(undefined as never)
      render(
        <MemoryRouter initialEntries={['/errors?tab=deferred']}>
          <ToastProvider><ErrorsView /></ToastProvider>
        </MemoryRouter>,
      )
      fireEvent.click(await screen.findByRole('button', { name: 'Dismiss deferred item: Handed One' }))
      const dialog = screen.getByRole('dialog', { name: 'Dismiss this deferred item?' })
      expect(dialog).toHaveTextContent('It will not be retried, but the historical record will be preserved.')
      expect(discard).not.toHaveBeenCalled()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }))
      await waitFor(() => expect(discard).toHaveBeenCalledWith(7))
    } finally {
      HTMLDialogElement.prototype.showModal = show
      HTMLDialogElement.prototype.close = close
    }
  })

  it('dismisses an error and removes it from the list', async () => {
    renderWithProviders(<ErrorsView />)

    await waitFor(() => expect(screen.getByText('Ambient Study Session')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Remove/i }))

    await waitFor(() => expect(screen.queryByText('Ambient Study Session')).not.toBeInTheDocument())
    expect(screen.getByText('No video errors in the queue.')).toBeInTheDocument()
  })

  it('shows an accessible fetch-error state when the queue fetch fails', async () => {
    vi.spyOn(mock, 'listErrors').mockRejectedValueOnce(new Error('Queue unavailable'))

    renderWithProviders(<ErrorsView />)

    const alert = await waitFor(() => screen.getByRole('alert'))
    expect(alert).toHaveTextContent('Failed to load queue. Check your connection and try again.')
    expect(alert).toHaveAttribute('aria-live', 'assertive')

    const retry = screen.getByRole('button', { name: /^Retry$/ })
    await waitFor(() => expect(retry).toHaveFocus())

    // The tab controls stay visible but disabled until a retry succeeds.
    expect(screen.getByRole('tab', { name: /^Errors$/ })).toBeDisabled()
    expect(screen.getByRole('tab', { name: /^Holding bay \(deferred\)$/ })).toBeDisabled()

    // A failed fetch never renders either empty state.
    expect(screen.queryByText(/No video errors in the queue/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/No deferred work/i)).not.toBeInTheDocument()
  })

  it('renders the empty states only when the fetch succeeds with empty lists', async () => {
    vi.spyOn(mock, 'listErrors').mockResolvedValueOnce([])
    mock.resetMockDeferred([])

    renderWithProviders(<ErrorsView />)

    await waitFor(() =>
      expect(screen.getByText('No video errors in the queue.')).toBeInTheDocument()
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Errors (0)')).toBeInTheDocument()
  })

  it('recovers to the queue lists after a successful retry', async () => {
    // The mock queue is mutated by earlier tests (dismiss marks an entry
    // inactive), so the retry result is supplied explicitly.
    const recoveredError: ErrorEntry = {
      id: 99,
      video_id: 99,
      video_title: 'Recovered Video',
      run_id: 1,
      error_category: 'runtime',
      error_message: 'boom',
      status: 'active',
      created_at: '2026-09-08T06:00:00Z',
      retry_count: 0,
    }
    vi.spyOn(mock, 'listErrors')
      .mockRejectedValueOnce(new Error('Queue unavailable'))
      .mockResolvedValueOnce([recoveredError])
    mock.resetMockDeferred([])

    renderWithProviders(<ErrorsView />)

    const retry = await waitFor(() => screen.getByRole('button', { name: /^Retry$/ }))
    fireEvent.click(retry)

    await waitFor(() => expect(screen.getByText('Recovered Video')).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /^Errors \(1\)$/ })).toBeEnabled()
  })

  it('stays in the fetch-error state and re-enables retry when retry also fails', async () => {
    vi.spyOn(mock, 'listErrors')
      .mockRejectedValueOnce(new Error('Queue unavailable'))
      .mockRejectedValueOnce(new Error('still down'))

    renderWithProviders(<ErrorsView />)

    const retry = await waitFor(() => screen.getByRole('button', { name: /^Retry$/ }))
    fireEvent.click(retry)

    await waitFor(() => expect(document.querySelector('.toast')).toHaveTextContent(/Retry failed. Please try again./i))
    // The error region persists (disambiguated from the error toast, which is also role=alert).
    expect(screen.getByText('Failed to load queue. Check your connection and try again.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Retry$/ })).toBeEnabled())
    expect(screen.queryByText(/No video errors in the queue/i)).not.toBeInTheDocument()
  })
})
