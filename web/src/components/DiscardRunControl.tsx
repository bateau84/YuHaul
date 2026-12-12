import { useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { focusOnAttachWithoutScroll } from '../lib/focus'
import { ApiError } from '../api/core'
import { discardRefusalCode, discardRun, type DiscardRefusalCode, type DiscardRunResult } from '../api/runs'
import { discardReasonSentence } from '../lib/discard-reason'
import { ModalDialog } from './ModalDialog'

interface Props {
  runId: number
  /** The run read's discard_cause; selects the reason sentence. */
  cause?: string | null
  /** True when rendered on this run's own page: the "View run" link is omitted. */
  onRunPage?: boolean
  /**
   * False once the run read says the run is no longer discardable: the button is
   * withdrawn but a refusal message or acknowledgement already shown stays.
   */
  available?: boolean
  /** Called after a confirmed discard so the page can re-read the run. */
  onDiscarded?: (result: DiscardRunResult) => void
  /** Called after a refusal or uncertain result so the page can re-read the run. */
  onRefused?: (code: DiscardRefusalCode | undefined) => void
}

type Failure = { retryable: boolean; body: ReactNode }

function failureFor(err: unknown, runId: number, onRunPage: boolean): Failure {
  const code = discardRefusalCode(err)
  const viewRun = onRunPage ? null : <Link to={`/runs/${runId}`}>View haul {runId}</Link>
  switch (code) {
    case 'run_not_found':
      return {
        retryable: false,
        body: (
          <>
            Discard did nothing. Haul {runId} was not found. Nothing was changed. <Link to="/runs">View hauls</Link>
          </>
        ),
      }
    case 'run_ended':
      return {
        retryable: false,
        body: (
          <>
            Discard did nothing. Haul {runId} has already ended, so it was not discarded again. Nothing was changed.{' '}
            {viewRun}
          </>
        ),
      }
    case 'run_not_discardable':
      return {
        retryable: false,
        body: (
          <>
            Discard did nothing. Haul {runId} cannot be discarded now. Only the haul that is blocking Haul Now can be
            discarded, and haul {runId} is not that haul. Its state may have changed. Nothing was changed. {viewRun}{' '}
            <Link to="/">Go to Overview</Link>
          </>
        ),
      }
    case 'production_run_active': {
      const active = err instanceof ApiError ? err.runId : undefined
      return {
        retryable: true,
        body: (
          <>
            Discard did nothing. A production haul is already running. Haul {runId} was not discarded and nothing was
            changed. Wait for it to finish, then try again.{' '}
            {active !== undefined ? <Link to={`/runs/${active}`}>View haul {active}</Link> : <Link to="/runs">View hauls</Link>}
          </>
        ),
      }
    }
    case 'production_ending_stalled':
      // The last haul ended but did not let go within 30 s (ADR-045).
      return {
        retryable: true,
        body: (
          <>
            Discard did nothing. The last haul has ended, but it was still finishing up after 30 seconds, so haul {runId} was not discarded. Nothing was changed. Try again in a minute. If this keeps happening, restart YuHaul; its log shows what got stuck.
          </>
        ),
      }
    case 'shutting_down':
    case 'startup_recovery_active':
      return {
        retryable: true,
        body: (
          <>
            Discard did nothing. YuHaul can&apos;t discard a haul right now. It may be starting up or shutting down.
            Nothing was changed. Try again in a minute. <Link to="/runs">View hauls</Link>
          </>
        ),
      }
    case 'discard_failed':
      return {
        retryable: true,
        body: (
          <>
            Discard did nothing. Haul {runId} could not be saved as discarded, so it is still interrupted and nothing
            was changed. You can try again.
          </>
        ),
      }
    default:
      // discard_outcome_unknown, invalid_run_id, network failure, unknown code.
      return {
        retryable: false,
        body: (
          <>
            Could not confirm whether haul {runId} was discarded. Open the haul to check its status before trying
            again. {viewRun ?? 'You are on that haul now; reload it to check its status.'}
          </>
        ),
      }
  }
}

/**
 * "Discard run {id}": button, confirmation dialog, pending state,
 * acknowledgement and refusal messages (design: "Run Now — Discarding a Run
 * That Cannot Be Resumed"). The component never infers discardability: the
 * parent renders it only when the run read says the run is discardable.
 */
export function DiscardRunControl({ runId, cause, onRunPage = false, available = true, onDiscarded, onRefused }: Props) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [dialogFailure, setDialogFailure] = useState<Failure | null>(null)
  const [pageFailure, setPageFailure] = useState<Failure | null>(null)
  const [done, setDone] = useState(false)
  const keepRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inFlight = useRef(false)
  const titleId = useId()
  const descId = useId()
  const reason = discardReasonSentence(cause)

  function close() {
    if (inFlight.current) return
    setOpen(false)
    setDialogFailure(null)
    // Some browsers do not focus a button on click, so the shell's remembered
    // element may be <body>; return focus to the trigger explicitly.
    triggerRef.current?.focus()
  }

  async function confirm() {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setDialogFailure(null)
    setPageFailure(null)
    try {
      const result = await discardRun(runId)
      inFlight.current = false
      setPending(false)
      setOpen(false)
      setDone(true)
      onDiscarded?.(result)
    } catch (err) {
      inFlight.current = false
      setPending(false)
      const failure = failureFor(err, runId, onRunPage)
      if (failure.retryable) {
        setDialogFailure(failure)
      } else {
        setOpen(false)
        setPageFailure(failure)
      }
      onRefused?.(discardRefusalCode(err))
    }
  }

  if (done) {
    return (
      <div ref={focusOnAttachWithoutScroll} role="status" tabIndex={-1} className="discard-run-ack">
        <p>
          <strong>Discarded:</strong> haul {runId} is now marked failed and will not be resumed. Its unfinished videos
          are in the deferred queue, and the next new haul will process them automatically. Nothing was sent to YouTube.
          Press Haul Now to continue with the next stopped haul, or to start a new haul.
        </p>
        <p>
          <Link to="/errors?tab=deferred">View deferred queue</Link>
          {!onRunPage && (
            <>
              {' '}
              <Link to={`/runs/${runId}`}>View haul {runId}</Link>
            </>
          )}
        </p>
      </div>
    )
  }

  return (
    <>
      {pageFailure && (
        <div role="alert" className="discard-run-alert">
          {pageFailure.body}
        </div>
      )}
      {available && (
        <button type="button" ref={triggerRef} className="button" onClick={() => { setPageFailure(null); setOpen(true) }}>
          Discard haul {runId}
        </button>
      )}
      {available && open && (
        <ModalDialog labelledBy={titleId} describedBy={descId} initialFocusRef={keepRef} onCancel={close}>
          <div aria-busy={pending}>
            <h2 id={titleId} className="modal-title">Discard haul {runId}?</h2>
            <div id={descId}>
              <p>
                Haul {runId} stopped at its time limit and cannot be resumed. {reason}
              </p>
              <ul>
                <li>Haul {runId} will be marked failed. It will never be resumed.</li>
                <li>
                  Its unfinished videos will be put in the deferred queue. The next new haul, from Haul Now or the
                  schedule, will process them automatically.
                </li>
                <li>
                  Nothing is sent to YouTube. Playlist additions already recorded stay recorded. An addition whose
                  outcome could not be confirmed stays marked as unconfirmed and still blocks a repeat.
                </li>
                <li>This cannot be undone.</li>
              </ul>
              <p>
                Discarding does not start a haul. After this, Haul Now continues the next stopped haul, or starts a new
                haul if none is left. The deferred videos wait until a new haul starts. The schedule is not affected.
              </p>
            </div>
            {dialogFailure && (
              <div role="alert" className="discard-run-alert">
                {dialogFailure.body}
              </div>
            )}
            <div className="modal-actions">
              <button type="button" ref={keepRef} className="button" disabled={pending} onClick={close}>
                Keep haul {runId}
              </button>
              <button type="button" className="button button--danger" disabled={pending} onClick={confirm}>
                {pending ? `Discarding haul ${runId}…` : `Discard haul ${runId}`}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </>
  )
}
