import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Trash2, Edit2, Check, X } from 'lucide-react'
import { DragDropProvider } from '@dnd-kit/react'
import { useSortable } from '@dnd-kit/react/sortable'
import * as api from '../api/client'
import { FetchErrorRegion } from '../components/FetchErrorRegion'
import { useToast } from '../hooks/useToast'
import { RouteReorderHandle } from '../components/RouteEditor'
import { DeleteConfirmDialog } from '../components/DeleteConfirmDialog'
import { shortRouteId, routeLabel } from '../lib/route'
import type { Route, RouteCondition } from '../types'
import { Chip, YuStage } from '../components/ui'
import './routes.css'

const fieldLabels: Record<RouteCondition['field'], string> = {
  title: 'title',
  channel_id: 'channel ID',
  channel_name: 'channel name',
  description: 'description',
  duration_seconds: 'duration',
}

const operatorLabels: Record<RouteCondition['operator'], string> = {
  contains: 'contains',
  equals: 'equals',
  starts_with: 'starts with',
  ends_with: 'ends with',
  matches_regex: 'matches regex',
  greater_than: '>',
  less_than: '<',
  between: 'between',
}

function formatConditionValue(c: RouteCondition): string {
  if (c.operator === 'between') {
    const parts = c.value.split(',')
    const min = parts[0]?.trim() ?? ''
    const max = parts[1]?.trim() ?? ''
    return `${min}–${max}`
  }
  return c.value
}

function conditionSummary(route: Route): string {
  const conditions = route.conditions ?? []
  if (conditions.length === 0) return 'No conditions'
  const parts = conditions.map((c) => {
    const field = fieldLabels[c.field]
    const op = operatorLabels[c.operator]
    const value = formatConditionValue(c)
    return `${field} ${op} ${value}`
  })
  const summary = parts.join(` ${route.condition_composition} `)
  if (summary.length <= 60) return summary
  return `${summary.slice(0, 57)}…`
}

interface RouteChipProps {
  route: Route
  index: number
  total: number
  onMove: (from: number, to: number) => void
  onToggle: (route: Route) => void
  onDelete: (route: Route) => void
  chipRef?: (el: HTMLLIElement | null) => void
  // Another route has the same name: the delete name adds the short ID.
  nameRepeats: boolean
}

/**
 * Index of a route chip within the strip, read from the DOM. dnd-kit moves
 * chips in the DOM while dragging and leaves them in the dropped order, so
 * this is the position the user saw at the moment the drop happened.
 */
function domChipIndex(element: Element | null | undefined): number {
  const chip = element?.closest('[data-route-row]')
  const strip = chip?.closest('[data-route-strip]')
  if (!chip || !strip) return -1
  const chips = Array.from(strip.querySelectorAll<HTMLElement>(':scope > [data-route-row]:not([data-dnd-placeholder])'))
  return chips.indexOf(chip as HTMLLIElement)
}

function RouteChip({ route, index, total, onMove, onToggle, onDelete, chipRef, nameRepeats }: RouteChipProps) {
  const navigate = useNavigate()
  const { ref, handleRef, isDragging, isDropTarget } = useSortable({ id: route.id, index })
  const label = routeLabel(route.name, route.id)
  const classes = ['route-chip']
  if (!route.is_enabled) classes.push('route-chip--parked')
  if (isDragging) classes.push('route-chip--dragging')
  if (isDropTarget) classes.push('route-chip--drop-target')

  return (
    <li
      ref={(el) => {
        ref(el)
        chipRef?.(el)
      }}
      className={classes.join(' ')}
      tabIndex={-1}
      data-route-row
    >
      <div className="route-chip__head">
        <span className="route-chip__number" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <Link to={`/routes/${route.id}`} className="route-chip__name">
          {route.name} <span className="route-short-id">({shortRouteId(route.id)})</span>
        </Link>
        {!route.is_enabled && <Chip tone="neutral" data-marker="parked">Parked</Chip>}
        {route.is_final && <Chip tone="warn" data-marker="last-stop">Last stop</Chip>}
      </div>
      {route.description && <p className="route-chip__desc">{route.description}</p>}
      <p className={(route.conditions ?? []).length === 0 ? 'route-chip__summary route-chip__summary--empty' : 'route-chip__summary'}>
        {conditionSummary(route)}
      </p>
      <p className="route-chip__matches">
        Matches: <span data-field="matches">{route.match_count ?? '—'}</span>
      </p>
      <div className="route-chip__controls">
        <RouteReorderHandle name={label} index={index} total={total} onMove={onMove} handleRef={handleRef} />
        <label
          className="route-chip__toggle"
          aria-label={route.is_enabled ? `Disable route ${label}` : `Enable route ${label}`}
        >
          <span className="switch">
            <span className="switch-track" aria-hidden="true" />
            <input
              type="checkbox"
              role="switch"
              aria-checked={route.is_enabled}
              checked={route.is_enabled}
              onChange={() => onToggle(route)}
            />
            <span className="switch-thumb" aria-hidden="true">
              {route.is_enabled ? <Check size={12} /> : <X size={12} />}
            </span>
          </span>
          <span className={route.is_enabled ? 'route-chip__state route-chip__state--on' : 'route-chip__state route-chip__state--off'}>
            {route.is_enabled ? 'On the road' : 'Parked'}
          </span>
        </label>
        <span className="route-chip__actions">
          <button className="icon-button" onClick={() => navigate(`/routes/${route.id}`)} aria-label={`Edit route ${label}`}>
            <Edit2 size={16} aria-hidden="true" />
          </button>
          <button className="icon-button" onClick={() => onDelete(route)} aria-label={`Delete this route: ${nameRepeats ? label : route.name}…`}>
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </span>
      </div>
    </li>
  )
}

export function RoutesView() {
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [deletingRoute, setDeletingRoute] = useState<Route | null>(null)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const firstRowRef = useRef<HTMLLIElement>(null)
  const emptyActionRef = useRef<HTMLAnchorElement>(null)
  const recoveredRef = useRef(false)
  const focusRowAfterDeleteRef = useRef<number | null>(null)
  const { addToast } = useToast()

  useEffect(() => {
    let cancelled = false
    api.listRoutes()
      .then((r) => {
        if (cancelled) return
        setRoutes(r)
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

  // Focus the Retry button whenever the view settles into the fetch-error
  // state: on first entry and again after a failed retry re-enables it.
  useEffect(() => {
    if (fetchError && !retrying) retryButtonRef.current?.focus()
  }, [fetchError, retrying])

  // After a successful retry, move focus to the first route row (or the
  // "New Route" action when the list is empty).
  useEffect(() => {
    if (!recoveredRef.current || loading || fetchError) return
    recoveredRef.current = false
    const target = firstRowRef.current ?? emptyActionRef.current
    target?.focus()
  })

  // After a delete, focus moves to the row that took the deleted route's place
  // (or the last row when the deleted route was last).
  useEffect(() => {
    const target = focusRowAfterDeleteRef.current
    if (target === null || loading || fetchError) return
    focusRowAfterDeleteRef.current = null
    const rows = document.querySelectorAll<HTMLLIElement>('[data-route-row]')
    const next = rows[Math.min(target, rows.length - 1)] ?? emptyActionRef.current
    next?.focus()
  })

  async function handleRetry() {
    setRetrying(true)
    try {
      const r = await api.listRoutes()
      setRoutes(r)
      setFetchError(false)
      recoveredRef.current = true
    } catch {
      addToast('Retry failed. Please try again.', 'error')
    } finally {
      setRetrying(false)
    }
  }

  async function move(from: number, to: number) {
    if (to < 0 || to >= routes.length) return
    const previous = routes
    const next = routes.map((r) => ({ ...r }))
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    next.forEach((r, i) => (r.evaluation_order = i + 1))
    setRoutes(next)
    try {
      await api.reorderRoutes(next.map((r) => r.id))
      addToast('Route order updated', 'success')
    } catch (err) {
      setRoutes(previous)
      addToast(err instanceof Error ? err.message : 'Failed to update route order', 'error')
    }
  }

  async function toggleEnabled(route: Route) {
    const updated = { ...route, is_enabled: !route.is_enabled }
    const previous = routes
    setRoutes((prev) => prev.map((r) => (r.id === route.id ? updated : r)))
    try {
      const { id: _id, created_at: _created, updated_at: _updated, ...payload } = updated
      await api.updateRoute(route.id, payload)
      addToast(updated.is_enabled ? 'Route enabled' : 'Route disabled', 'success')
    } catch (err) {
      setRoutes(previous)
      addToast(err instanceof Error ? err.message : 'Failed to update route', 'error')
    }
  }

  async function confirmDelete(route: Route) {
    setDeletingRoute(null)
    const deletedIndex = routes.findIndex((r) => r.id === route.id)
    try {
      await api.deleteRoute(route.id)
      if (deletedIndex >= 0) focusRowAfterDeleteRef.current = deletedIndex
      setRoutes((prev) => prev.filter((r) => r.id !== route.id))
      addToast('Route retired', 'success')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to delete route', 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading routes...</div>

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">Routes</h1>
        {fetchError ? (
          // Toolbar stays visible but non-functional until a retry succeeds.
          <button type="button" className="button button--primary" disabled>
            <Plus size={16} aria-hidden="true" /> New route
          </button>
        ) : (
          <Link to="/routes/new" className="button button--primary">
            <Plus size={16} aria-hidden="true" /> New route
          </Link>
        )}
      </div>
      <YuStage
        prop="clipboard"
        offline={fetchError}
        onRetry={handleRetry}
        bubbles={[
          {
            text: `You have ${routes.length} ${routes.length === 1 ? 'route' : 'routes'}. I try them top to bottom; a last-stop route ends the trip.`,
          },
        ]}
      />
      {fetchError ? (
        <FetchErrorRegion
          ref={retryButtonRef}
          message="Failed to load routes. Check your connection and try again."
          onRetry={handleRetry}
          retrying={retrying}
        />
      ) : routes.length === 0 ? (
        <div className="card empty-state">
          <p>No routes yet. Create your first route to start routing videos.</p>
          <Link to="/routes/new" className="button button--primary" style={{ marginTop: 16 }} ref={emptyActionRef}>
            New route
          </Link>
        </div>
      ) : (
        // The route order strip (design §9.2): one chip per route in
        // evaluation order, reordered by drag or by move up / move down.
        <section className="routes-strip" aria-labelledby="route-order-heading">
          <h2 id="route-order-heading" className="sr-only">Routes in evaluation order</h2>
          <DragDropProvider
            onDragEnd={(event) => {
              // Escape (or a canceled sensor) restores the previous order
              // without persisting anything.
              if (event.canceled) return
              const { source } = event.operation
              if (!source) return
              const from = routes.findIndex((r) => r.id === source.id)
              if (from === -1) return
              // dnd-kit leaves the strip in the order it optimistically showed
              // while dragging, so the dropped chip's position in the DOM is
              // the order the user just saw and asked us to save.
              const to = domChipIndex(source.element)
              if (to === -1 || to === from) return
              move(from, to)
            }}
          >
            <ol className="route-order-strip__list route-order-strip__list--full" aria-labelledby="route-order-heading" data-route-strip>
              {routes.map((r, i) => (
                <RouteChip
                  key={r.id}
                  route={r}
                  index={i}
                  total={routes.length}
                  onMove={move}
                  onToggle={toggleEnabled}
                  onDelete={setDeletingRoute}
                  nameRepeats={routes.some((o) => o.id !== r.id && o.name === r.name)}
                  chipRef={i === 0 ? (el) => { firstRowRef.current = el } : undefined}
                />
              ))}
            </ol>
          </DragDropProvider>
        </section>
      )}
      {deletingRoute && (
        <DeleteConfirmDialog
          routeLabel={routeLabel(deletingRoute.name, deletingRoute.id)}
          onCancel={() => setDeletingRoute(null)}
          onConfirm={() => confirmDelete(deletingRoute)}
        />
      )}
    </>
  )
}
