import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { render, screen, within, waitFor, fireEvent, act } from '@testing-library/react'
import { setYuPrefs } from '../yu/prefs'
import { SettingsView } from './SettingsView'
import { ToastProvider } from '../components/ToastProvider'
import * as mock from '../api/mock'
import { loadedList } from '../test/playlists'
import { ApiError } from '../api/core'
import type { CorpusImportPreview, CorpusImportStatus } from '../types'

const IMPORT_ID_KEY = 'yuhaul.corpus_import_id'

// Exact accepted null-state copy (design amendment: Settings corpus import
// recency display). Kept verbatim here so a copy regression fails the test.
const RECENCY_NULL_VALUE = 'Not recorded'
const RECENCY_NULL_HELPER =
  'No reliable import date is available. This can occur when the database predates import tracking. Run a successful import to establish a timestamp.'

const PREVIEW: CorpusImportPreview = {
  source_row_count: 12000,
  already_present_count: 847,
  sample_titles: ['Example title one', 'Example title two'],
}

const RUNNING_STATUS: CorpusImportStatus = {
  import_id: 'job-1',
  status: 'running',
  total: 12000,
  processed: 3200,
  inserted: 2980,
  skipped: 190,
  errors: 30,
  error_counts_by_reason: { row_read_failed: 30 },
  rate_per_second: 180,
  estimated_seconds_remaining: 49,
}

const CANCEL_REQUESTED_STATUS: CorpusImportStatus = {
  ...RUNNING_STATUS,
  status: 'cancel_requested',
}

const COMPLETED_STATUS: CorpusImportStatus = {
  import_id: 'job-1',
  status: 'completed',
  total: 12000,
  processed: 12000,
  inserted: 11153,
  skipped: 847,
  errors: 0,
  error_counts_by_reason: {},
  rate_per_second: 180,
  estimated_seconds_remaining: null,
  total_corpus_size: 12000,
}

function renderWithToast(ui: React.ReactElement) {
  // Settings links to Backtest and History, so it needs a router.
  return render(
    <MemoryRouter>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>,
  )
}

async function renderSettingsWithPicker() {
  const view = renderWithToast(<SettingsView />)
  await screen.findByLabelText('SQLite database file')
  return view
}

async function selectCorpusFile() {
  const input = document.querySelector('#corpus-import-file') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File(['sqlite'], 'corpus.db')] } })
  await screen.findByRole('button', { name: 'Start import' })
}

describe('SettingsView', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })

  // Decision by General (§7, §9.5): Settings has exactly one Yu, the page's
  // stage. The wardrobe drives it; nothing is saved.
  it('has one Yu: the wardrobe previews on the page stage and Back to today resets it', async () => {
    localStorage.clear()
    renderWithToast(<SettingsView />)
    await screen.findByLabelText('Preview outfit')
    const stages = screen.getAllByRole('region', { name: "Yu's summary" })
    expect(stages).toHaveLength(1)
    expect(document.querySelectorAll('.yu-stage')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /animation/ })).toHaveLength(1)
    const stage = stages[0]
    const label = within(stage).getByText(/^Yu/, { selector: 'p' }).textContent

    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'midsummer' } })
    fireEvent.change(screen.getByLabelText('Preview sky'), { target: { value: 'dusk' } })
    expect(stage.querySelector('svg.yu')).toHaveAttribute('data-outfit', 'midsummer')
    expect(stage.querySelector('.yu-scene')).toHaveAttribute('data-sky', 'dusk')
    expect(within(stage).getByText(/Preview only\. Nothing is saved\./)).toBeInTheDocument()
    expect(within(stage).queryByText(/This is how I look today\./)).toBeNull()
    // The mood label still reflects real state.
    expect(within(stage).getByText(/^Yu/, { selector: 'p' }).textContent).toBe(label)
    expect(localStorage.getItem('yuhaul.yu-looks')).toBeNull()

    fireEvent.click(within(stage).getByRole('button', { name: 'Back to today' }))
    expect(screen.getByLabelText('Preview outfit')).toHaveValue('today')
    expect(screen.getByLabelText('Preview sky')).toHaveValue('today')
    expect(within(stage).getByText(/This is how I look today\./)).toBeInTheDocument()
    expect(within(stage).queryByText(/Preview only/)).toBeNull()
    // The button that had focus is gone; focus lands on the wardrobe.
    expect(screen.getByLabelText('Preview outfit')).toHaveFocus()
  })

  // Owner decision 2026-12-11 (§7, §9.5): Yu works in the workshop on
  // Settings; the mirror appears only while a wardrobe preview is active.
  it('shows the wrench and toolbox, swaps to the mirror during a preview and back on Back to today', async () => {
    localStorage.clear()
    renderWithToast(<SettingsView />)
    await screen.findByLabelText('Preview outfit')
    const svg = () => screen.getByRole('region', { name: "Yu's summary" }).querySelector('svg.yu')!
    expect(svg()).toHaveAttribute('data-prop', 'workshop')
    expect(svg().querySelector('g[data-prop="workshop"]')).not.toBeNull()

    fireEvent.change(screen.getByLabelText('Preview sky'), { target: { value: 'night' } })
    expect(svg()).toHaveAttribute('data-prop', 'mirror')
    fireEvent.change(screen.getByLabelText('Preview sky'), { target: { value: 'today' } })
    expect(svg()).toHaveAttribute('data-prop', 'workshop')

    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'none' } })
    expect(svg()).toHaveAttribute('data-prop', 'mirror')
    fireEvent.click(screen.getByRole('button', { name: 'Back to today' }))
    expect(svg()).toHaveAttribute('data-prop', 'workshop')
  })

  it('leaving Settings drops the preview: coming back shows the toolbox', async () => {
    localStorage.clear()
    const first = renderWithToast(<SettingsView />)
    await screen.findByLabelText('Preview outfit')
    fireEvent.change(screen.getByLabelText('Preview outfit'), { target: { value: 'midsummer' } })
    expect(document.querySelector('svg.yu')).toHaveAttribute('data-prop', 'mirror')
    first.unmount()
    renderWithToast(<SettingsView />)
    await screen.findByLabelText('Preview outfit')
    expect(document.querySelector('svg.yu')).toHaveAttribute('data-prop', 'workshop')
  })

  it('offline Settings shows the toolbox', async () => {
    vi.spyOn(mock, 'getSettings').mockRejectedValueOnce(new Error('down'))
    renderWithToast(<SettingsView />)
    await screen.findByText('Error loading settings')
    const svg = screen.getByRole('region', { name: "Yu's summary" }).querySelector('svg.yu')!
    expect(svg).toHaveAttribute('data-mood', 'offline')
    expect(svg).toHaveAttribute('data-prop', 'workshop')
  })

  it('explains historical-corpus duplicate matching without implying video ID self-matches', async () => {
    renderWithToast(<SettingsView />)

    expect(await screen.findByText('Only different videos in the historical corpus can be duplicate matches. Exact title matches do not depend on this threshold; fuzzy title matches use it. A video never matches itself by video ID.')).toBeInTheDocument()
    expect(screen.getByRole('slider', { name: /Similarity threshold/ })).toBeInTheDocument()
  })

  it('explains fixed continuation immediately after matching guidance without adding a handling control', async () => {
    const save = vi.spyOn(mock, 'setDuplicateThreshold')
    renderWithToast(<SettingsView />)
    const explanation = await screen.findByText('Duplicate matches do not stop routing. Videos continue through eligible routes and playlist actions; exclusions, route conditions and order, final-route rules, quota and failure handling, and completed-action checks still apply.')
    expect(explanation.previousElementSibling).toHaveTextContent('A video never matches itself by video ID.')
    const card = explanation.closest('.card')!
    expect(card.querySelectorAll('input, select, button')).toHaveLength(1)
    expect(explanation).not.toHaveAttribute('tabindex')
    expect(explanation).not.toHaveAttribute('role')
    const threshold = screen.getByRole('slider', { name: /Similarity threshold/ })
    fireEvent.change(threshold, { target: { value: '0.75' } })
    fireEvent.blur(threshold)
    await waitFor(() => expect(save).toHaveBeenCalledWith(0.75))
  })

  it('shows connect button when account is not connected', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: false,
      account_email: undefined,
    })

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Connect YouTube account/i })).toBeInTheDocument())
  })

  it('keeps the account connected while access renewal is available', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: true,
      authorization_state: 'renewal_available',
      authorization_reason: null,
      account_email: 'user@example.com',
    })

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Disconnect account/i })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Connect YouTube account/i })).not.toBeInTheDocument()
  })

  it('shows the account email when one is returned', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: true,
      account_email: 'user@example.com',
    })

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByText('Connected as user@example.com')).toBeInTheDocument())
  })

  it('shows plain "Connected" without an "as" clause when no email is returned', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: true,
      authorization_state: 'usable',
      authorization_reason: null,
    })

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByText('Connected')).toBeInTheDocument())
    expect(screen.queryByText(/Connected as/)).not.toBeInTheDocument()
  })

  // Decision by General (§7, §9.5): on phones the page's own bubble wins.
  // During a wardrobe preview that is the preview notice; the account problem
  // is the mood lead (shown first on desktop, hidden on phones) and is reached
  // through the mood-label link. jsdom applies no CSS, so the split is
  // asserted through the classes the stylesheet keys on.
  it('on phones a wardrobe preview wins over the account bubble; the label links to Reconnect', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *', quota_limit: 10000, duplicate_threshold: 0.5, duplicate_behavior: 'skip',
      account_connected: false, authorization_state: 'reconnect_required', authorization_reason: 'refresh_rejected',
    })
    renderWithToast(<SettingsView />)
    fireEvent.change(await screen.findByLabelText('Preview sky'), { target: { value: 'dusk' } })
    const stage = screen.getByRole('region', { name: "Yu's summary" })
    const account = within(stage).getByText(/Can you reconnect me\?/).closest('.ui-bubble')!
    const preview = within(stage).getByText(/Preview only\. Nothing is saved\./).closest('.ui-bubble')!
    expect(account).toHaveClass('yu-stage__lead')
    expect(preview).not.toHaveClass('yu-stage__lead')
    expect(stage.querySelector('.yu-stage__bubbles')).toHaveClass('yu-stage__bubbles--paged')
    // Desktop order: the account problem first.
    expect(account.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const link = within(stage).getByRole('link', { name: 'Yu · needs you (Reconnect)' })
    expect(link).toHaveAttribute('href', '/settings#youtube-account')
    expect(link).toHaveClass('yu-stage__label--phone')
    expect(within(preview).getByRole('button', { name: 'Back to today' })).toBeInTheDocument()
  })

  it('asks for a reconnect only when authorization_state is reconnect_required', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: false,
      authorization_state: 'reconnect_required',
      authorization_reason: 'refresh_rejected',
    })

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByText(/Reconnect your account/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Connect YouTube account/i })).toBeInTheDocument()
  })

  it('shows success toast and refreshes status when auth=connected query param is present', async () => {
    window.history.replaceState({}, '', '/settings?auth=connected')

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(document.querySelector('.toast')).toHaveTextContent(/YouTube account connected/i))

    // Query parameter should be stripped.
    expect(window.location.search).toBe('')
  })

  it('shows error state when settings fetch fails', async () => {
    vi.spyOn(mock, 'getSettings').mockRejectedValueOnce(new Error('Server error'))

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByText(/Server error/i)).toBeInTheDocument())

    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
  })

  it('initiates OAuth flow when connect button is clicked', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValueOnce({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'skip',
      account_connected: false,
      account_email: undefined,
    })

    const assignMock = vi.fn()
    const originalLocation = window.location
    // @ts-expect-error jsdom location is not configurable; replace for the test.
    delete window.location
    window.location = { ...originalLocation, assign: assignMock } as unknown as Location

    renderWithToast(<SettingsView />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Connect YouTube account/i })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Connect YouTube account/i }))
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith('https://accounts.google.com/oauth/mock'))

    window.location = originalLocation
  })
})

describe('SettingsView historical corpus import', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('previews a selected SQLite file with truthful metadata and no date range', async () => {
    let resolvePreview!: (preview: CorpusImportPreview) => void
    vi.spyOn(mock, 'previewCorpusImport').mockReturnValue(
      new Promise<CorpusImportPreview>((resolve) => {
        resolvePreview = resolve
      }),
    )

    await renderSettingsWithPicker()
    const input = document.querySelector('#corpus-import-file') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['sqlite'], 'corpus.db')] } })

    // Loading state while the preview request is in flight.
    await screen.findByText('Reading preview…')

    await act(async () => {
      resolvePreview(PREVIEW)
    })

    expect(await screen.findByText(`${(12000).toLocaleString()} titles found in source database.`)).toBeInTheDocument()
    expect(
      screen.getByText(`${(847).toLocaleString()} video identifiers already exist in corpus (will be skipped).`),
    ).toBeInTheDocument()
    expect(screen.getByText('First 2 sample titles shown for confirmation:')).toBeInTheDocument()
    expect(screen.getByText('Example title one')).toBeInTheDocument()
    expect(screen.getByText('Example title two')).toBeInTheDocument()

    // Honest preview: no date range, no Export, no CSV/JSON, no append-mode choice.
    expect(screen.queryByText(/date range/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull()
    expect(screen.queryByText(/csv|json/i)).toBeNull()
    // Scoped to the Data section: "Yu & looks" has its own radio groups.
    const dataSection = screen.getByRole('heading', { name: 'Data' }).closest('.card') as HTMLElement
    expect(within(dataSection).queryByRole('radio')).toBeNull()
    expect(screen.getByRole('button', { name: 'Start import' })).toBeInTheDocument()
  })

  it('starts the append import, shows progress with rate and ETA, and says leaving does not cancel', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus').mockResolvedValue(RUNNING_STATUS)

    await renderSettingsWithPicker()
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))

    expect(await screen.findByText('Importing…')).toBeInTheDocument()
    const progress = screen.getByRole('progressbar')
    expect(progress).toHaveAttribute('max', '12000')
    expect(progress).toHaveAttribute('value', '3200')
    expect(
      screen.getByText('Importing: 3,200 of 12,000 titles (27%) — ~180 titles/sec — estimated 49 seconds remaining'),
    ).toBeInTheDocument()
    expect(screen.getByText('2,980 inserted · 190 already present · 30 failed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel import' })).toBeInTheDocument()
    expect(screen.getByText(/Leaving Settings does not cancel the import/)).toBeInTheDocument()
    expect(sessionStorage.getItem(IMPORT_ID_KEY)).toBe('job-1')
  })

  it('polls to completion and shows the reconciled summary with the actual destination total', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus')
      .mockResolvedValueOnce(RUNNING_STATUS) // immediate read after acceptance
      .mockResolvedValue(COMPLETED_STATUS) // subsequent polls

    await renderSettingsWithPicker()
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))
    expect(await screen.findByText('Importing…')).toBeInTheDocument()

    expect(await screen.findByText('Import complete', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByText('11,153 newly inserted, 847 already present, 0 failed.')).toBeInTheDocument()
    expect(screen.getByText('Total corpus: 12,000 titles (actual destination row count after import)')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('button', { name: 'Import another file' })).toBeInTheDocument()

    // SC-004 completion toast (rendered in the visible and sr-only regions).
    await waitFor(() =>
      expect(document.querySelector('.toast')).toHaveTextContent(
        'Imported 11,153 new historical titles (847 already present, 0 errors). Total corpus: 12,000 titles.',
      ),
    )
  })

  it('requests explicit cancellation and shows the pending cancel state', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus')
      .mockResolvedValueOnce(RUNNING_STATUS)
      .mockResolvedValue(CANCEL_REQUESTED_STATUS)
    vi.spyOn(mock, 'cancelCorpusImport').mockResolvedValue(CANCEL_REQUESTED_STATUS)

    await renderSettingsWithPicker()
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))
    expect(await screen.findByText('Importing…')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }))

    expect(await screen.findByText(/Cancelling — stopping at the next committed chunk/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancelling…' })).toBeDisabled()
    expect(mock.cancelCorpusImport).toHaveBeenCalledWith('job-1')
    expect(screen.getByText(/Leaving Settings does not cancel the import/)).toBeInTheDocument()
  })

  it('recovers an in-process import after navigation or reload', async () => {
    sessionStorage.setItem(IMPORT_ID_KEY, 'job-1')
    vi.spyOn(mock, 'getLatestCorpusImport').mockResolvedValue(RUNNING_STATUS)

    renderWithToast(<SettingsView />)

    expect(await screen.findByText('Importing…')).toBeInTheDocument()
    expect(mock.getLatestCorpusImport).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel import' })).toBeInTheDocument()
    expect(screen.getByText(/Leaving Settings does not cancel the import/)).toBeInTheDocument()
    expect(sessionStorage.getItem(IMPORT_ID_KEY)).toBe('job-1')
  })

  it('shows a neutral ready state with no fabricated summary when the stored job was lost to a restart', async () => {
    sessionStorage.setItem(IMPORT_ID_KEY, 'job-1')
    vi.spyOn(mock, 'getLatestCorpusImport').mockResolvedValue(null)
    vi.spyOn(mock, 'getCorpusImportStatus').mockResolvedValue(undefined) // 404: unknown id

    renderWithToast(<SettingsView />)

    expect(await screen.findByText(/Import status is unavailable because the server restarted/)).toBeInTheDocument()
    expect(screen.getByLabelText('SQLite database file')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByText(/Total corpus/)).toBeNull()
    expect(screen.queryByText('Import complete')).toBeNull()
    expect(sessionStorage.getItem(IMPORT_ID_KEY)).toBeNull()
  })

  it('surfaces an invalid-schema preview error without offering success', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockRejectedValue(
      new ApiError(400, 'Expected SQLite database with exactly one table containing video_id and title columns.'),
    )

    await renderSettingsWithPicker()
    const input = document.querySelector('#corpus-import-file') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['sqlite'], 'corpus.db')] } })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Expected SQLite database with exactly one table containing video_id and title columns.')
    expect(screen.queryByRole('button', { name: 'Start import' })).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    // The file stays selected so the upload can be retried under append semantics.
    expect(screen.getByRole('button', { name: 'Retry preview' })).toBeInTheDocument()
  })

  it('surfaces a rejected start and keeps the preview available for retry', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockRejectedValue(new ApiError(409, 'an import is already active'))

    await renderSettingsWithPicker()
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('an import is already active')
    expect(screen.getByRole('button', { name: 'Start import' })).toBeInTheDocument()
    expect(screen.getByText(`${(12000).toLocaleString()} titles found in source database.`)).toBeInTheDocument()
    expect(sessionStorage.getItem(IMPORT_ID_KEY)).toBeNull()
  })

  it('reports a status read failure with Retry and recovers', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus')
      .mockResolvedValueOnce(RUNNING_STATUS) // immediate read after acceptance
      .mockRejectedValueOnce(new Error('network down')) // first poll fails
      .mockResolvedValue(COMPLETED_STATUS) // after Retry

    await renderSettingsWithPicker()
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))
    expect(await screen.findByText('Importing…')).toBeInTheDocument()

    const alert = await screen.findByRole('alert', {}, { timeout: 4000 })
    expect(alert).toHaveTextContent('Could not read import status: network down')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Import complete')).toBeInTheDocument()
  })
})

describe('SettingsView retention playlists', () => {
  const RETENTION_FIXTURE = {
    id: 1,
    playlist_id: 'PLrotation',
    playlist_name: 'Rotation',
    designated_at: '2026-08-01T10:00:00Z',
    is_active: true,
  }

  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('offers the user\'s playlists in a dropdown and persists the selected ID and name', async () => {
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([])
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([
      { playlist_id: 'PLmusic', playlist_name: 'Music Discovery' },
      { playlist_id: 'PLambient', playlist_name: 'Ambient' },
    ]))
    const create = vi.spyOn(mock, 'createRetentionPlaylist').mockResolvedValue({
      ...RETENTION_FIXTURE,
      playlist_id: 'PLambient',
      playlist_name: 'Ambient',
    })

    renderWithToast(<SettingsView />)

    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    await waitFor(() => expect(select).toBeEnabled())
    expect(screen.getByRole('option', { name: 'Music Discovery' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Ambient' })).toBeInTheDocument()
    // No free-text playlist ID/name entry remains.
    expect(screen.queryByPlaceholderText('Playlist ID')).toBeNull()
    expect(screen.queryByPlaceholderText('Playlist name')).toBeNull()

    fireEvent.change(select, { target: { value: 'PLambient' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(create).toHaveBeenCalledWith({ playlist_id: 'PLambient', playlist_name: 'Ambient' }))
    // The designation is persisted from the fetched playlist, not typed input.
    expect(await screen.findByText('Ambient (PLambient)')).toBeInTheDocument()
    // Selection resets so the same playlist cannot be double-added silently.
    expect(select).toHaveValue('')
  })

  it('shows a reading state with the selector disabled', async () => {
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([])
    let resolveList!: (value: ReturnType<typeof loadedList>) => void
    vi.spyOn(mock, 'getSavedPlaylists').mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve
      }),
    )

    renderWithToast(<SettingsView />)

    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    expect(select).toBeDisabled()
    expect(select).toHaveValue('')
    expect(screen.getByRole('option', { name: 'Loading playlists…' })).toBeInTheDocument()

    await act(async () => {
      resolveList(loadedList([{ playlist_id: 'PLmusic', playlist_name: 'Music Discovery' }]))
    })
    await waitFor(() => expect(select).toBeEnabled())
    expect(screen.getByRole('option', { name: 'Select a playlist' }).selected).toBe(true)
  })

  it('surfaces a failed read of the saved list with a Try again that recovers', async () => {
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([])
    vi.spyOn(mock, 'getSavedPlaylists')
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValue(loadedList([{ playlist_id: 'PLmusic', playlist_name: 'Music Discovery' }]))

    renderWithToast(<SettingsView />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load your saved playlist list.")

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    await waitFor(() => expect(select).toBeEnabled())
    expect(screen.getByRole('option', { name: 'Music Discovery' })).toBeInTheDocument()
  })

  it('shows a connect hint and reads no list when the account is not connected', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValue({
      schedule: '0 6 * * *',
      quota_limit: 10000,
      duplicate_threshold: 0.5,
      duplicate_behavior: 'continue',
      account_connected: false,
    })
    const read = vi.spyOn(mock, 'getSavedPlaylists')

    renderWithToast(<SettingsView />)

    expect(
      await screen.findByText('Connect your YouTube account to choose your playlists for retention.'),
    ).toBeInTheDocument()
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Add a retention playlist')).toBeNull()
  })

  it('excludes already-designated playlists from the dropdown', async () => {
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([RETENTION_FIXTURE])
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([
      { playlist_id: 'PLrotation', playlist_name: 'Rotation' },
      { playlist_id: 'PLambient', playlist_name: 'Ambient' },
    ]))

    renderWithToast(<SettingsView />)

    // The designated playlist stays listed for removal but is not re-offered.
    expect(await screen.findByText('Rotation (PLrotation)')).toBeInTheDocument()
    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    await waitFor(() => expect(select).toBeEnabled())
    expect(screen.queryByRole('option', { name: 'Rotation' })).toBeNull()
    expect(screen.getByRole('option', { name: 'Ambient' })).toBeInTheDocument()
  })

  it('keeps a saved designation that is missing from the fetched playlists visible and removable', async () => {
    // A retention playlist deleted on YouTube (or otherwise absent from
    // GET /api/playlists) must not vanish from the designated list.
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([
      { ...RETENTION_FIXTURE, playlist_id: 'PLgone', playlist_name: 'Deleted on YouTube' },
    ])
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([{ playlist_id: 'PLmusic', playlist_name: 'Music Discovery' }]))
    const remove = vi.spyOn(mock, 'deleteRetentionPlaylist').mockResolvedValue()

    renderWithToast(<SettingsView />)

    expect(await screen.findByText('Deleted on YouTube (PLgone)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1))
  })

  it('makes a removed designation selectable again', async () => {
    vi.spyOn(mock, 'listRetentionPlaylists').mockResolvedValue([RETENTION_FIXTURE])
    vi.spyOn(mock, 'getSavedPlaylists').mockResolvedValue(loadedList([{ playlist_id: 'PLrotation', playlist_name: 'Rotation' }]))
    vi.spyOn(mock, 'deleteRetentionPlaylist').mockResolvedValue()

    renderWithToast(<SettingsView />)

    const select = (await screen.findByLabelText('Add a retention playlist')) as HTMLSelectElement
    // Every listed playlist is already chosen: the picker says so and is disabled.
    await screen.findByRole('option', { name: 'All listed playlists are already retention playlists' })
    expect(select).toBeDisabled()
    expect(screen.queryByRole('option', { name: 'Rotation' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.queryByText('Rotation (PLrotation)')).toBeNull())
    expect(screen.getByRole('option', { name: 'Rotation' })).toBeInTheDocument()
  })
})

describe('SettingsView corpus import recency', () => {
  const ORIGINAL_TZ = process.env.TZ

  beforeAll(() => {
    // Pin the local timezone so the formatted value is deterministic and the
    // test genuinely distinguishes local-time rendering from a UTC passthrough.
    process.env.TZ = 'America/New_York'
  })

  afterAll(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ
    else process.env.TZ = ORIGINAL_TZ
  })

  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })

  afterEach(() => {
    setYuPrefs({ timeFormat: 'default' })
    vi.restoreAllMocks()
  })

  it('shows the durable import timestamp in the local timezone, not a substituted date', async () => {
    vi.spyOn(mock, 'getCorpusImportMetadata').mockResolvedValue({
      last_successful_corpus_import_at: '2026-10-24T12:34:56Z',
    })

    renderWithToast(<SettingsView />)

    // 12:34:56Z is 08:34 in America/New_York (EDT, UTC-4) on that date.
    expect(await screen.findByText('October 24, 2026 at 8:34 AM')).toBeInTheDocument()
    expect(screen.getByText('Last corpus import')).toBeInTheDocument()
    expect(screen.queryByText(RECENCY_NULL_VALUE)).toBeNull()
    expect(screen.queryByText(/No reliable import date is available/)).toBeNull()
    expect(screen.queryByText(/12:34/)).toBeNull()
    act(() => fireEvent.click(screen.getByRole('radio', { name: '24-hour' })))
    expect(screen.getByText('October 24, 2026 at 08:34')).toBeInTheDocument()
  })

  it('shows the accepted null-state copy, associated and not error-styled, when no timestamp is recorded', async () => {
    vi.spyOn(mock, 'getCorpusImportMetadata').mockResolvedValue({ last_successful_corpus_import_at: null })

    renderWithToast(<SettingsView />)

    const value = await screen.findByText(RECENCY_NULL_VALUE)
    expect(value).toBeInTheDocument()
    // Label/value/helper association for screen readers.
    expect(screen.getByText('Last corpus import')).toBeInTheDocument()
    expect(value).toHaveAttribute('aria-labelledby', 'corpus-recency-label')
    expect(value).toHaveAttribute('aria-describedby', 'corpus-recency-help')
    expect(screen.getByText(RECENCY_NULL_HELPER)).toBeInTheDocument()
    // Informational, not an error state, and it does not claim the corpus was
    // never imported.
    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(value.closest('.card') as HTMLElement).queryByText(/never imported|no imports|empty/i)).toBeNull()
  })

  it('shows an explicit fetch error distinct from the recorded-null state, with retry', async () => {
    vi.spyOn(mock, 'getCorpusImportMetadata')
      .mockRejectedValueOnce(new ApiError(500, 'failed to read corpus import metadata'))
      .mockResolvedValue({ last_successful_corpus_import_at: null })

    renderWithToast(<SettingsView />)

    expect(await screen.findByText('unavailable')).toBeInTheDocument()
    expect(screen.getByText('Could not read the last import date: failed to read corpus import metadata')).toBeInTheDocument()
    // The fetch failure must not masquerade as a recorded null.
    expect(screen.queryByText(RECENCY_NULL_VALUE)).toBeNull()
    expect(screen.queryByText(RECENCY_NULL_HELPER)).toBeNull()
    // The rest of Settings stays usable.
    expect(screen.getByLabelText('SQLite database file')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(RECENCY_NULL_VALUE)).toBeInTheDocument()
    expect(screen.queryByText('unavailable')).toBeNull()
  })

  it.each(['polled', 'immediate', 'all-skipped'] as const)(
    'refreshes the displayed recency after successful import completion (%s)',
    async (completion) => {
      vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
      vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
      vi.spyOn(mock, 'getCorpusImportStatus')
        .mockResolvedValueOnce(completion === 'polled' ? RUNNING_STATUS : {
          ...COMPLETED_STATUS,
          inserted: completion === 'all-skipped' ? 0 : COMPLETED_STATUS.inserted,
          skipped: completion === 'all-skipped' ? COMPLETED_STATUS.total : COMPLETED_STATUS.skipped,
        })
        .mockResolvedValue(COMPLETED_STATUS)
      vi.spyOn(mock, 'getCorpusImportMetadata')
        .mockResolvedValueOnce({ last_successful_corpus_import_at: null })
        .mockResolvedValue({ last_successful_corpus_import_at: '2026-10-24T12:34:56Z' })

      await renderSettingsWithPicker()
      expect(await screen.findByText(RECENCY_NULL_VALUE)).toBeInTheDocument()

      await selectCorpusFile()
      fireEvent.click(screen.getByRole('button', { name: 'Start import' }))
      expect(await screen.findByText('Import complete', {}, { timeout: 4000 })).toBeInTheDocument()

      // The recency display advances from the durable marker without a reload.
      expect(await screen.findByText('October 24, 2026 at 8:34 AM')).toBeInTheDocument()
      expect(screen.queryByText(RECENCY_NULL_VALUE)).toBeNull()
      expect(mock.getCorpusImportMetadata).toHaveBeenCalledTimes(2)
    },
  )

  it('surfaces a metadata refresh failure after immediate completion and retries without losing the result', async () => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus').mockResolvedValue(COMPLETED_STATUS)
    vi.spyOn(mock, 'getCorpusImportMetadata')
      .mockResolvedValueOnce({ last_successful_corpus_import_at: null })
      .mockRejectedValueOnce(new Error('metadata unavailable'))
      .mockResolvedValue({ last_successful_corpus_import_at: null })

    await renderSettingsWithPicker()
    await screen.findByText(RECENCY_NULL_VALUE)
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))

    expect(await screen.findByText('Import complete')).toBeInTheDocument()
    expect(await screen.findByText('unavailable')).toBeInTheDocument()
    expect(screen.getByText('Could not read the last import date: metadata unavailable')).toBeInTheDocument()
    expect(screen.queryByText(RECENCY_NULL_VALUE)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(RECENCY_NULL_VALUE)).toBeInTheDocument()
    expect(screen.getByText('Import complete')).toBeInTheDocument()
    expect(mock.getCorpusImportMetadata).toHaveBeenCalledTimes(3)
  })

  it.each(['cancelled', 'failed'] as const)('does not refresh recency for a %s import', async (status) => {
    vi.spyOn(mock, 'previewCorpusImport').mockResolvedValue(PREVIEW)
    vi.spyOn(mock, 'startCorpusImport').mockResolvedValue({ import_id: 'job-1', status: 'queued' })
    vi.spyOn(mock, 'getCorpusImportStatus').mockResolvedValue({ ...RUNNING_STATUS, status })
    vi.spyOn(mock, 'getCorpusImportMetadata').mockResolvedValue({ last_successful_corpus_import_at: null })

    await renderSettingsWithPicker()
    await screen.findByText(RECENCY_NULL_VALUE)
    await selectCorpusFile()
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }))

    expect(await screen.findByText(status === 'cancelled' ? 'Import cancelled' : 'Import failed')).toBeInTheDocument()
    expect(screen.getByText(RECENCY_NULL_VALUE)).toBeInTheDocument()
    expect(mock.getCorpusImportMetadata).toHaveBeenCalledTimes(1)
  })
})

// BR-002 AC12: the Discovery card saves the initial upload lookback by itself,
// shows only server-returned values, and never lets another field carry a draft.
describe('SettingsView initial upload lookback', () => {
  const BASE = {
    schedule: '0 6 * * *',
    initial_upload_lookback: '1 year' as string | null | undefined,
    quota_limit: 10000,
    duplicate_threshold: 0.5,
    duplicate_behavior: 'continue',
    account_connected: false,
  }

  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function renderCard(settings = BASE) {
    vi.spyOn(mock, 'getSettings').mockResolvedValue({ ...settings } as never)
    renderWithToast(<SettingsView />)
    return (await screen.findByLabelText('Initial upload lookback')) as HTMLInputElement
  }

  const saveButton = () => screen.getByRole('button', { name: /^Sav(e lookback|ing…)$/ })

  it('shows the effective value, the guidance and a disabled Save until the text changes', async () => {
    const input = await renderCard()
    expect(input).toHaveValue('1 year')
    expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Discovery' })).toBeInTheDocument()
    expect(screen.getByText('Whole years, days and hours, joined by “and”. Examples: 1 year, 30 days and 24 hours. The default is 1 year.')).toBeInTheDocument()
    expect(screen.getByText(/Used when YuHaul scans a channel that has no saved scan point\./)).toBeInTheDocument()
    expect(screen.getByText(/An upload YouTube returns without a publication date is not imported/)).toBeInTheDocument()
    // The lookback-only release saves no first-use window, so the card must
    // disclose the moving window and must not promise a kept one.
    expect(screen.getByText(/saves no scan point, so the next scan of that channel counts back again from its own start/)).toBeInTheDocument()
    expect(screen.getByText(/counts back again from its own start, using the lookback saved then\. Uploads published between the earlier window's start and the new start, and not yet imported, can then be missed\./)).toBeInTheDocument()
    expect(screen.queryByText(/keeps the window it started with/)).not.toBeInTheDocument()
    expect(screen.getByText(/Saving does not start a scan or change any saved scan point\./)).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-describedby', 'initial-upload-lookback-hint')
    expect(saveButton()).toBeDisabled()

    fireEvent.change(input, { target: { value: '2 days' } })
    expect(saveButton()).toBeEnabled()
    fireEvent.change(input, { target: { value: '1 year' } })
    expect(saveButton()).toBeDisabled()
  })

  it('saves only the lookback, shows the server value, announces it as status and keeps focus in the field', async () => {
    const save = vi.spyOn(mock, 'setInitialUploadLookback').mockResolvedValue({ initial_upload_lookback: '30 days and 24 hours' })
    const update = vi.spyOn(mock, 'updateSettings')
    const input = await renderCard()
    fireEvent.change(input, { target: { value: '  30 DAYS and 24 hours ' } })
    fireEvent.click(saveButton())

    await waitFor(() => expect(document.getElementById('initial-upload-lookback-status')).toHaveTextContent('Saved: 30 days and 24 hours.'))
    expect(save).toHaveBeenCalledWith('  30 DAYS and 24 hours ')
    expect(update).not.toHaveBeenCalled()
    expect(input).toHaveValue('30 days and 24 hours')
    expect(screen.getByText('Saved lookback: 30 days and 24 hours')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    expect(input).toHaveFocus()
    expect(screen.queryByText('Settings saved')).toBeNull()
  })

  it('shows Saving… and a read-only field while the save is in flight, and Enter saves', async () => {
    let finish!: (v: { initial_upload_lookback: string }) => void
    const save = vi.spyOn(mock, 'setInitialUploadLookback').mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const input = await renderCard()
    fireEvent.change(input, { target: { value: '3 days' } })
    fireEvent.submit(input.closest('form')!)

    await waitFor(() => expect(saveButton()).toHaveTextContent('Saving…'))
    expect(saveButton()).toBeDisabled()
    expect(input).toHaveAttribute('readonly')
    expect(input.closest('form')).toHaveAttribute('aria-busy', 'true')
    fireEvent.submit(input.closest('form')!)
    expect(save).toHaveBeenCalledTimes(1)

    finish({ initial_upload_lookback: '3 days' })
    await waitFor(() => expect(screen.getByText('Saved lookback: 3 days')).toBeInTheDocument())
    expect(input).not.toHaveAttribute('readonly')
  })

  it.each([
    ['blank', 'Enter a duration, such as 1 year or 30 days and 24 hours.'],
    ['not_positive', 'Use a whole number greater than zero.'],
    ['fractional', 'Use whole numbers, such as 2 days, not 1.5 days.'],
    ['unsupported', 'Use years, days or hours, such as 1 year or 30 days and 24 hours.'],
    ['repeated_unit', 'Use each unit once, such as 1 year and 2 days.'],
    ['unrepresentable', 'That duration is too long to use. Enter a shorter one.'],
    ['a_future_code', 'Use years, days or hours, such as 1 year or 30 days and 24 hours.'],
  ])('rejection %s keeps the typed text, the saved value, and moves focus to the field', async (reason, sentence) => {
    vi.spyOn(mock, 'setInitialUploadLookback').mockRejectedValue(new ApiError(400, 'server prose that is not shown', { reason }))
    const input = await renderCard()
    fireEvent.change(input, { target: { value: '1.5 years' } })
    fireEvent.click(saveButton())

    const message = await screen.findByText(`Not saved. ${sentence} The saved lookback is still 1 year.`)
    expect(message).toHaveClass('form-error')
    expect(screen.queryByText(/server prose/)).toBeNull()
    expect(input).toHaveValue('1.5 years')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.getAttribute('aria-describedby')).toBe('initial-upload-lookback-hint initial-upload-lookback-error')
    expect(message).toHaveAttribute('id', 'initial-upload-lookback-error')
    expect(input).toHaveFocus()
    expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()

    fireEvent.change(input, { target: { value: '1.5 years x' } })
    expect(screen.queryByText(/^Not saved\./)).toBeNull()
    expect(input).not.toHaveAttribute('aria-invalid')
  })

  it('treats a network or server failure as an unknown outcome and a retry of the same value is allowed', async () => {
    const save = vi.spyOn(mock, 'setInitialUploadLookback')
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ initial_upload_lookback: '2 days' })
    const input = await renderCard()
    fireEvent.change(input, { target: { value: '2 days' } })
    fireEvent.click(saveButton())

    expect(await screen.findByText('Could not confirm the save. The saved lookback may be 1 year or 2 days. Press Save lookback to try again, or reload Settings to check.')).toBeInTheDocument()
    expect(screen.queryByText(/nothing was saved/i)).toBeNull()
    expect(input).toHaveFocus()
    expect(input).toHaveValue('2 days')
    expect(saveButton()).toBeEnabled()

    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.getByText('Saved lookback: 2 days')).toBeInTheDocument())
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('does not send a lookback draft with another field save, and keeps the draft', async () => {
    const lookback = vi.spyOn(mock, 'setInitialUploadLookback')
    const update = vi.spyOn(mock, 'updateSettings').mockImplementation(async (s) => ({ ...BASE, ...s }) as never)
    const input = await renderCard()
    fireEvent.change(input, { target: { value: '9 years' } })

    const quota = screen.getByLabelText('Daily quota limit')
    fireEvent.change(quota, { target: { value: '9000' } })
    fireEvent.blur(quota)

    await waitFor(() => expect(update).toHaveBeenCalled())
    const sent = update.mock.calls[0][0] as Record<string, unknown>
    expect(sent).not.toHaveProperty('initial_upload_lookback')
    expect(JSON.stringify(sent)).not.toContain('9 years')
    expect(lookback).not.toHaveBeenCalled()
    await waitFor(() => expect(document.querySelector('.toast-region')).toHaveTextContent('Settings saved'))
    expect(input).toHaveValue('9 years')
    expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()
  })

  it('never guesses a value: an unreported lookback shows no field, an unreadable one can be repaired', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValue({ ...BASE, initial_upload_lookback: undefined } as never)
    const view = renderWithToast(<SettingsView />)
    expect(await screen.findByText('Saved lookback: unavailable. Reload Settings.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Initial upload lookback')).toBeNull()
    view.unmount()
    vi.restoreAllMocks()

    const save = vi.spyOn(mock, 'setInitialUploadLookback').mockResolvedValue({ initial_upload_lookback: '1 year' })
    const input = await renderCard({ ...BASE, initial_upload_lookback: null })
    expect(input).toHaveValue('')
    expect(screen.getByText('Saved lookback: unreadable. Save a new value to repair it.')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    fireEvent.change(input, { target: { value: '1 year' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument())
    expect(save).toHaveBeenCalledWith('1 year')
  })

  // The saved lookback belongs to the lookback card alone: a general Settings
  // save that was started earlier and answers later carries an older copy and
  // must not put it back.
  it('keeps a lookback saved while a general Settings save is still in flight', async () => {
    let answer!: (v: never) => void
    const update = vi.spyOn(mock, 'updateSettings').mockReturnValue(new Promise((resolve) => { answer = resolve as never }))
    vi.spyOn(mock, 'setInitialUploadLookback').mockResolvedValue({ initial_upload_lookback: '2 days' })
    const input = await renderCard()

    const quota = screen.getByLabelText('Daily quota limit')
    fireEvent.change(quota, { target: { value: '9000' } })
    fireEvent.blur(quota)
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))

    fireEvent.change(input, { target: { value: '2 days' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.getByText('Saved lookback: 2 days')).toBeInTheDocument())

    // The general save answers last, with the lookback it read before the save.
    await act(async () => {
      answer({ ...BASE, quota_limit: 9000, initial_upload_lookback: '1 year' } as never)
    })
    await waitFor(() => expect(document.querySelector('.toast-region')).toHaveTextContent('Settings saved'))
    expect(screen.getByLabelText('Daily quota limit')).toHaveValue(9000)
    expect(screen.getByText('Saved lookback: 2 days')).toBeInTheDocument()
    expect(input).toHaveValue('2 days')
    expect(saveButton()).toBeDisabled()
  })

  it('keeps a general Settings save that finished while the lookback save was still in flight', async () => {
    let finish!: (v: { initial_upload_lookback: string }) => void
    vi.spyOn(mock, 'setInitialUploadLookback').mockReturnValue(new Promise((resolve) => { finish = resolve }))
    vi.spyOn(mock, 'updateSettings').mockImplementation(async (s) => ({ ...BASE, ...s, initial_upload_lookback: '1 year' }) as never)
    const input = await renderCard()

    fireEvent.change(input, { target: { value: '2 days' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveButton()).toHaveTextContent('Saving…'))

    const quota = screen.getByLabelText('Daily quota limit')
    fireEvent.change(quota, { target: { value: '9000' } })
    fireEvent.blur(quota)
    await waitFor(() => expect(document.querySelector('.toast-region')).toHaveTextContent('Settings saved'))
    expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()

    await act(async () => {
      finish({ initial_upload_lookback: '2 days' })
    })
    expect(screen.getByText('Saved lookback: 2 days')).toBeInTheDocument()
    expect(screen.getByLabelText('Daily quota limit')).toHaveValue(9000)
  })

  it('does not let a general save response change or damage the lookback state', async () => {
    const update = vi.spyOn(mock, 'updateSettings')
    const input = await renderCard()
    const quota = screen.getByLabelText('Daily quota limit')
    let n = 0
    for (const reported of [null, '', undefined, 5] as unknown[]) {
      update.mockResolvedValueOnce({ ...BASE, initial_upload_lookback: reported } as never)
      fireEvent.change(quota, { target: { value: String(9000 + ++n) } })
      fireEvent.blur(quota)
      await waitFor(() => expect(update).toHaveBeenCalledTimes(n))
      await waitFor(() => expect(screen.getByLabelText('Daily quota limit')).toHaveValue(10000))
      expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()
      expect(input).toBeInTheDocument()
    }
  })

  // Only a missing value is "not reported". A damaged readback is the repair
  // state and is never shown as, or saved as, the 1 year default.
  it.each([
    ['null', null],
    ['an empty string', ''],
    ['blank text', '   '],
    ['a non-string', 5],
  ])('shows the repair state when the saved lookback is %s', async (_name, reported) => {
    const save = vi.spyOn(mock, 'setInitialUploadLookback').mockResolvedValue({ initial_upload_lookback: '1 year' })
    const input = await renderCard({ ...BASE, initial_upload_lookback: reported as never })
    expect(input).toHaveValue('')
    expect(screen.getByText('Saved lookback: unreadable. Save a new value to repair it.')).toBeInTheDocument()
    expect(screen.queryByText(/Saved lookback: 1 year/)).toBeNull()
    expect(saveButton()).toBeDisabled()
    fireEvent.submit(input.closest('form')!)
    expect(save).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '1 year' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument())
    expect(save).toHaveBeenCalledWith('1 year')
    expect(screen.queryByText(/unreadable/)).toBeNull()
  })

  it('shows the 1 year default as a value when the server reports it for an absent row', async () => {
    const input = await renderCard({ ...BASE, initial_upload_lookback: '1 year' })
    expect(input).toHaveValue('1 year')
    expect(screen.getByText('Saved lookback: 1 year')).toBeInTheDocument()
    expect(within(input.closest('.card') as HTMLElement).queryByText(/unreadable|unavailable/)).toBeNull()
  })
})

// Settings → Channel trend (BR-045 AC7; design "Settings → Channel trend").
describe('SettingsView channel trend', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
    sessionStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function renderTrend() {
    renderWithToast(<SettingsView />)
    const recent = (await screen.findByLabelText('Recent period')) as HTMLInputElement
    const earlier = screen.getByLabelText('Earlier period') as HTMLInputElement
    return { recent, earlier, save: screen.getByRole('button', { name: 'Save trend periods' }) }
  }

  it('shows the saved lengths with their explanation', async () => {
    const { recent, earlier } = await renderTrend()
    expect(screen.getByRole('heading', { name: 'Channel trend' })).toBeInTheDocument()
    expect(screen.getByText("Insights compares each channel's recent period with the period just before it.")).toBeInTheDocument()
    expect(recent).toHaveValue(30)
    expect(earlier).toHaveValue(90)
    expect(recent).toHaveAccessibleDescription(/YuHaul never changes these by itself\./)
  })

  it('saves only the two lengths and confirms with a toast', async () => {
    const update = vi.spyOn(mock, 'updateSettings')
    const { recent, earlier, save } = await renderTrend()
    fireEvent.change(recent, { target: { value: '14' } })
    fireEvent.change(earlier, { target: { value: '60' } })
    fireEvent.click(save)
    await waitFor(() => expect(update).toHaveBeenCalledWith({ channel_trend_recent_days: 14, channel_trend_earlier_days: 60 }))
    await waitFor(() => expect(document.querySelector('.toast-region')).toHaveTextContent('Trend periods saved.'))
  })

  it.each([
    ['Recent period', '0', 'Enter a whole number of days from 1 to 365.'],
    ['Recent period', '366', 'Enter a whole number of days from 1 to 365.'],
    ['Earlier period', '7.5', 'Enter a whole number of days from 1 to 730.'],
    ['Earlier period', '', 'Enter a whole number of days from 1 to 730.'],
  ])('refuses %s = %s inline and moves focus to the field', async (label, value, message) => {
    const update = vi.spyOn(mock, 'updateSettings')
    const { save } = await renderTrend()
    const field = screen.getByLabelText(label)
    fireEvent.change(field, { target: { value } })
    fireEvent.click(save)
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveFocus()
    expect(update).not.toHaveBeenCalled()
  })

  it('says nothing was changed when the save fails', async () => {
    vi.spyOn(mock, 'updateSettings').mockRejectedValueOnce(new Error('boom'))
    const { save } = await renderTrend()
    fireEvent.click(save)
    expect(await screen.findByText("Couldn't save the trend periods. Nothing was changed.")).toBeInTheDocument()
  })
})

// Settings → Schedule (admin design; BR-016 AC7.6, AC7.8).
describe('SettingsView schedule', () => {
  const BASE = {
    schedule: '0 6 * * *',
    initial_upload_lookback: '1 year',
    quota_limit: 10000,
    duplicate_threshold: 0.5,
    duplicate_behavior: 'continue',
    account_connected: true,
    authorization_state: 'authorized',
    schedule_status: { state: 'on', enabled: true, next_run_at: null, zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: 3600 } },
  }
  beforeEach(() => {
    window.history.replaceState({}, '', '/settings')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("never sends the schedule with another card's save", async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValue({ ...BASE } as never)
    const update = vi.spyOn(mock, 'updateSettings').mockImplementation(async (s) => ({ ...BASE, ...s }) as never)
    renderWithToast(<SettingsView />)
    const quota = await screen.findByLabelText('Daily quota limit')
    fireEvent.change(screen.getByLabelText('Cron expression'), { target: { value: '0 9 * * *' } })
    fireEvent.change(quota, { target: { value: '9000' } })
    fireEvent.blur(quota)
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    const sent = update.mock.calls[0][0] as Record<string, unknown>
    expect(sent).not.toHaveProperty('schedule')
    expect(sent).not.toHaveProperty('schedule_status')
    expect(sent).not.toHaveProperty('schedule_zone')
    expect(sent.quota_limit).toBe(9000)
    // The draft survives the other card's save.
    expect(screen.getByLabelText('Cron expression')).toHaveValue('0 9 * * *')
  })

  it('makes Yu need you when the saved schedule zone cannot be loaded', async () => {
    vi.spyOn(mock, 'getSettings').mockResolvedValue({
      ...BASE,
      schedule_status: { state: 'zone_unavailable', enabled: true, next_run_at: null, zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: null } },
    } as never)
    renderWithToast(<SettingsView />)
    expect(await screen.findByText(/I can't start scheduled hauls: this server can't load their time zone, Europe\/Oslo\./)).toBeInTheDocument()
    expect(screen.getAllByText('Yu · needs you').length).toBeGreaterThan(0)
    expect(document.getElementById('schedule-warning')).toHaveTextContent('▲ Scheduled hauls are stopped.')
  })
})
