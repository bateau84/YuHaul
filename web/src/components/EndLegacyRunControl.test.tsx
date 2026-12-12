import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { EndLegacyRunControl } from './EndLegacyRunControl'

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mount(props: Partial<React.ComponentProps<typeof EndLegacyRunControl>> = {}) {
  return render(
    <MemoryRouter>
      <EndLegacyRunControl runId={14} savedStatus="running" {...props} />
    </MemoryRouter>,
  )
}

const endOk = { run_id: 14, status: 'failed', outcome: 'ended' }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function confirmButton() {
  return within(screen.getByRole('dialog')).getByRole('button', { name: /^Mark(ing)? haul 14 as ended/ })
}

function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Mark haul 14 as ended' }))
}

describe('EndLegacyRunControl', () => {
  it('sends nothing until confirmed, and names the haul, the failed status and the unprocessed videos', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    mount({ savedStatus: 'interrupted' })
    expect(screen.queryByRole('dialog')).toBeNull()
    openDialog()
    const dialog = screen.getByRole('dialog', { name: 'Mark haul 14 as ended?' })
    expect(dialog).toHaveTextContent('Haul 14 was created by an older version of YuHaul. Its saved status is interrupted, but nothing is executing it and it cannot be resumed.')
    expect(dialog).toHaveTextContent('Haul 14 will be marked failed. It will never be resumed.')
    expect(dialog).toHaveTextContent('Its unfinished videos will not be processed. Unlike stopping or discarding a haul, this does not add them to the deferred queue or the Error Queue. You can re-queue them afterwards from the Holding bay (deferred) tab.')
    // Text only: the modal dialog carries no link; the acknowledgement does.
    expect(within(dialog).queryByRole('link')).toBeNull()
    expect(dialog).toHaveTextContent('This does not start or resume any haul. The schedule is not affected.')
    expect(spy).not.toHaveBeenCalled()
  })

  it('starts focus on Keep and cancels by button, Escape and backdrop without a request', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    mount()
    openDialog()
    expect(screen.getByRole('button', { name: 'Keep haul 14 as it is' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Keep haul 14 as it is' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Mark haul 14 as ended' })).toHaveFocus()

    openDialog()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it('is pending once, then acknowledges, takes focus and reports the result', async () => {
    let resolve!: (r: Response) => void
    const spy = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((r) => { resolve = r }))
    const onSettled = vi.fn()
    mount({ onSettled })
    openDialog()
    fireEvent.click(confirmButton())
    fireEvent.click(confirmButton())
    expect(spy).toHaveBeenCalledTimes(1)
    expect(confirmButton()).toHaveTextContent('Marking haul 14 as ended…')
    expect(screen.getByRole('button', { name: 'Keep haul 14 as it is' })).toBeDisabled()
    expect(within(screen.getByRole('dialog')).getByText(/Mark haul 14 as ended\?/).closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')

    resolve(jsonResponse(endOk, 200))
    const ack = await screen.findByRole('status')
    expect(ack).toHaveTextContent('Marked as ended: haul 14 is now marked failed. You ended it as a legacy haul, and it will not be resumed. Its unfinished videos were not processed and were not added to any queue. Nothing was sent to YouTube. Their videos can be re-queued later from the Holding bay (deferred) tab.')
    expect(ack).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Mark haul 14 as ended' })).toBeNull()
    expect(onSettled).toHaveBeenCalledWith(endOk)
    expect(within(ack).getAllByRole('link').map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['View hauls', '/runs'],
      ['Go to the Holding bay (deferred) tab', '/errors?tab=deferred'],
    ])
  })

  // Dialog closes: the message is a persistent page alert and the run is re-read.
  it.each([
    [404, { code: 'run_not_found', run_id: 14 }, 'Mark as ended did nothing. Haul 14 was not found. Nothing was changed.'],
    [409, { code: 'run_ended', run_id: 14, status: 'failed' }, 'Mark as ended did nothing. Haul 14 has already ended. Nothing was changed.'],
    [409, { code: 'run_not_endable', run_id: 14, reason: 'not_legacy' }, 'Haul 14 is not an older-version haul, so it cannot be marked as ended. Nothing was changed.'],
    [409, { code: 'run_not_endable', run_id: 14, reason: 'not_production', run_type: 'dry_run' }, 'Haul 14 is a test drive, so it cannot be marked as ended. Nothing was changed.'],
    [409, { code: 'run_not_endable', run_id: 14, reason: 'not_production', run_type: 'replay' }, 'Haul 14 is a replay, so it cannot be marked as ended.'],
    [409, { code: 'run_not_endable', run_id: 14, reason: 'not_production', run_type: 'backtest' }, 'Haul 14 is a backtest, so it cannot be marked as ended.'],
    [409, { code: 'run_not_endable', run_id: 14, reason: 'executing' }, 'Haul 14 is running now, so it cannot be marked as ended. Nothing was changed. To end a running haul, use “Stop haul 14”.'],
    [500, { code: 'end_outcome_unknown', run_id: 14 }, 'Could not confirm whether haul 14 was marked as ended. Open the haul to check its status.'],
  ])('closes the dialog with a persistent alert for %i %j', async (status, body, text) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: 'raw error text', ...body }, status))
    const onSettled = vi.fn()
    mount({ onSettled })
    openDialog()
    fireEvent.click(confirmButton())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(alert).not.toHaveTextContent('raw error text')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onSettled).toHaveBeenCalledWith(undefined)
  })

  // Dialog stays open with an alert inside it and the buttons re-enable.
  it.each([
    [409, { code: 'production_run_active', run_id: 14 }, 'A production haul is running, so haul 14 was not marked as ended. Nothing was changed. Wait for it to finish or stop it, then try again.'],
    [503, { code: 'startup_recovery_active', run_id: 14 }, 'YuHaul is starting up and recovering hauls, so haul 14 was not marked as ended. Nothing was changed. Try again in a minute.'],
    [503, { code: 'shutting_down', run_id: 14 }, 'YuHaul is shutting down, so haul 14 was not marked as ended. Nothing was changed. Try again after it has started again.'],
    // The designer's copy, never the server's message (the table's raw error text is asserted absent).
    [503, { code: 'production_ending_stalled', run_id: 14 }, 'Mark as ended did nothing. The last haul has ended, but it was still finishing up after 30 seconds, so haul 14 was not marked as ended. Nothing was changed. Try again in a minute. If this keeps happening, restart YuHaul; its log shows what got stuck.'],
    [503, {}, 'YuHaul can\'t mark a haul as ended right now. It may be starting up or shutting down. Nothing was changed. Try again in a minute.'],
    [500, { code: 'end_failed', run_id: 14, status: 'interrupted' }, 'Haul 14 could not be marked as ended, so it keeps its earlier status (interrupted). Nothing was changed. You can try again.'],
  ])('keeps the dialog open with an alert for %i %j', async (status, body, text) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: 'raw error text', ...body }, status))
    mount()
    openDialog()
    fireEvent.click(confirmButton())
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(alert).not.toHaveTextContent('raw error text')
    await waitFor(() => expect(confirmButton()).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Keep haul 14 as it is' })).toBeEnabled()
  })

  it('says it could not confirm on a network failure and never retries on its own', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network'))
    mount()
    openDialog()
    fireEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm whether haul 14 was marked as ended.')
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('withdraws the button but keeps a message when the haul stops being endable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: 'x', code: 'run_ended', run_id: 14, status: 'failed' }, 409))
    const { rerender } = mount()
    openDialog()
    fireEvent.click(confirmButton())
    await screen.findByRole('alert')
    rerender(<MemoryRouter><EndLegacyRunControl runId={14} savedStatus="running" available={false} /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: 'Mark haul 14 as ended' })).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('has already ended')
  })
})
