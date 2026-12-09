import { useEffect, useState } from 'react'
import { useParams, useNavigate, useMatch, Link } from 'react-router-dom'
import * as api from '../api/client'
import { RouteEditor } from '../components/RouteEditor'
import { useToast } from '../hooks/useToast'
import { blankRoute, routeLabel } from '../lib/route'
import type { Route } from '../types'
import { Chip, YuStage } from '../components/ui'
import { clearSheetDraft, readSheetDraft, saveSheetDraft } from './routeSheetDraft'
import './routes.css'

export function RouteEditorView() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const isNew = useMatch('/routes/new') !== null
  const [route, setRoute] = useState<Route | undefined>()
  const [nextOrder, setNextOrder] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'not-found' | 'network' | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [orderedRoutes, setOrderedRoutes] = useState<Route[]>([])
  const draftKey = isNew ? 'new' : id ?? ''
  // Unsaved edits kept from a test drive; read once per sheet.
  const [kept, setKept] = useState(() => ({ key: draftKey, draft: readSheetDraft(draftKey) }))
  if (kept.key !== draftKey) setKept({ key: draftKey, draft: readSheetDraft(draftKey) })
  const draft = kept.key === draftKey ? kept.draft : undefined
  function forgetDraft() {
    clearSheetDraft(draftKey)
    setKept({ key: draftKey, draft: undefined })
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const routes = await api.listRoutes()
        if (cancelled) return
        const maxOrder = routes.length > 0 ? Math.max(...routes.map((r) => r.evaluation_order)) : 0
        setNextOrder(maxOrder + 1)
        setOrderedRoutes([...routes].sort((a, b) => a.evaluation_order - b.evaluation_order))

        if (!isNew) {
          const r = await api.getRoute(id ?? '')
          if (cancelled) return
          if (r === undefined) {
            setError('not-found')
          } else {
            setRoute(r)
          }
        }
      } catch {
        if (!cancelled) setError('network')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [id, isNew, retryCount])

  const initialRoute = isNew ? blankRoute(nextOrder) : route

  async function handleSave(form: Route) {
    try {
      if (isNew) {
        const created = await api.createRoute(form)
        forgetDraft()
        addToast('New route saved', 'success')
        navigate(`/routes/${created.id}`)
      } else {
        await api.updateRoute(id ?? '', form)
        forgetDraft()
        addToast('Sheet saved', 'success')
        // Stay on the editor after an update so the operator can keep iterating.
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save route', 'error')
    }
  }

  async function handleDelete() {
    if (isNew) return
    try {
      await api.deleteRoute(id ?? '')
      clearSheetDraft(draftKey)
      addToast('Route retired', 'success')
      navigate('/routes')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to delete route', 'error')
    }
  }

  // Test drive (design §9.2, US-010): a dry run of the whole route
  // configuration with this sheet's unsaved form in place of its saved
  // version (or added, for a new route). Nothing is saved. The form is kept in
  // session storage so the person finds their edits when they come back.
  async function handleTestDrive(form: Route) {
    const [saved, threshold] = await Promise.all([api.listRoutes(), api.getDuplicateThreshold()])
    const routes = isNew ? [...saved, form] : saved.map((r) => (r.id === form.id ? form : r))
    const res = await api.startDryRun({ routes, duplicate_threshold: threshold.threshold })
    saveSheetDraft(draftKey, form)
    navigate(`/runs/${res.run_id}`)
  }

  if (loading) return <div className="empty-state">Loading route...</div>

  if (error === 'not-found') {
    return (
      <div className="card empty-state">
        <h1 className="page-title">Route not found</h1>
        <p>The route you are looking for does not exist.</p>
        <Link to="/routes" className="button button--primary" style={{ marginTop: 16 }}>
          Back to Routes
        </Link>
      </div>
    )
  }

  if (error === 'network') {
    return (
      <>
      <div className="page-header">
        <h1 className="page-title">Failed to load route</h1>
      </div>
      <YuStage prop="clipboard-pencil" offline />
      <div className="card empty-state">
        <p>Could not load the route. Please check your connection and try again.</p>
        <button
          type="button"
          className="button button--primary"
          style={{ marginTop: 16 }}
          onClick={() => {
            setError(null)
            setRetryCount((c) => c + 1)
          }}
        >
          Retry
        </button>
      </div>
      </>
    )
  }

  const matchCount = route?.match_count
  return (
    <>
      <div className="page-header">
        <h1 className="page-title">
          {isNew
            ? 'New route'
            : `Delivery sheet · ${routeLabel(route?.name ?? '', route?.id ?? '')}`}
        </h1>
      </div>
      <YuStage
        prop="clipboard-pencil"
        bubbles={
          isNew
            ? [{ text: 'Tell me what to look for and where to take it.' }]
            : matchCount !== undefined
              ? [{ text: `This route has added ${matchCount} ${matchCount === 1 ? 'video' : 'videos'} so far.` }]
              : []
        }
      />
      {orderedRoutes.length > 0 && (
        <nav aria-label="Route order" className="route-order-strip route-order-strip--compact">
          <ol className="route-order-strip__list">
            {orderedRoutes.map((r, i) => {
              const current = !isNew && r.id === route?.id
              return (
                <li key={r.id}>
                  <Link
                    to={`/routes/${r.id}`}
                    className={current ? 'route-order-strip__chip route-order-strip__chip--current' : 'route-order-strip__chip'}
                    aria-current={current ? 'page' : undefined}
                  >
                    <Chip tone={r.is_enabled ? 'ok' : 'neutral'}>
                      {String(i + 1).padStart(2, '0')} · {routeLabel(r.name, r.id)}
                      {!r.is_enabled && ' · Parked'}
                      {r.is_final && ' · Last stop'}
                    </Chip>
                  </Link>
                </li>
              )
            })}
          </ol>
        </nav>
      )}
      {draft && (
        <p className="route-sheet__restored" role="status">
          Your unsaved changes from the test drive are back. They are not saved yet.
        </p>
      )}
      <RouteEditor
        key={isNew ? 'new' : route?.id ?? id}
        route={initialRoute}
        onSave={handleSave}
        draft={draft}
        onCancel={() => {
          clearSheetDraft(draftKey)
          navigate('/routes')
        }}
        onDelete={isNew ? undefined : handleDelete}
        onTestDrive={handleTestDrive}
      />
    </>
  )
}
