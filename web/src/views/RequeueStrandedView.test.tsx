import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorsView } from './ErrorsView'
import { RequeueStrandedView } from './RequeueStrandedView'
import { ToastProvider } from '../components/ToastProvider'
import * as queueApi from '../api/queue'
import * as deferredPageApi from '../api/deferred-page'
import { requeueRefusalCodes } from '../types'
import type { ErrorEntry, RequeueResult, StrandedPreview, StrandedReport } from '../types'

// X2 (ARS-017 §11.9): every preview field, the confirm body, every refusal code,
// the difference message and the labels. The real API client and ApiError run;
// only the HTTP responses are stubbed, so the page is exercised through the same
// seam production uses. The page branches on status and code, never on text.

const realFetch = globalThis.fetch

interface Reply {
  status?: number
  body: unknown
}
interface Call {
  method: string
  url: string
  body?: string
}

let calls: Call[]
let onGet: () => Reply | Promise<Reply>
let onPost: (body: string | undefined) => Reply | Promise<Reply> | never

const gets = () => calls.filter((c) => c.method === 'GET' && c.url === '/api/stranded-videos')
const posts = () => calls.filter((c) => c.method === 'POST')

function reply({ status = 200, body }: Reply): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function report(over: Partial<StrandedReport> = {}): StrandedReport {
  return {
    requeue: 69000,
    already_queued: { videos: 1180, in_errors_queue: 2 },
    removed_by_user: 3,
    blocked: {
      videos: 41,
      by_reason: { uncertain_addition: 2, unresolved_send_guard: 4, ambiguous_legacy_evidence: 35 },
      items: [
        { video_id: 812, youtube_video_id: 'dQw4w9WgXcQ', reasons: [{ reason: 'ambiguous_legacy_evidence', run_id: 14 }] },
        {
          video_id: 813,
          youtube_video_id: 'aaaaaaaaaaa',
          reasons: [
            { reason: 'uncertain_addition', run_id: 52 },
            { reason: 'unresolved_send_guard', run_id: 0 },
          ],
        },
      ],
    },
    not_ended: { videos: 12, runs: [{ run_id: 52, videos: 12 }] },
    no_origin_run: 0,
    retained_without_queue_item: { videos: 150, removed_by_user: 40 },
    ...over,
  }
}

const preview = (over: Partial<StrandedPreview> = {}): StrandedPreview => ({
  available: true,
  unavailable_reason: null,
  ...report(),
  ...over,
})

const result = (over: Partial<RequeueResult> = {}): RequeueResult => ({
  outcome: 'requeued',
  requeued: 69000,
  skipped_concurrently: 0,
  expected_requeue: 69000,
  differs_from_preview: false,
  ...report(),
  ...over,
})

function Where() {
  return <div data-testid="where">{useLocation().pathname + useLocation().search}</div>
}

function renderAt(path = '/errors/deferred/requeue') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/errors" element={<ErrorsView />} />
          <Route path="/errors/deferred/requeue" element={<RequeueStrandedView />} />
          <Route path="/runs" element={<h1>Hauls list</h1>} />
          <Route path="/runs/:id" element={<h1>Haul detail</h1>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

async function ready() {
  await screen.findByRole('table', { name: 'Preview counts' })
}

function openDialog(n = '69,000 videos') {
  fireEvent.click(screen.getByRole('button', { name: `Re-queue ${n}` }))
  return screen.getByRole('dialog', { name: `Re-queue ${n}?` })
}

beforeEach(() => {
  calls = []
  onGet = () => ({ body: preview() })
  onPost = () => ({ body: result() })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (!url.startsWith('/api/stranded-videos')) return realFetch(input, init)
    const method = init?.method?.toUpperCase() ?? 'GET'
    calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : undefined })
    return reply(method === 'POST' ? await onPost(typeof init?.body === 'string' ? init.body : undefined) : await onGet())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Deferred toolbar control', () => {
  it('offers "Re-queue stranded videos" on the Deferred tab and opens the preview page without a write', async () => {
    renderAt('/errors?tab=deferred')
    const link = await screen.findByRole('link', { name: 'Re-queue stranded videos' })
    expect(link).toHaveAttribute('href', '/errors/deferred/requeue')
    expect(calls).toHaveLength(0)
    fireEvent.click(link)
    expect(await screen.findByRole('heading', { level: 1, name: 'Re-queue stranded videos' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/errors/deferred/requeue')
    await ready()
    expect(posts()).toHaveLength(0)
    expect(gets()).toHaveLength(1)
  })

  it('shows for an empty queue too, because a stranded video is in no queue', async () => {
    vi.spyOn(deferredPageApi, 'getDeferredPage').mockResolvedValue({
      deferred: [],
      total: 0,
      queue_total: 0,
      by_reason: {},
      page: { limit: 50, number: 1, total_pages: 1, first_position: null, last_position: null, next_after_id: null, prev_before_id: null },
    })
    renderAt('/errors?tab=deferred')
    expect(await screen.findByText('No deferred work. All pending items have been processed.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Re-queue stranded videos' })).toHaveAttribute('href', '/errors/deferred/requeue')
  })

  it('is not on the Errors tab', async () => {
    renderAt('/errors')
    await screen.findByRole('heading', { level: 1, name: /Errors/ })
    expect(screen.queryByRole('link', { name: 'Re-queue stranded videos' })).toBeNull()
  })
})

describe('Preview page', () => {
  it('counts first, announces once when ready, and renders every field of the preview', async () => {
    let release!: (r: Reply) => void
    onGet = () => new Promise<Reply>((r) => (release = r))
    renderAt()
    expect(screen.getByRole('heading', { level: 1, name: 'Re-queue stranded videos' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Holding bay (deferred)' })).toHaveAttribute('href', '/errors?tab=deferred')
    expect(screen.getByText('Counting videos…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Re-queue \d/ })).toBeNull()
    release({ body: preview() })
    await ready()
    expect(document.title).toBe('Re-queue stranded videos — YuHaul')
    expect(screen.getByText('Preview ready: 69,000 videos will be re-queued.')).toBeInTheDocument()
    expect(screen.queryByText('Counting videos…')).toBeNull()

    expect(screen.getByText(/A stranded video was found by YuHaul, has no final outcome, is in no queue/)).toBeInTheDocument()
    expect(screen.getByText('69,000 videos will be re-queued.')).toBeInTheDocument()
    expect(
      screen.getByText(
        "The next new haul, from Haul Now or the schedule, will use as much of each day's quota as these videos need. Newly uploaded videos may wait. This can take more than one day.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/Counts read at .+\. They are checked again when you confirm\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh counts' })).toBeInTheDocument()

    const table = screen.getByRole('table', { name: 'Preview counts' })
    const headers = within(table).getAllByRole('rowheader').map((h) => h.textContent)
    expect(headers).toEqual([
      'Will be re-queued: 69,000',
      'Blocked: 41',
      'Unresolved send guard: 4',
      'Uncertain playlist addition: 2',
      'Unclear history from an older version of YuHaul: 35',
      'Held by a haul that has not ended: 12',
      'Removed by you: 3',
      'Already in a queue: 1,180',
      'In the deferred queue: 1,178',
      'In the Errors queue: 2',
      'Deferred or failed earlier, in no queue: 150',
    ])
    for (const helper of [
      'YuHaul will not re-queue these, because sending them again could add a video to a playlist twice.',
      'These videos belong to a haul that has not ended. Re-queue them after it ends.',
      'You dismissed these from a queue. They stay out.',
      'Videos in the deferred queue are already waiting. Videos in the Errors queue stay there until you retry them.',
      'Counted only. These already have a deferred or failed result, and re-queue does not change them.',
    ]) {
      expect(table).toHaveTextContent(helper)
    }
    expect(table).toHaveTextContent(
      'Haul 52: 12 videos. Haul 52 has not ended. Open it to see whether it is still running, can be resumed, or can be marked as ended.',
    )
    expect(within(table).getByRole('link', { name: 'Open haul 52' })).toHaveAttribute('href', '/runs/52')
  })

  it('describes a held haul neutrally: never says it can continue, and makes no per-run request', async () => {
    // Run 14 is an older-version run saved as running that nothing executes. The report
    // carries only its id and count (ARS-017 §8.1), so the line must not imply it can resume.
    onGet = () => ({ body: preview({ not_ended: { videos: 19615, runs: [{ run_id: 14, videos: 19615 }] } }) })
    renderAt()
    await ready()
    const item = screen.getByRole('link', { name: 'Open haul 14' }).closest('li') as HTMLElement
    expect(item).toHaveTextContent(
      'Haul 14: 19,615 videos. Haul 14 has not ended. Open it to see whether it is still running, can be resumed, or can be marked as ended. Open haul 14',
    )
    expect(item.textContent).not.toMatch(/can still continue|End haul 14 first|stuck as/)
    expect(screen.getByRole('link', { name: 'Open haul 14' })).toHaveAttribute('href', '/runs/14')
    const urls = vi.mocked(globalThis.fetch).mock.calls.map(([input]) => (typeof input === 'string' ? input : String(input)))
    expect(urls.filter((u) => u.startsWith('/api/runs'))).toEqual([])
    expect(gets()).toHaveLength(1)
  })

  it('keeps a zero row visible and never hides a category', async () => {
    onGet = () =>
      ({
        body: preview({
          removed_by_user: 0,
          already_queued: { videos: 0, in_errors_queue: 0 },
          not_ended: { videos: 0, runs: [] },
          retained_without_queue_item: { videos: 0, removed_by_user: 0 },
          blocked: { videos: 0, by_reason: {}, items: [] },
        }),
      })
    renderAt()
    await ready()
    const headers = within(screen.getByRole('table', { name: 'Preview counts' })).getAllByRole('rowheader').map((h) => h.textContent)
    expect(headers).toContain('Blocked: 0')
    expect(headers).toContain('Unresolved send guard: 0')
    expect(headers).toContain('Held by a haul that has not ended: 0')
    expect(headers).toContain('Removed by you: 0')
    expect(headers).toContain('In the Errors queue: 0')
    expect(headers).toContain('Deferred or failed earlier, in no queue: 0')
    expect(screen.queryByRole('heading', { name: /Blocked videos/ })).toBeNull()
  })

  it('uses singular words for one video', async () => {
    onGet = () => ({ body: preview({ requeue: 1 }) })
    renderAt()
    await ready()
    expect(screen.getByText('1 video will be re-queued.')).toBeInTheDocument()
    expect(screen.getByText('Preview ready: 1 video will be re-queued.')).toBeInTheDocument()
    const dialog = openDialog('1 video')
    expect(within(dialog).getByText('YuHaul will add 1 video to the deferred queue. Each will be eligible for the next haul at once.')).toBeInTheDocument()
  })

  it('lists the first 10 held hauls and reveals the rest on request', async () => {
    const runs = Array.from({ length: 12 }, (_, i) => ({ run_id: i + 1, videos: i + 1 }))
    onGet = () => ({ body: preview({ not_ended: { videos: 78, runs } }) })
    renderAt()
    await ready()
    expect(screen.getAllByRole('link', { name: /^Open haul / })).toHaveLength(10)
    expect(screen.queryByRole('link', { name: 'Open haul 11' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more hauls' }))
    expect(screen.getAllByRole('link', { name: /^Open haul / })).toHaveLength(12)
    expect(screen.getByText(/Haul 12: 12 videos\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /more hauls/ })).toBeNull()
  })

  it('names each blocked video with its reason, a safe sentence and its evidence haul', async () => {
    renderAt()
    await ready()
    expect(screen.getByRole('heading', { level: 2, name: 'Blocked videos (41)' })).toBeInTheDocument()
    expect(screen.getByText(/YuHaul will not re-queue these videos, and this screen cannot override that\./)).toBeInTheDocument()
    const rows = within(screen.getByRole('table', { name: 'Blocked videos (41)' })).getAllByRole('row')
    // header + two videos
    expect(rows).toHaveLength(3)
    const [, first, second] = rows
    expect(first).toHaveTextContent('Video title unavailable')
    expect(within(first).getByRole('link', { name: 'dQw4w9WgXcQ' })).toHaveAttribute('href', '/videos/dQw4w9WgXcQ')
    // BR-048: each video is offered on YouTube by its ID. No title or channel
    // name from YouTube is shown, so the page has no source label.
    expect(within(first).getByRole('link', { name: 'Watch on YouTube: video dQw4w9WgXcQ (opens in a new tab)' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    expect(screen.queryByRole('button', { name: 'About the sources' })).toBeNull()
    expect(first).toHaveTextContent('Unclear history from an older version of YuHaul')
    expect(first).toHaveTextContent('An older haul may have sent an addition and left no clear result.')
    expect(within(first).getByRole('link', { name: 'Evidence from haul 14' })).toHaveAttribute('href', '/runs/14')
    expect(second).toHaveTextContent('Uncertain playlist addition')
    expect(second).toHaveTextContent('A playlist addition was sent and its outcome is not known.')
    expect(second).toHaveTextContent('Unresolved send guard')
    expect(second).toHaveTextContent('A playlist addition may already have been sent.')
    expect(within(second).getByRole('link', { name: 'Evidence from haul 52' })).toBeInTheDocument()
    // run_id 0: no evidence run is claimed.
    expect(second).toHaveTextContent('Haul unavailable')
  })

  it('shows an unknown block reason as plain "Blocked", never the raw value', async () => {
    onGet = () =>
      ({
        body: preview({
          blocked: {
            videos: 1,
            by_reason: {},
            items: [{ video_id: 1, youtube_video_id: 'zzzzzzzzzzz', reasons: [{ reason: 'sk_live_SECRET' as never, run_id: 3 }] }],
          },
        }),
      })
    renderAt()
    await ready()
    expect(screen.getByRole('table', { name: 'Blocked videos (1)' })).toHaveTextContent('Blocked')
    expect(screen.queryByText(/sk_live_SECRET/)).toBeNull()
  })

  it('pages the blocked list 50 at a time and hides controls that cannot apply', async () => {
    const items = Array.from({ length: 120 }, (_, i) => ({
      video_id: i + 1,
      youtube_video_id: `vid${String(i + 1).padStart(8, '0')}`,
      reasons: [{ reason: 'unresolved_send_guard' as const, run_id: 9 }],
    }))
    onGet = () => ({ body: preview({ blocked: { videos: 120, by_reason: { unresolved_send_guard: 120 }, items } }) })
    renderAt()
    await ready()
    const nav = screen.getByRole('navigation', { name: 'Blocked videos pages' })
    expect(within(nav).getByText('Page 1 of 3')).toBeInTheDocument()
    expect(within(nav).queryByRole('button', { name: 'Previous page' })).toBeNull()
    expect(screen.getAllByRole('link', { name: /^vid/ })).toHaveLength(50)
    fireEvent.click(within(nav).getByRole('button', { name: 'Next page' }))
    expect(within(nav).getByText('Page 2 of 3')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'vid00000051' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Blocked videos (120)' })).toHaveFocus()
    expect(screen.getByText('Page 2 of 3, showing 51–100.')).toBeInTheDocument()
    fireEvent.click(within(nav).getByRole('button', { name: 'Next page' }))
    expect(screen.getAllByRole('link', { name: /^vid/ })).toHaveLength(20)
    expect(within(nav).queryByRole('button', { name: 'Next page' })).toBeNull()
    fireEvent.click(within(nav).getByRole('button', { name: 'Previous page' }))
    expect(within(nav).getByText('Page 2 of 3')).toBeInTheDocument()
  })

  it('survives a response whose empty collections arrive as null', async () => {
    onGet = () =>
      ({
        body: {
          ...preview(),
          blocked: { videos: 0, by_reason: null, items: null },
          not_ended: { videos: 0, runs: null },
        },
      })
    renderAt()
    await ready()
    expect(screen.getByText('Blocked: 0')).toBeInTheDocument()
  })

  it('says nothing is to be re-queued, with no headline, quota notice or confirm button', async () => {
    onGet = () => ({ body: preview({ requeue: 0 }) })
    renderAt()
    await ready()
    expect(screen.getByText('Nothing to re-queue. There are no stranded videos right now. Nothing was changed.')).toBeInTheDocument()
    expect(screen.getByText('Preview ready: nothing to re-queue.')).toBeInTheDocument()
    expect(screen.queryByText(/videos will be re-queued\./)).toBeNull()
    expect(screen.queryByText(/use as much of each day/)).toBeNull()
    expect(screen.queryByRole('button', { name: /^Re-queue / })).toBeNull()
    // The counts and the blocked list stay.
    expect(screen.getByRole('table', { name: 'Preview counts' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Blocked videos (41)' })).toBeInTheDocument()
  })

  it.each([
    [
      'production_run_active',
      'Re-queue did nothing. A production haul is running, so no videos were re-queued. Nothing was changed. Wait for it to finish, then try again.',
    ],
    [
      'startup_recovery_active',
      'Re-queue did nothing. YuHaul is starting up and recovering hauls, so no videos were re-queued. Nothing was changed. Try again in a minute.',
    ],
    [
      'shutting_down',
      'Re-queue did nothing. YuHaul is shutting down, so no videos were re-queued. Nothing was changed. Try again after it has started again.',
    ],
  ] as const)('when the preview says %s, the button is aria-disabled and described by the sentence, and opens nothing', async (reason, sentence) => {
    onGet = () => ({ body: preview({ available: false, unavailable_reason: reason }) })
    renderAt()
    await ready()
    const button = screen.getByRole('button', { name: 'Re-queue 69,000 videos' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(button).toHaveAccessibleDescription(expect.stringContaining(sentence))
    expect(screen.getAllByText(sentence, { exact: false }).length).toBeGreaterThan(0)
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts()).toHaveLength(0)
  })

  it('refresh re-reads without writing, keeps the counts, and reports a failed re-read', async () => {
    renderAt()
    await ready()
    expect(gets()).toHaveLength(1)
    onGet = () => ({ body: preview({ requeue: 68000 }) })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh counts' }))
    expect(await screen.findByText('68,000 videos will be re-queued.')).toBeInTheDocument()
    expect(gets()).toHaveLength(2)
    expect(posts()).toHaveLength(0)

    onGet = () => ({ status: 500, body: { error: 'x', code: 'preview_failed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh counts' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not count the stranded videos again. Nothing was changed.')
    expect(screen.getByText('68,000 videos will be re-queued.')).toBeInTheDocument()
  })

  it('shows a failed first read as a recoverable error with Retry, and nothing was written', async () => {
    onGet = () => ({ status: 500, body: { error: 'the stranded videos could not be counted', code: 'preview_failed' } })
    renderAt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not count the stranded videos. Nothing was changed.')
    expect(screen.queryByRole('table', { name: 'Preview counts' })).toBeNull()
    onGet = () => ({ body: preview() })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await ready()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(posts()).toHaveLength(0)
  })
})

describe('Confirmation', () => {
  it('opens a modal with the facts, focuses Cancel, and sends nothing yet', async () => {
    renderAt()
    await ready()
    const dialog = openDialog()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining('YuHaul will add 69,000 videos to the deferred queue.'))
    for (const fact of [
      "The next new haul, from Haul Now or the schedule, will process them as far as each day's quota allows. It may use the whole day's quota, so newly uploaded videos may wait, and this can take more than one day.",
      'Nothing is sent to YouTube now, and no haul is started.',
      'Blocked videos, videos held by a haul that has not ended, videos you removed, and videos already in a queue are not re-queued.',
      'The counts are checked again when you confirm. If they have changed, you will be told.',
      'There is no undo for the whole batch. Each item can be dismissed on its own from the Holding bay (deferred) tab.',
    ]) {
      expect(within(dialog).getByText(fact)).toBeInTheDocument()
    }
    expect(posts()).toHaveLength(0)
  })

  it.each([
    ['Cancel', (d: HTMLElement) => fireEvent.click(within(d).getByRole('button', { name: 'Cancel' }))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['a click outside', (d: HTMLElement) => fireEvent.click(d.parentElement as HTMLElement)],
  ])('%s closes the dialog, changes nothing and returns focus to the button', async (_name, close) => {
    renderAt()
    await ready()
    const dialog = openDialog()
    close(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts()).toHaveLength(0)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-queue 69,000 videos' })).toHaveFocus())
  })

  it('sends expected_requeue once, shows the busy state with both buttons disabled, then the acknowledgement', async () => {
    let finish!: (r: Reply) => void
    onPost = () => new Promise<Reply>((r) => (finish = r)) as never
    renderAt()
    await ready()
    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].url).toBe('/api/stranded-videos/requeue')
    expect(posts()[0].body).toBe('{"expected_requeue":69000}')
    const busy = within(dialog).getByRole('button', { name: 'Re-queuing…' })
    expect(busy).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(dialog.firstElementChild).toHaveAttribute('aria-busy', 'true')
    // A second press, and Escape, cannot send or close while pending.
    fireEvent.click(busy)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(posts()).toHaveLength(1)

    finish({ body: result() })
    const ackText = await screen.findByText(/^Re-queued 69,000 videos\. Each is now in the deferred queue/)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const panel = ackText.closest('[role="status"]') as HTMLElement
    expect(panel).toHaveTextContent(
      'Re-queued 69,000 videos. Each is now in the deferred queue with the reason “Re-queued by user”, eligible for the next haul. The next new haul will process them as far as quota allows. Nothing was sent to YouTube and no haul was started.',
    )
    expect(panel).toHaveFocus()
    expect(within(panel).getByRole('link', { name: 'View deferred queue' })).toHaveAttribute('href', '/errors?tab=deferred')
    // The preview's headline and button are gone; the result counts and the blocked list stay.
    expect(screen.queryByText('69,000 videos will be re-queued.')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Re-queue \d/ })).toBeNull()
    const table = screen.getByRole('table', { name: 'Result counts' })
    expect(within(table).getAllByRole('rowheader')[0]).toHaveTextContent('Re-queued: 69,000')
    expect(screen.getByRole('heading', { name: 'Blocked videos (41)' })).toBeInTheDocument()
    expect(posts()).toHaveLength(1)
  })

  it('says when the number differs from the preview', async () => {
    onPost = () => ({ body: result({ requeued: 68998, skipped_concurrently: 2, differs_from_preview: true }) })
    renderAt()
    await ready()
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const text = await screen.findByText(/^Re-queued 68,998 videos\. The preview showed 69,000/)
    expect(text).toHaveTextContent(
      'Re-queued 68,998 videos. The preview showed 69,000, because the videos changed between the preview and your confirmation. Each is now in the deferred queue with the reason “Re-queued by user”. Nothing was sent to YouTube and no haul was started.',
    )
  })

  it('reports a set that became empty after the preview, and a repeat can preview again', async () => {
    onPost = () => ({ body: result({ outcome: 'nothing_to_requeue', requeued: 0, expected_requeue: 69000, differs_from_preview: true, requeue: 0 }) })
    renderAt()
    await ready()
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const text = await screen.findByText('Nothing to re-queue. The stranded videos in the preview are no longer stranded. Nothing was changed.')
    expect(text.closest('[role="status"]')).toHaveFocus()
    expect(screen.queryByText(/^Re-queued /)).toBeNull()

    onGet = () => ({ body: preview({ requeue: 0 }) })
    fireEvent.click(screen.getByRole('button', { name: 'Preview again' }))
    await screen.findByText('Nothing to re-queue. There are no stranded videos right now. Nothing was changed.')
    expect(gets()).toHaveLength(2)
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  // Until the designer supplies copy, the server's message is shown.
  it('production_ending_stalled keeps the dialog open with the server message', async () => {
    onPost = () => ({ status: 503, body: { error: 'The previous haul is still finishing. Try again in a moment.', code: 'production_ending_stalled' } })
    renderAt()
    await ready()
    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Re-queue did nothing. The previous haul is still finishing. Try again in a moment.')
    expect(within(dialog).getByRole('button', { name: 'Re-queue 69,000 videos' })).toBeEnabled()
  })

  it.each([
    [
      409,
      'production_run_active',
      'Re-queue did nothing. A production haul is running, so no videos were re-queued. Nothing was changed. Wait for it to finish, then try again.',
    ],
    [
      503,
      'startup_recovery_active',
      'Re-queue did nothing. YuHaul is starting up and recovering hauls, so no videos were re-queued. Nothing was changed. Try again in a minute.',
    ],
    [
      503,
      'shutting_down',
      'Re-queue did nothing. YuHaul is shutting down, so no videos were re-queued. Nothing was changed. Try again after it has started again.',
    ],
    [
      503,
      undefined,
      "Re-queue did nothing. YuHaul can't re-queue videos right now. It may be starting up or shutting down. Nothing was changed. Try again in a minute.",
    ],
    [
      500,
      'requeue_failed',
      'Re-queue did nothing. The videos could not be saved to the deferred queue, so none was re-queued. Nothing was changed. You can try again.',
    ],
  ])('refusal %i %s keeps the dialog open with the message in a role=alert and re-enabled buttons', async (status, code, sentence) => {
    // The message text the server sends is deliberately unrelated: the page
    // branches on status and code only.
    onPost = () => ({ status, body: { error: 'unrelated text', ...(code ? { code } : {}) } })
    renderAt()
    await ready()
    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent(sentence)
    expect(screen.queryByText(/unrelated text/)).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Re-queue 69,000 videos' })).toBeEnabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    if (code === 'production_run_active') {
      expect(within(alert).getByRole('link', { name: 'View hauls' })).toHaveAttribute('href', '/runs')
    }
    expect(posts()).toHaveLength(1)
  })

  it.each([
    ['requeue_outcome_unknown', 500, { error: 'x', code: 'requeue_outcome_unknown' }],
    ['invalid_body', 400, { error: 'x', code: 'invalid_body' }],
    ['a 500 with no code', 500, { error: 'x' }],
    ['a refusal code on the wrong status', 404, { error: 'x', code: 'production_run_active' }],
    ['a 409 with another code', 409, { error: 'a production haul is already active', code: 'something_else' }],
  ])('%s closes the dialog, asks the person to check the queue, and never retries by itself', async (_name, status, body) => {
    onPost = () => ({ status, body })
    renderAt()
    await ready()
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'Could not confirm whether the videos were re-queued. Open the deferred queue to check. If no items show “Re-queued by user”, you can try again; repeating it is safe.',
    )
    expect(within(alert).getByRole('link', { name: 'View deferred queue' })).toHaveAttribute('href', '/errors?tab=deferred')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('treats a network failure like an unknown outcome', async () => {
    onPost = () => {
      throw new TypeError('network down')
    }
    renderAt()
    await ready()
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'Re-queue 69,000 videos' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not confirm whether the videos were re-queued.')
    expect(screen.queryByText(/network down/)).toBeNull()
    expect(posts()).toHaveLength(1)
  })

  it('every closed refusal code of the API contract is handled by a message of its own or the check-the-queue message', () => {
    // Guards the table above against a code being added to the contract unhandled.
    expect([...requeueRefusalCodes].sort()).toEqual(
      ['invalid_body', 'production_ending_stalled', 'production_run_active', 'requeue_failed', 'requeue_outcome_unknown', 'shutting_down', 'startup_recovery_active'].sort(),
    )
  })
})

// Keyboard focus (design check a7de6912, finding M2). jsdom neither moves focus when
// the focused button becomes disabled nor follows Tab, so these tests add the two
// browser behaviours that decide the outcome and then assert on where focus really is:
//  - a focused button that becomes disabled loses focus to <body> (focus fixup);
//  - an unhandled Tab moves to the next tabbable element in document order.
describe('Keyboard focus', () => {
  const TABBABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
  // The fixup is applied synchronously, as a browser does when the element is disabled,
  // not in a later observer callback that a quick state change could outrun.
  let restoreFocusModel: () => void

  beforeEach(() => {
    // jsdom's blur() does nothing for a disabled element, so focus is moved to a
    // throwaway element that is then removed, which leaves <body> active.
    const dropFocusIfDisabled = (el: Element) => {
      if (el !== document.activeElement || !el.matches(':disabled')) return
      const sink = document.createElement('div')
      sink.tabIndex = -1
      document.body.append(sink)
      sink.focus()
      sink.remove()
    }
    const proto = HTMLButtonElement.prototype
    const original = Object.getOwnPropertyDescriptor(proto, 'disabled') as PropertyDescriptor
    const setAttribute = Element.prototype.setAttribute
    Object.defineProperty(proto, 'disabled', {
      ...original,
      set(this: HTMLButtonElement, value: boolean) {
        original.set?.call(this, value)
        dropFocusIfDisabled(this)
      },
    })
    Element.prototype.setAttribute = function (this: Element, name: string, value: string) {
      setAttribute.call(this, name, value)
      if (name === 'disabled') dropFocusIfDisabled(this)
    }
    restoreFocusModel = () => {
      Object.defineProperty(proto, 'disabled', original)
      Element.prototype.setAttribute = setAttribute
    }
  })
  afterEach(() => restoreFocusModel())

  const settle = () => act(async () => void (await Promise.resolve()))

  // Sends Tab (or Shift+Tab) to the focused element. If nothing handled it, the
  // browser moves focus to the neighbouring tabbable element, wrapping at the ends.
  function pressTab(shift = false): Element | null {
    const from = document.activeElement ?? document.body
    if (!fireEvent.keyDown(from, { key: 'Tab', shiftKey: shift })) return document.activeElement
    const tabbables = Array.from(document.querySelectorAll<HTMLElement>(TABBABLE))
    const before = (el: HTMLElement) => !!(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)
    const after = (el: HTMLElement) => !!(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    const fromBody = from === document.body
    const next = shift
      ? (fromBody ? tabbables.at(-1) : tabbables.filter(before).at(-1)) ?? tabbables.at(-1)
      : (fromBody ? tabbables[0] : tabbables.find(after)) ?? tabbables[0]
    next?.focus()
    return document.activeElement
  }

  const confirmName = 'Re-queue 69,000 videos'
  const inside = (dialog: HTMLElement) => (el: Element | null) => !!el && dialog.contains(el)

  it.each([['Cancel'], [confirmName]])(
    'while the request is pending, focus stays in the dialog and Tab and Shift+Tab cannot leave it (confirm pressed with focus on %s)',
    async (startOn) => {
      let finish!: (r: Reply) => void
      onPost = () => new Promise<Reply>((r) => (finish = r)) as never
      renderAt()
      await ready()
      const dialog = openDialog()
      const isIn = inside(dialog)
      within(dialog).getByRole('button', { name: startOn }).focus()
      fireEvent.click(within(dialog).getByRole('button', { name: confirmName }))
      await waitFor(() => expect(posts()).toHaveLength(1))
      await settle()
      expect(within(dialog).getByRole('button', { name: 'Re-queuing…' })).toBeDisabled()
      expect(isIn(document.activeElement)).toBe(true)
      expect(isIn(pressTab())).toBe(true)
      expect(isIn(pressTab(true))).toBe(true)
      expect(posts()).toHaveLength(1)
      finish({ body: result() })
      await screen.findByText(/^Re-queued 69,000 videos\./)
    },
  )

  it.each([
    [409, 'production_run_active'],
    [503, 'startup_recovery_active'],
    [503, 'shutting_down'],
    [503, undefined],
    [500, 'requeue_failed'],
  ])('after a %i %s refusal that keeps the dialog open, focus is on the confirm button and Tab cycles inside the dialog', async (status, code) => {
    let finish!: (r: Reply) => void
    onPost = () => new Promise<Reply>((r) => (finish = r)) as never
    renderAt()
    await ready()
    const dialog = openDialog()
    const isIn = inside(dialog)
    const confirm = () => within(dialog).getByRole('button', { name: confirmName })
    confirm().focus()
    fireEvent.click(confirm())
    await waitFor(() => expect(posts()).toHaveLength(1))
    finish({ status, body: { error: 'unrelated text', ...(code ? { code } : {}) } })
    await within(dialog).findByRole('alert')
    await settle()

    expect(confirm()).toBeEnabled()
    expect(confirm()).toHaveFocus()
    // From the last control Tab wraps to the first (the alert's "View runs" link for a 409,
    // otherwise Cancel), and Shift+Tab goes back; neither leaves the modal.
    expect(pressTab()).toBe(dialog.querySelector('a[href], button'))
    expect(pressTab(true)).toBe(confirm())
    expect(isIn(pressTab(true))).toBe(true)
  })

  it('after a refusal the same button confirms again exactly once, and Escape still closes the dialog and returns focus to the page button', async () => {
    let attempt = 0
    onPost = () => (++attempt === 1 ? { status: 409, body: { error: 'x', code: 'production_run_active' } } : { body: result() })
    renderAt()
    await ready()
    const dialog = openDialog()
    fireEvent.click(within(dialog).getByRole('button', { name: confirmName }))
    await within(dialog).findByRole('alert')
    await settle()
    expect(within(dialog).getByRole('button', { name: confirmName })).toHaveFocus()

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: confirmName })).toHaveFocus())
    expect(posts()).toHaveLength(1)

    const again = openDialog()
    fireEvent.click(within(again).getByRole('button', { name: confirmName }))
    await screen.findByText(/^Re-queued 69,000 videos\./)
    expect(posts()).toHaveLength(2)
    expect(screen.getByText(/^Re-queued 69,000 videos\./).closest('[role="status"]')).toHaveFocus()
  })

  it('when the outcome is unknown the dialog closes and focus returns to the page button', async () => {
    onPost = () => ({ status: 500, body: { error: 'x', code: 'requeue_outcome_unknown' } })
    renderAt()
    await ready()
    // The page button had focus when the dialog was opened from the keyboard.
    screen.getByRole('button', { name: confirmName }).focus()
    const dialog = openDialog()
    const confirm = within(dialog).getByRole('button', { name: confirmName })
    confirm.focus()
    fireEvent.click(confirm)
    await screen.findByRole('alert')
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: confirmName })).toHaveFocus()
  })

  it.each([
    ['succeeds', () => ({ body: preview({ requeue: 68000 }) })],
    ['fails', () => ({ status: 500, body: { error: 'x', code: 'preview_failed' } })],
  ])('Refresh counts keeps keyboard focus while counting and when the read %s, and a second press sends nothing', async (_name, next) => {
    let release!: (r: Reply) => void
    renderAt()
    await ready()
    const refresh = screen.getByRole('button', { name: 'Refresh counts' })
    refresh.focus()
    onGet = () => new Promise<Reply>((r) => (release = r))
    fireEvent.click(refresh)
    await waitFor(() => expect(gets()).toHaveLength(2))
    await settle()
    const busy = screen.getByRole('button', { name: 'Counting videos…' })
    expect(busy).toBe(refresh)
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    expect(busy).toHaveFocus()
    fireEvent.click(busy)
    expect(gets()).toHaveLength(2)

    release(next())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh counts' })).not.toHaveAttribute('aria-disabled'))
    await settle()
    expect(screen.getByRole('button', { name: 'Refresh counts' })).toHaveFocus()
    expect(gets()).toHaveLength(2)
    expect(posts()).toHaveLength(0)
  })

  it('"Show k more hauls" hands focus to the first haul it reveals, and a later refresh does not take it back', async () => {
    const runs = Array.from({ length: 12 }, (_, i) => ({ run_id: i + 1, videos: i + 1 }))
    onGet = () => ({ body: preview({ not_ended: { videos: 78, runs } }) })
    renderAt()
    await ready()
    const show = screen.getByRole('button', { name: 'Show 2 more hauls' })
    show.focus()
    fireEvent.click(show)
    await settle()
    expect(screen.queryByRole('button', { name: /more hauls/ })).toBeNull()
    const revealed = screen.getByRole('link', { name: 'Open haul 11' }).closest('li') as HTMLElement
    expect(revealed).toHaveTextContent('Haul 11: 11 videos.')
    expect(revealed).toHaveFocus()
    // Tab continues from there: into the revealed line's own link, not back to the top of the page.
    expect(pressTab()).toBe(screen.getByRole('link', { name: 'Open haul 11' }))

    const refresh = screen.getByRole('button', { name: 'Refresh counts' })
    refresh.focus()
    fireEvent.click(refresh)
    await waitFor(() => expect(gets()).toHaveLength(2))
    await settle()
    expect(screen.getByRole('button', { name: 'Refresh counts' })).toHaveFocus()
  })
})

describe('Errors queue: a retried video YouTube did not return', () => {
  it('shows the design reason and no raw diagnostic text', async () => {
    const entry: ErrorEntry = {
      id: 1,
      video_id: 12,
      video_title: 'Gone Video',
      external_video_id: 'aaaaaaaaaaa',
      run_id: 9,
      error_category: 'api_error',
      error_message: 'diag:v1 phase=routing operation=load_metadata code=video_unavailable',
      status: 'active',
      created_at: '2026-10-01T00:00:00Z',
      retry_count: 1,
    }
    vi.spyOn(queueApi, 'listErrors').mockResolvedValue([entry])
    renderAt('/errors')
    const row = (await screen.findByText('Gone Video')).closest('tr') as HTMLElement
    expect(within(row).getByText('YouTube did not return this video when YuHaul asked for its details.')).toBeInTheDocument()
    const details = row.querySelector('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
  })
})
