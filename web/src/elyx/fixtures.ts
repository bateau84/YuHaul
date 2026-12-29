// Design-time fixtures (Elyx only, never imported by the app). Deterministic
// depot states for the Depot Board, typed with the app's own API types so a
// shape change fails `tsc` and DesignApp.test.tsx instead of drifting.
import type { Overview } from '../api/overview'
import type { Route, RouteDecisionSummary, RouteMatchRate, Run } from '../types'
import type { getAccountStatus } from '../api/account'
import recorded from '../api/__fixtures__/run-112-videos.json'

export const scenarios = ['proud', 'ready', 'hauling', 'needs-you', 'needs-you-account', 'needs-you-schedule', 'out-of-fuel', 'sc-101', 'sc-103', 'ill', 'stuck', 'first-run', 'offline'] as const
export type Scenario = (typeof scenarios)[number]

// A plain response object: Elyx has no global Response constructor.
interface DesignResponse {
  ok: boolean
  status: number
  json: () => Promise<unknown>
  text: () => Promise<string>
}

const routeIds = {
  discoveries: '3f6c1a52-8d4e-4b7a-9c21-5e0d7b9a4f11',
  ambient: '8a2e4d90-1b3c-4f5e-a6d7-2c9b8e0f1a22',
  rotation: 'c5d7e9f1-2a4b-4c6d-8e0f-1a3b5c7d9e33',
  archive: 'e1f3a5b7-c9d1-4e2f-b4a6-8c0d2e4f6a44',
}

function route(id: string, name: string, order: number, extra: Partial<Route> = {}): Route {
  return {
    id,
    name,
    description: '',
    evaluation_order: order,
    is_final: false,
    is_enabled: true,
    condition_composition: 'AND',
    conditions: [],
    actions: [],
    exclusions: [],
    created_at: '2026-06-02T09:00:00Z',
    updated_at: '2026-10-14T09:00:00Z',
    ...extra,
  }
}

const routes: Route[] = [
  route(routeIds.discoveries, 'New Discoveries', 1),
  route(routeIds.ambient, 'Ambient', 2),
  route(routeIds.rotation, 'Rotation', 3, { is_final: true }),
  route(routeIds.archive, 'Lo-fi Archive', 4, { is_enabled: false }),
]

function at(now: Date, hourUtc: number, minute = 0, dayOffset = 0): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset, hourUtc, minute))
  return d.toISOString()
}

// The next hourUtc:00 after now: today if it is still ahead, otherwise tomorrow.
function nextAt(now: Date, hourUtc: number): string {
  return at(now, hourUtc, 0, now.getUTCHours() < hourUtc ? 0 : 1)
}

const haulMinutes = 21

function haul(now: Date, extra: Partial<Run> = {}): Run {
  // Keep the completed haul inside the quota day for the daytime Board.
  const hour = now.getUTCHours() >= 9 ? 8 : 5
  const day = now.getUTCHours() < 6 ? -1 : 0
  return {
    id: 157,
    started_at: at(now, hour, 30, day),
    completed_at: at(now, hour, 30 + haulMinutes, day),
    run_type: 'scheduled',
    status: 'completed',
    videos_discovered: 4,
    videos_selected: 4,
    videos_evaluated: 4,
    videos_accepted: 3,
    videos_rejected: 1,
    videos_excluded: 0,
    videos_deferred: 0,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 2275,
    duration_seconds: haulMinutes * 60,
    interrupt_reason: null,
    ...extra,
  }
}

function decision(r: Route, matched: boolean): RouteDecisionSummary {
  return {
    id: r.id,
    route_id: r.id,
    route_name: r.name,
    route_name_source: 'run_snapshot',
    evaluation_order: r.evaluation_order,
    decision: matched ? 'matched' : 'not_matched',
    causal_exclusion: null,
    action_counts: { succeeded: matched ? 1 : 0, failed: 0, deferred: 0, not_attempted: 0 },
  }
}

// The recorded haul-112 videos with metadata, re-routed onto this depot's
// routes: two for 01 New Discoveries, one for 03 Rotation.
function deliveredVideos() {
  const withTitles = recorded.videos.filter((v) => v.current_local_metadata?.title)
  const matchedRoute = [routeIds.discoveries, routeIds.discoveries, routeIds.rotation]
  return matchedRoute.map((matched, i) => ({
    ...withTitles[i],
    processing_state: 'completed',
    final_outcome: 'accepted',
    route_decisions: routes.filter((r) => r.is_enabled).map((r) => decision(r, r.id === matched)),
  }))
}

// Daily match-rate buckets: 01 and 03 matched today, 02 last matched `quietDays` ago.
function matchRates(now: Date, quietDays = 21): RouteMatchRate[] {
  const bucket = (days: number) => at(now, 0, 0, -days)
  const rate = (r: Route, days: number, matched: number): RouteMatchRate => ({
    bucket: bucket(days),
    route_id: r.id,
    route_name: r.name,
    evaluated: 4,
    matched,
    match_rate: matched / 4,
  })
  return [
    rate(routes[0], 0, 2),
    rate(routes[0], 3, 1),
    rate(routes[1], quietDays, 1),
    rate(routes[1], 0, 0),
    rate(routes[2], 0, 1),
  ]
}

function quotaDay(now: Date, resetHour = 8) {
  const reset = nextAt(now, resetHour)
  return { reset, start: Date.parse(reset) - 86_400_000 }
}

// A full completed haul must fit after the reset. Report impossible clocks
// before installing browser shims as well as for direct fixture readers.
function checkExhaustedDay(now: Date) {
  const { start } = quotaDay(now)
  if (now.getTime() - start < haulMinutes * 60_000) {
    throw new Error(`out-of-fuel needs ${haulMinutes} minutes after the 08:00 UTC reset`)
  }
}

// The clock can be edited independently of the fixed events in these examples.
// Reject an impossible combination before installing shims or returning any API data.
export function checkFixtureClock(scenario: Scenario, now: Date) {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  if (scenario === 'out-of-fuel') checkExhaustedDay(now)
  if (scenario === 'ill' && minutes < 41) throw new Error('ill needs the failure at 00:41 UTC')
  if (scenario === 'stuck' && minutes < 9 * 60) throw new Error('stuck needs the 09:00 UTC haul to have started')
  if (scenario === 'sc-101' && (minutes < 6 * 60 + 2 || minutes >= 9 * 60)) {
    throw new Error('sc-101 needs the completed 06:02 haul before the 09:00 UTC reset')
  }
}

// These fixtures have no off-haul spending and no haul straddles a reset.
// Both API responses must describe the same runs, newest first.
function history(now: Date, runs: Run[], extra: Partial<Overview> = {}, resetHour?: number) {
  const { reset, start } = quotaDay(now, resetHour)
  const spent = runs.reduce((sum, run) => sum + (Date.parse(run.started_at) >= start ? run.quota_cost : 0), 0)
  const overview: Overview = {
    last_run: runs[0] ?? null,
    runs_today: runs.filter(run => run.started_at >= at(now, 0)).length,
    quota: { daily_limit: 10000, consumed_today: spent, remaining: 10000 - spent, reset_at: reset },
    error_count: 0,
    deferred_count: 1,
    schedule_status: {
      state: 'on',
      enabled: true,
      next_run_at: nextAt(now, 17),
      zone: { source: 'saved', name: 'UTC', utc_offset_seconds: 0 },
    },
    ...extra,
  }
  return { overview, runs }
}

interface DepotData {
  overview: Overview | null
  account: AccountStatus
  runs: Run[]
  routes: Route[]
  rates: RouteMatchRate[]
  delivered: ReturnType<typeof deliveredVideos>
}

type AccountStatus = Awaited<ReturnType<typeof getAccountStatus>>
const connected: AccountStatus = { connected: true, authorization_state: 'usable', email: 'depot@example.com' }

function depotData(scenario: Scenario, now: Date): DepotData {
  checkFixtureClock(scenario, now)
  const completed = haul(now)
  const base: DepotData = { ...history(now, [completed]), account: connected, routes, rates: matchRates(now), delivered: deliveredVideos() }
  switch (scenario) {
    case 'proud':
    case 'ready':
      return base
    case 'hauling':
    case 'sc-103': {
      const sc103 = scenario === 'sc-103'
      const running = haul(now, {
        id: sc103 ? 43 : 158,
        started_at: new Date(now.getTime() - 4 * 60_000).toISOString(),
        completed_at: undefined, duration_seconds: undefined, status: 'running', executing: true,
        current_phase: sc103 ? 'duplicate_detection' : 'routing',
        videos_accepted: 0, videos_rejected: 0, videos_evaluated: sc103 ? 0 : 1, quota_cost: 310,
      })
      return { ...base, ...history(now, [running, sc103 ? { ...completed, id: 42 } : completed]) }
    }
    case 'needs-you':
      return { ...base, ...history(now, [completed], { error_count: 2 }) }
    // YouTube stopped accepting the account's access: reconnect (§6.2).
    case 'needs-you-account':
      return { ...base, account: { connected: true, authorization_state: 'reconnect_required', authorization_reason: 'invalid_grant', email: 'depot@example.com' } }
    // Scheduling is on but the saved schedule zone can't be loaded (§6.2, 2026-12-11).
    case 'needs-you-schedule':
      return { ...base, ...history(now, [completed], { schedule_status: { state: 'zone_unavailable', enabled: true, next_run_at: null, zone: { source: 'saved', name: 'Europe/Oslo', utc_offset_seconds: null } } }) }
    case 'out-of-fuel': {
      const exhausted = { ...completed, videos_discovered: 16, videos_selected: 16, videos_deferred: 12, quota_cost: 10000 }
      const { start } = quotaDay(now)
      if (Date.parse(exhausted.started_at) < start) {
        exhausted.started_at = new Date(start).toISOString()
        exhausted.completed_at = new Date(start + haulMinutes * 60_000).toISOString()
      }
      return { ...base, ...history(now, [exhausted], { deferred_count: 12 }) }
    }
    // SC-101 (with date 2026-12-09T08:40:00Z): haul 42 finished at 06:02 with 42 picked
    // up, 3 delivered and 12 deferred when quota ran out; quota resets at 09:00; route 02
    // last matched 14 days ago, so the board warns and Yu stays quiet about it.
    case 'sc-101': {
      const haul42 = haul(now, { id: 42, started_at: at(now, 5, 30), completed_at: at(now, 6, 2), videos_discovered: 42, videos_selected: 42, videos_evaluated: 30, videos_accepted: 3, videos_rejected: 27, videos_deferred: 12, quota_cost: 10000, duration_seconds: 1920 })
      return {
        ...base,
        ...history(now, [haul42], { deferred_count: 12 }, 9),
        // SC-101's board has routes 01 to 03 only: no parked route.
        routes: routes.filter((r) => r.is_enabled),
        rates: matchRates(now, 14),
      }
    }
    // SC-104: the scheduled haul started at 00:35 and failed at 00:41 while discovering.
    case 'ill': {
      const failed = haul(now, { started_at: at(now, 0, 35), completed_at: at(now, 0, 41), duration_seconds: 360, status: 'failed', videos_accepted: 0, videos_rejected: 0, videos_evaluated: 1, quota_cost: 640, current_phase: 'discovery', interrupt_reason: 'diag:v1 phase=discovery operation=discover code=unknown_error' })
      return { ...base, ...history(now, [failed]), delivered: [] }
    }
    case 'stuck': {
      const endable = haul(now, { id: 158, started_at: at(now, 9, 0), completed_at: undefined, duration_seconds: undefined, status: 'running', endable: true, current_phase: 'routing', videos_accepted: 0, videos_rejected: 0, videos_evaluated: 1, quota_cost: 310 })
      return { ...base, ...history(now, [endable, completed]) }
    }
    case 'first-run':
      return { account: connected, ...history(now, [], { deferred_count: 0 }), routes: [], rates: [], delivered: [] }
    case 'offline':
      return { ...base, overview: null }
  }
}

function respond(body: unknown, status = 200): DesignResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

// GET answers for the Board and the layout; anything else is a 501.
export function answer(scenario: Scenario, now: Date, url: string): DesignResponse {
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  const data = depotData(scenario, now)
  if (path === '/api/overview') return data.overview ? respond(data.overview) : respond({ error: 'depot unreachable' }, 503)
  if (path === '/api/runs') return respond({ runs: data.runs })
  if (path === '/api/routes') return respond({ routes: data.routes })
  if (path === '/api/analytics/route-match-rates') {
    return respond({ from: at(now, 0, 0, -29), to: at(now, 0), granularity: 'day', routes: data.rates })
  }
  if (path === '/api/account/status') return respond(data.account)
  const videos = path.match(/^\/api\/runs\/(\d+)\/videos$/)
  if (videos) {
    const list = data.runs.some((r) => r.id === Number(videos[1]) && r.status !== 'running') ? data.delivered : []
    return respond({ videos: list, pagination: { page: 1, page_size: 100, total: list.length, total_pages: 1 } })
  }
  return respond({ error: 'not in the design fixtures' }, 501)
}
