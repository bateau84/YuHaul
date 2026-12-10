import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'
import * as mock from '../api/mock'
import { deferredReasons } from '../types'
import { ApiError } from '../api/core'
import type { Route, Settings } from '../types'

// Async queries resolve as soon as the condition holds; the larger ceiling only
// matters when the machine is loaded. It must stay below testTimeout.
configure({ asyncUtilTimeout: 15000 })

const originalFetch = globalThis.fetch

function parsePath(url: string): { path: string; search: URLSearchParams } {
  const stripped = url.replace(/^https?:\/\/[^/]+/, '')
  const [rawPath, query] = stripped.split('?')
  const path = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath
  return { path, search: new URLSearchParams(query ?? '') }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function routeFromBody(body: string): Omit<Route, 'id' | 'created_at' | 'updated_at'> {
  const parsed = JSON.parse(body) as Route
  const { id: _id, created_at: _created, updated_at: _updated, ...rest } = parsed
  return rest
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (!url.startsWith('/api/') && !url.includes('/api/')) {
    return originalFetch(input, init)
  }

  const { path, search } = parsePath(url)
  const method = init?.method?.toUpperCase() ?? 'GET'

  // Analytics
  if (path === '/api/analytics/channels' && method === 'GET') {
    return jsonResponse({ channels: await mock.listChannels() })
  }
  const channelMatch = path.match(/^\/api\/analytics\/channels\/([^/]+)$/)
  if (channelMatch && method === 'GET') {
    const channel = await mock.getChannel(decodeURIComponent(channelMatch[1]))
    if (!channel) return jsonResponse({ error: 'not found' }, 404)
    return jsonResponse(channel)
  }
  if (path === '/api/analytics/trends' && method === 'GET') {
    return jsonResponse(
      await mock.getTrends(search.get('from') ?? undefined, search.get('to') ?? undefined, search.get('granularity') ?? 'day')
    )
  }
  if (path === '/api/analytics/route-match-rates' && method === 'GET') {
    return jsonResponse(
      await mock.getRouteMatchRates(search.get('from') ?? undefined, search.get('to') ?? undefined, search.get('granularity') ?? 'day')
    )
  }
  if (path === '/api/analytics/quota' && method === 'GET') {
    return jsonResponse(await mock.getQuota())
  }

  // Overview
  if (path === '/api/overview' && method === 'GET') {
    return jsonResponse(await mock.getOverview())
  }

  // Read-only channel scan records (discovery ARS-010): none by default.
  if (method === 'GET' && (path === '/api/errors/sources' || /^\/api\/runs\/\d+\/discovery-source-errors$/.test(path))) {
    return jsonResponse({ items: [], next_before_id: null })
  }

  // Runs
  if (path === '/api/runs' && method === 'GET') {
    const runs = await mock.listRuns()
    return jsonResponse({ runs })
  }
  const runMatch = path.match(/^\/api\/runs\/(\d+)$/)
  if (runMatch && method === 'GET') {
    const run = await mock.getRun(Number(runMatch[1]))
    if (!run) return jsonResponse({ error: 'not found' }, 404)
    return jsonResponse(run)
  }
  if (path === '/api/runs' && method === 'POST') {
    return jsonResponse(await mock.startRun())
  }
  if (path === '/api/runs/dry-run' && method === 'POST') {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    return jsonResponse(await mock.startDryRun(body?.draft_configuration))
  }
  if (path === '/api/runs/replay' && method === 'POST') {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    return jsonResponse(await mock.startReplay(body?.config_version_id))
  }
  if (path === '/api/backtest' && method === 'POST') {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    return jsonResponse(await mock.startBacktest(body?.proposed_configuration))
  }

  // Routes
  if (path === '/api/routes' && method === 'GET') {
    return jsonResponse({ routes: await mock.listRoutes() })
  }
  if (path === '/api/routes' && method === 'POST') {
    const created = await mock.createRoute(routeFromBody(String(init?.body)))
    return jsonResponse(created, 201)
  }
  // Reorder must be matched before the single-route pattern below, whose UUID
  // segment would otherwise also match the literal "reorder".
  if (path === '/api/routes/reorder' && method === 'PUT') {
    const body = JSON.parse(String(init?.body)) as { route_ids: string[] }
    await mock.reorderRoutes(body.route_ids)
    return jsonResponse({ ok: true })
  }
  const routeMatch = path.match(/^\/api\/routes\/([^/]+)$/)
  if (routeMatch) {
    const id = decodeURIComponent(routeMatch[1])
    if (method === 'GET') {
      const route = await mock.getRoute(id)
      if (!route) return jsonResponse({ error: 'not found' }, 404)
      return jsonResponse(route)
    }
    if (method === 'PUT') {
      const updated = await mock.updateRoute(id, routeFromBody(String(init?.body)))
      return jsonResponse(updated)
    }
    if (method === 'DELETE') {
      await mock.deleteRoute(id)
      return new Response(null, { status: 204 })
    }
  }
  if (path === '/api/playlists' && method === 'GET') {
    return jsonResponse(await mock.getSavedPlaylists())
  }
  if (path === '/api/playlists/refresh' && method === 'POST') {
    const { status, body } = await mock.refreshPlaylists()
    return jsonResponse(body, status)
  }

  // Queue
  if (path === '/api/errors' && method === 'GET') {
    return jsonResponse({ errors: await mock.listErrors(search.get('include') ?? 'active') })
  }
  const errorMatch = path.match(/^\/api\/errors\/(\d+)\/(retry|dismiss)$/)
  if (errorMatch && method === 'POST') {
    const id = Number(errorMatch[1])
    const action = errorMatch[2]
    const item = action === 'retry' ? await mock.retryError(id) : await mock.dismissError(id)
    if (!item) return jsonResponse({ error: 'not found' }, 404)
    return jsonResponse(item)
  }
  if (path === '/api/deferred' && method === 'GET') {
    // Same refusals as ARS-017 §7.2.
    const positions = ['after_id', 'before_id', 'page'].filter((k) => search.has(k))
    const num = (k: string) => Number(search.get(k))
    const badNumber = (k: string) => search.has(k) && !(Number.isInteger(num(k)) && num(k) >= 1)
    const page = search.get('page')
    const invalidPage =
      positions.length > 1 ||
      badNumber('after_id') ||
      badNumber('before_id') ||
      badNumber('limit') ||
      (page !== null && page !== 'last' && badNumber('page'))
    if (invalidPage) return jsonResponse({ error: 'invalid page', code: 'invalid_page' }, 400)
    const reason = search.get('reason')
    if (reason !== null && !(deferredReasons as readonly string[]).includes(reason)) {
      return jsonResponse({ error: 'invalid reason', code: 'invalid_reason' }, 400)
    }
    return jsonResponse(
      await mock.listDeferredPage({
        include: search.get('include') ?? 'pending',
        reason: reason ?? undefined,
        limit: search.has('limit') ? num('limit') : undefined,
        afterId: search.has('after_id') ? num('after_id') : undefined,
        beforeId: search.has('before_id') ? num('before_id') : undefined,
        page: page === null ? undefined : page === 'last' ? 'last' : Number(page),
      }),
    )
  }
  const deferredMatch = path.match(/^\/api\/deferred\/(\d+)\/(retry|discard)$/)
  if (deferredMatch && method === 'POST') {
    const id = Number(deferredMatch[1])
    const action = deferredMatch[2]
    const item = action === 'retry' ? await mock.retryDeferred(id) : await mock.discardDeferred(id)
    if (!item) return jsonResponse({ error: 'not found' }, 404)
    return jsonResponse(item)
  }

  // Settings / retention playlists
  if (path === '/api/settings' && method === 'GET') {
    return jsonResponse(await mock.getSettings())
  }
  if (path === '/api/settings' && method === 'PUT') {
    const settings = await mock.updateSettings(JSON.parse(String(init?.body)) as Partial<Settings>)
    return jsonResponse(settings)
  }
  if (path === '/api/settings/duplicate-threshold' && method === 'GET') {
    return jsonResponse(await mock.getDuplicateThreshold())
  }
  if (path === '/api/settings/duplicate-threshold' && method === 'PUT') {
    const body = JSON.parse(String(init?.body)) as { threshold: number }
    await mock.setDuplicateThreshold(body.threshold)
    return jsonResponse({ ok: true })
  }
  if (path === '/api/settings/initial-upload-lookback' && method === 'PUT') {
    try {
      const body = JSON.parse(String(init?.body)) as { value: string }
      return jsonResponse(await mock.setInitialUploadLookback(body.value))
    } catch (err) {
      // A spied mock may reject with a refusal; other failures reject the fetch.
      if (err instanceof ApiError) return jsonResponse({ error: err.message, reason: err.reason }, err.status)
      throw err
    }
  }
  if (path === '/api/settings/retention-playlists' && method === 'GET') {
    return jsonResponse({ playlists: await mock.listRetentionPlaylists() })
  }
  if (path === '/api/settings/retention-playlists' && method === 'POST') {
    const playlist = await mock.createRetentionPlaylist(JSON.parse(String(init?.body)) as { playlist_id: string; playlist_name: string })
    return jsonResponse(playlist, 201)
  }
  const playlistMatch = path.match(/^\/api\/settings\/retention-playlists\/(\d+)$/)
  if (playlistMatch && method === 'DELETE') {
    await mock.deleteRetentionPlaylist(Number(playlistMatch[1]))
    return new Response(null, { status: 204 })
  }

  // Corpus import (ARS-002). The backend is not implemented yet; component
  // tests configure these through ../api/mock. Preview must be matched before
  // the status-by-id pattern below, whose segment would match "preview".
  if (path === '/api/corpus/import/preview' && method === 'POST') {
    const file = (init?.body as FormData | undefined)?.get('file')
    if (!(file instanceof File)) return jsonResponse({ error: 'multipart field "file" is required' }, 400)
    return jsonResponse(await mock.previewCorpusImport(file))
  }
  if (path === '/api/corpus/import' && method === 'POST') {
    const file = (init?.body as FormData | undefined)?.get('file')
    if (!(file instanceof File)) return jsonResponse({ error: 'multipart field "file" is required' }, 400)
    return jsonResponse(await mock.startCorpusImport(file), 202)
  }
  if (path === '/api/corpus/import' && method === 'GET') {
    const state = await mock.getLatestCorpusImport()
    if (!state) return jsonResponse({ error: 'no import state available' }, 404)
    return jsonResponse(state)
  }
  // Reserved literal route (ARS-002): matched before the status-by-id pattern
  // below, whose segment would otherwise treat "metadata" as an import id.
  if (path === '/api/corpus/import/metadata' && method === 'GET') {
    return jsonResponse(await mock.getCorpusImportMetadata())
  }
  const importStatusMatch = path.match(/^\/api\/corpus\/import\/([^/]+)$/)
  if (importStatusMatch && method === 'GET') {
    const state = await mock.getCorpusImportStatus(decodeURIComponent(importStatusMatch[1]))
    if (!state) return jsonResponse({ error: 'import not found' }, 404)
    return jsonResponse(state)
  }
  const importCancelMatch = path.match(/^\/api\/corpus\/import\/([^/]+)\/cancel$/)
  if (importCancelMatch && method === 'POST') {
    const state = await mock.cancelCorpusImport(decodeURIComponent(importCancelMatch[1]))
    if (!state) return jsonResponse({ error: 'import not found' }, 404)
    return jsonResponse(state, 202)
  }

  // Advisories
  if (path === '/api/analytics/advisories' && method === 'GET') {
    return jsonResponse({ advisories: await mock.listAdvisories() })
  }
  const channelAdvisoryMatch = path.match(/^\/api\/analytics\/channels\/([^/]+)\/advisories$/)
  if (channelAdvisoryMatch && method === 'GET') {
    return jsonResponse({ advisories: await mock.listChannelAdvisories(decodeURIComponent(channelAdvisoryMatch[1])) })
  }
  const advisoryActionMatch = path.match(/^\/api\/analytics\/advisories\/(\d+)\/(dismiss|ignore|act)$/)
  if (advisoryActionMatch && method === 'POST') {
    const id = Number(advisoryActionMatch[1])
    const action = advisoryActionMatch[2]
    if (action === 'dismiss') await mock.dismissAdvisory(id)
    else if (action === 'ignore') await mock.ignoreAdvisory(id)
    else await mock.actOnAdvisory(id, 'Reviewed channel on YouTube')
    return new Response(null, { status: 204 })
  }

  // Account
  if (path === '/api/account/status' && method === 'GET') {
    return jsonResponse(await mock.getAccountStatus())
  }
  if (path === '/api/account/' && method === 'DELETE') {
    await mock.disconnectAccount()
    return jsonResponse({ ok: true })
  }

  // Auth
  if (path === '/api/auth/initiate' && method === 'POST') {
    return jsonResponse({ auth_url: 'https://accounts.google.com/oauth/mock', state: 'mock-state' })
  }

  // Config versions
  if (path === '/api/config/versions' && method === 'GET') {
    return jsonResponse({ versions: await mock.listConfigVersions() })
  }
  const versionMatch = path.match(/^\/api\/config\/versions\/(\d+)$/)
  if (versionMatch && method === 'GET') {
    const version = await mock.getConfigVersion(Number(versionMatch[1]))
    if (!version) return jsonResponse({ error: 'not found' }, 404)
    return jsonResponse(version)
  }
  const versionDiffMatch = path.match(/^\/api\/config\/versions\/(\d+)\/diff$/)
  if (versionDiffMatch && method === 'GET') {
    const id = Number(versionDiffMatch[1])
    const compareTo = search.get('compare_to')
    return jsonResponse(await mock.diffConfigVersion(id, compareTo ? Number(compareTo) : undefined))
  }
  const versionRestoreMatch = path.match(/^\/api\/config\/versions\/(\d+)\/restore$/)
  if (versionRestoreMatch && method === 'POST') {
    const id = Number(versionRestoreMatch[1])
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    return jsonResponse(await mock.restoreConfigVersion(id, body.description), 201)
  }

  return jsonResponse({ error: 'not implemented in test mock' }, 501)
}
