import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import * as api from '../api/client'
import { formatDateTime } from '../yu/prefs'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { StopRunControl, StopRunMessage, type StopOutcome } from '../components/StopRunControl'
import { useToast } from '../hooks/useToast'
import { canOfferStop, isStopping } from '../types'
import { runEnding } from '../lib/run-ending'
import { simulationMode, unavailableSummary } from '../lib/outcome'
import type { Run, RunStatus, RunType } from '../types'
import { Chip, YuStage, type ChipTone } from '../components/ui'
import { YuLoading } from '../components/ui/YuLoading'
import { haulsListBubbles, haulsListFailedRun } from '../yu/hauls'
import './hauls.css'

// Persisted-state polling interval (ARD-010: while a listed run is stored as
// running, the client re-reads stored run state; start acknowledgement is
// never treated as completion).
export const RUN_POLL_INTERVAL_MS = 5000

const runTypeLabels: Record<RunType, string> = {
  scheduled: 'Scheduled',
  manual: 'Manual',
  dry_run: 'Test drive',
  replay: 'Replay',
  backtest: 'Backtest',
}

const runStatusLabels: Record<RunStatus, string> = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  interrupted: 'Interrupted',
  stopped: 'Stopped by user',
}

// "Stopping" is not a stored status: it is a running run with a recorded stop
// (isStopping). It is offered as its own filter value.
type StatusFilter = RunStatus | 'stopping'

const statusFilterLabels: Record<StatusFilter, string> = {
  ...runStatusLabels,
  stopping: 'Stopping',
}

// A stopping run is still running, so it matches both the Stopping and the
// Running filters. A stopped run matches only Stopped by user: it is neither
// Failed nor Completed.
function matchesStatus(run: Run, filter: StatusFilter | ''): boolean {
  if (filter === '') return true
  if (filter === 'stopping') return isStopping(run)
  return run.status === filter
}

function StopSquareIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="8" height="8" rx="1" fill="currentColor" />
    </svg>
  )
}

// Neutral badge with icon and text: never colour alone, and not styled as a
// failure.
function StatusCell({ run }: { run: Run }) {
  if (isStopping(run) || run.status === 'stopped') {
    return (
      <span className="badge badge--not-evaluated">
        <StopSquareIcon />
        {isStopping(run) ? 'Stopping' : runStatusLabels.stopped}
      </span>
    )
  }
  if (runEnding(run) === 'ended_by_user') {
    // Counts as failed; the second line says it was the user's end of a legacy run.
    return (
      <>
        {runStatusLabels.failed}
        <br />
        <span style={{ color: 'var(--ink-faint)', fontSize: '0.875rem' }}>Ended by user (legacy haul)</span>
      </>
    )
  }
  return <Chip tone={statusTone[run.status] ?? 'neutral'}>{runStatusLabels[run.status] ?? run.status}</Chip>
}

const statusTone: Partial<Record<RunStatus, ChipTone>> = {
  completed: 'ok',
  running: 'warn',
  failed: 'bad',
  interrupted: 'warn',
}

// Selected shows "Unknown" for a null/absent count (never captured) and "0"
// only for a captured empty selection (BR-020).
function selectedCountLabel(run: Run): string {
  return run.videos_selected == null ? 'Unknown' : String(run.videos_selected)
}

interface RunFilters {
  from: string
  to: string
  runType: RunType | ''
  status: StatusFilter | ''
}

const emptyFilters: RunFilters = { from: '', to: '', runType: '', status: '' }

// UTC calendar day of a run start, matching the UTC from/to bounds the
// analytics range picker already uses.
function utcDay(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10)
}

export function RunsView() {
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [refreshError, setRefreshError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [filters, setFilters] = useState<RunFilters>(emptyFilters)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const firstRowRef = useRef<HTMLTableRowElement>(null)
  const recoveredRef = useRef(false)
  const { addToast } = useToast()
  const [stopOutcome, setStopOutcome] = useState<StopOutcome | null>(null)
  const stopMessageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    api.listRuns()
      .then((r) => {
        if (cancelled) return
        setRuns(r)
        setFetchError(false)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setFetchError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Persisted-state refresh: while any listed run is stored as running, keep
  // re-reading the run list so a terminal status replaces "running" without
  // user action (ARD-010). A failed background read never clears the list it
  // could not refresh; it surfaces a visible retry instead of implying the
  // data is current.
  // An endable run is saved as running but nothing executes it: it is not progressing.
  const hasRunning = runs.some((r) => r.status === 'running' && r.endable !== true)
  useEffect(() => {
    if (!hasRunning || fetchError) return
    let cancelled = false
    const timer = window.setInterval(() => {
      api.listRuns()
        .then((r) => {
          if (cancelled) return
          setRuns(r)
          setRefreshError(false)
        })
        .catch(() => {
          if (cancelled) return
          setRefreshError(true)
        })
    }, RUN_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [hasRunning, fetchError])

  // Focus the Retry button whenever the view settles into the fetch-error
  // state: on first entry and again after a failed retry re-enables it.
  useEffect(() => {
    if (fetchError && !retrying) retryButtonRef.current?.focus()
  }, [fetchError, retrying])

  // A background refresh failure renders its own alert with a Retry control
  // (see refreshErrorRegion) and deliberately does not move focus; the
  // fetch-error region above keeps its focus-on-entry behavior for full load
  // failures.

  // After a successful retry, move focus to the first run row.
  useEffect(() => {
    if (!recoveredRef.current || loading || fetchError) return
    recoveredRef.current = false
    firstRowRef.current?.focus()
  })

  async function handleRetry() {
    setRetrying(true)
    try {
      const r = await api.listRuns()
      setRuns(r)
      setFetchError(false)
      recoveredRef.current = true
    } catch {
      addToast('Retry failed. Please try again.', 'error')
    } finally {
      setRetrying(false)
    }
  }

  async function handleRefreshRetry() {
    setRefreshing(true)
    try {
      const r = await api.listRuns()
      setRuns(r)
      setRefreshError(false)
    } catch {
      addToast('Refresh failed. Please try again.', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  // Acknowledgements take focus (the Stop button was replaced); refusals do not.
  const stopKind = stopOutcome?.kind
  useEffect(() => {
    if (stopKind === 'accepted' || stopKind === 'already_stopping') stopMessageRef.current?.focus()
  }, [stopKind])

  // Re-read the list so the row shows the saved status, not the press.
  async function handleStopOutcome(outcome: StopOutcome) {
    setStopOutcome(outcome)
    try {
      setRuns(await api.listRuns())
      setRefreshError(false)
    } catch {
      setRefreshError(true)
    }
  }

  function updateFilter<K extends keyof RunFilters>(key: K, value: RunFilters[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const filtersActive =
    filters.from !== '' || filters.to !== '' || filters.runType !== '' || filters.status !== ''

  const visibleRuns = useMemo(() => {
    return runs.filter((r) => {
      if (filters.runType !== '' && r.run_type !== filters.runType) return false
      if (!matchesStatus(r, filters.status)) return false
      const day = utcDay(r.started_at)
      if (filters.from !== '' && day < filters.from) return false
      if (filters.to !== '' && day > filters.to) return false
      return true
    })
  }, [runs, filters])

  if (loading) return <YuLoading>Loading hauls...</YuLoading>

  // The filter region stays visible during a fetch failure, with its controls
  // disabled until a retry succeeds (amendment: View: Run List, fetch-error).
  const filterRegion = (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <div>
          <label className="form-label" htmlFor="runs-filter-from">
            From date
          </label>
          <input
            id="runs-filter-from"
            type="date"
            className="form-input"
            value={filters.from}
            disabled={fetchError}
            onChange={(e) => updateFilter('from', e.target.value)}
          />
        </div>
        <div>
          <label className="form-label" htmlFor="runs-filter-to">
            To date
          </label>
          <input
            id="runs-filter-to"
            type="date"
            className="form-input"
            value={filters.to}
            disabled={fetchError}
            onChange={(e) => updateFilter('to', e.target.value)}
          />
        </div>
        <div>
          <label className="form-label" htmlFor="runs-filter-type">
            Haul type
          </label>
          <select
            id="runs-filter-type"
            className="form-select"
            value={filters.runType}
            disabled={fetchError}
            onChange={(e) => updateFilter('runType', e.target.value as RunFilters['runType'])}
          >
            <option value="">All haul types</option>
            {(Object.keys(runTypeLabels) as RunType[]).map((t) => (
              <option key={t} value={t}>
                {runTypeLabels[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="runs-filter-status">
            Status
          </label>
          <select
            id="runs-filter-status"
            className="form-select"
            value={filters.status}
            disabled={fetchError}
            onChange={(e) => updateFilter('status', e.target.value as RunFilters['status'])}
          >
            <option value="">All statuses</option>
            {(Object.keys(statusFilterLabels) as StatusFilter[]).map((s) => (
              <option key={s} value={s}>
                {statusFilterLabels[s]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p style={{ margin: '8px 0 0', color: 'var(--ink-faint)', fontSize: '0.875rem' }}>
        Format: YYYY-MM-DD
      </p>
    </div>
  )

  const refreshErrorRegion = refreshError && (
    <div
      className="card"
      role="alert"
      aria-live="assertive"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}
    >
      <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--bad-text)' }}>
        Could not refresh haul status. The list below may be out of date.
      </p>
      <button
        type="button"
        className="button"
        onClick={handleRefreshRetry}
        disabled={refreshing}
      >
        {refreshing ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  )

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Hauls</h1>
      </div>
      <YuStage prop="parcels" offline={fetchError} onRetry={handleRetry} haulFailed={haulsListFailedRun(runs) !== null} bubbles={haulsListBubbles(runs)} />
      {filterRegion}
      {fetchError ? (
        <FetchErrorRegion
          ref={retryButtonRef}
          message="Failed to load hauls. Check your connection and try again."
          onRetry={handleRetry}
          retrying={retrying}
        />
      ) : (
        <>
          {refreshErrorRegion}
          {stopOutcome && (
            <StopRunMessage ref={stopMessageRef} outcome={stopOutcome} onDismiss={() => setStopOutcome(null)} />
          )}
          {visibleRuns.length === 0 ? (
            <div className="card empty-state">
              {filtersActive
                ? 'No hauls match the current filters.'
                : 'No hauls yet. Start a processing haul to see results here.'}
            </div>
          ) : (
            <div className="card hauls-list">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Haul</th>
                    <th scope="col">Started</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Delivered</th>
                    <th scope="col">Selected</th>
                    <th scope="col">Evaluated</th>
                    <th scope="col">Picked up</th>
                    <th scope="col">Quota</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRuns.map((r, i) => (
                    <tr key={r.id} ref={i === 0 ? firstRowRef : undefined} tabIndex={i === 0 ? -1 : undefined}>
                      <td data-label="Haul" className="hauls-list__id">{r.id}</td>
                      <td data-label="Started">
                        <Link to={`/runs/${r.id}`}>{formatDateTime(new Date(r.started_at))}</Link>
                      </td>
                      <td data-label="Type">{runTypeLabels[r.run_type] ?? r.run_type}</td>
                      <td data-label="Status">
                        <StatusCell run={r} />
                        {unavailableSummary(r.videos_unavailable) && <small style={{ display: 'block', marginTop: 4 }}>{unavailableSummary(r.videos_unavailable)}</small>}
                      </td>
                      <td data-label="Delivered">{simulationMode(r.run_type) ? '—' : `delivered ${r.videos_accepted}`}</td>
                      <td data-label="Selected">{selectedCountLabel(r)}</td>
                      <td data-label="Evaluated">{r.videos_evaluated ?? '—'}</td>
                      <td data-label="Picked up">{r.videos_discovered}</td>
                      <td data-label="Quota">{r.quota_cost}</td>
                      {/* Below 768px rows stack full width, so the 44px Stop
                          button wraps inside the row at 320px with no clipping. */}
                      <td data-label={canOfferStop(r) ? 'Actions' : undefined}>
                        {canOfferStop(r) && <StopRunControl run={r} onOutcome={handleStopOutcome} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  )
}
