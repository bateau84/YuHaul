// Departures board derivations (Depot Board design §9.1 and §12). Pure
// functions: the Board view fetches, these decide what each row says.
import type { BoardStatusTone } from '../components/ui'
import type { Route, RouteMatchRate, Run, VideoOutcome } from '../types'

const DAY_MS = 86_400_000
// A route that last matched this many days ago or more is flagged. The design's
// own examples (§1, SC-101) show "NOTHING IN 14 DAYS" at exactly 14 days.
export const QUIET_LIMIT_DAYS = 14
// The match-rate window the Board asks for (daily buckets).
export const MATCH_WINDOW_DAYS = 30

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

// Whole local days between the day of `iso` and the day of `now`.
export function daysBetween(iso: string, now: Date): number | null {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  return Math.max(0, Math.round((startOfLocalDay(now) - startOfLocalDay(t)) / DAY_MS))
}

// Days since each route's newest bucket with matched > 0. A route with no
// such bucket in the window is absent from the map.
export function lastMatchDays(rates: ReadonlyArray<RouteMatchRate>, now: Date): Map<string, number> {
  const newest = new Map<string, string>()
  for (const r of rates) {
    if (!(r.matched > 0)) continue
    const prev = newest.get(r.route_id)
    if (prev === undefined || new Date(r.bucket).getTime() > new Date(prev).getTime()) newest.set(r.route_id, r.bucket)
  }
  const out = new Map<string, number>()
  for (const [id, bucket] of newest) {
    const d = daysBetween(bucket, now)
    if (d !== null) out.set(id, d)
  }
  return out
}

// Delivered videos per route in one haul: each accepted video counts once for
// every route that matched it.
export function deliveredByRoute(videos: ReadonlyArray<Pick<VideoOutcome, 'route_decisions'>>): Map<string, number> {
  const out = new Map<string, number>()
  for (const v of videos) {
    const ids = new Set((v.route_decisions ?? []).filter((d) => d.decision === 'matched').map((d) => d.route_id))
    for (const id of ids) out.set(id, (out.get(id) ?? 0) + 1)
  }
  return out
}

export interface RouteRowStatus {
  text: string
  tone: BoardStatusTone
  // Words visually hidden at 480 px and narrower but still read (§9.1 "The phone fold").
  narrowHidden?: string
}

export interface RouteStatusInput {
  route: Pick<Route, 'is_enabled' | 'created_at'>
  // Delivered in the latest haul; null when it could not be read.
  delivered: number | null
  // undefined: match rates could not be read. Otherwise the days since the
  // last match, or null when the route has no match in the window.
  daysSinceMatch: number | null | undefined
  now: Date
}

// The §9.1 status for one route row, or null when the data cannot support one.
export function routeRowStatus({ route, delivered, daysSinceMatch, now }: RouteStatusInput): RouteRowStatus | null {
  if (!route.is_enabled) return { text: 'PARKED', tone: 'muted' }
  if (delivered !== null && delivered > 0) return { text: '● ON TIME', tone: 'ok' }
  if (delivered === null) return null
  // Without match rates the Board shows only the haul's count (§12).
  if (daysSinceMatch === undefined) return null
  if (daysSinceMatch === null) {
    const age = daysBetween(route.created_at, now)
    if (age !== null && age > QUIET_LIMIT_DAYS) return { text: `▲ NOTHING IN ${MATCH_WINDOW_DAYS}+ DAYS`, tone: 'warn', narrowHidden: 'NOTHING IN ' }
    return { text: '○ QUIET', tone: 'muted' }
  }
  if (daysSinceMatch >= QUIET_LIMIT_DAYS) return { text: `▲ NOTHING IN ${daysSinceMatch} DAYS`, tone: 'warn', narrowHidden: 'NOTHING IN ' }
  return { text: '○ QUIET', tone: 'muted' }
}

// Production hauls deliver; test drives, replays and backtests are simulations
// and never count as deliveries (§9.1, §6.2).
export function isProductionRun(run: Pick<Run, 'run_type'>): boolean {
  return run.run_type === 'scheduled' || run.run_type === 'manual'
}

export function isFinishedProductionRun(run: Pick<Run, 'run_type' | 'status'>): boolean {
  return isProductionRun(run) && run.status !== 'running'
}

// The newest finished production haul, or null when there is none.
export function latestFinishedProduction<T extends Pick<Run, 'run_type' | 'status' | 'started_at'>>(runs: ReadonlyArray<T>): T | null {
  let best: T | null = null
  for (const r of runs) {
    if (!isFinishedProductionRun(r)) continue
    if (!best || new Date(r.started_at).getTime() > new Date(best.started_at).getTime()) best = r
  }
  return best
}

// Two-digit route number in evaluation order among enabled routes ("01").
export function routeNumber(index: number): string {
  return String(index + 1).padStart(2, '0')
}

// Enabled routes in evaluation order, then parked routes (listed last).
export function boardRouteOrder<T extends Pick<Route, 'is_enabled' | 'evaluation_order'>>(routes: ReadonlyArray<T>): T[] {
  const byOrder = [...routes].sort((a, b) => a.evaluation_order - b.evaluation_order)
  return [...byOrder.filter((r) => r.is_enabled), ...byOrder.filter((r) => !r.is_enabled)]
}

// Yu's second bubble (§6.3): the first enabled route whose last match is a
// known date older than 14 days. A route with no match in the window has no
// date, so Yu says nothing about it.
export function quietRoute(
  routes: ReadonlyArray<Pick<Route, 'id' | 'name' | 'is_enabled' | 'evaluation_order'>>,
  days: Map<string, number> | undefined,
): { number: string; name: string; days: number } | undefined {
  if (!days) return undefined
  const enabled = boardRouteOrder(routes).filter((r) => r.is_enabled)
  for (let i = 0; i < enabled.length; i++) {
    const d = days.get(enabled[i].id)
    if (d !== undefined && d > QUIET_LIMIT_DAYS) return { number: routeNumber(i), name: enabled[i].name, days: d }
  }
  return undefined
}

// What the YouTube account needs from the person (design §6.2), or null when
// it is usable or its status is unknown. Only an account that must authorize
// again is reconnected; one that is not configured or not connected is
// connected for the first time.
export type AccountNeed = 'connect' | 'reconnect'

export function accountNeed(status: { connected: boolean; authorization_state?: string } | null | undefined): AccountNeed | null {
  if (!status) return null
  if (status.authorization_state === 'reconnect_required') return 'reconnect'
  if (!status.connected) return 'connect'
  return null
}

// Phase list for the active-haul region (§9.1), in its fixed order.
export const haulPhases = [
  { key: 'discovery', label: 'picking up' },
  { key: 'exclusion', label: 'no-entry check' },
  { key: 'duplicate_detection', label: 'duplicate check' },
  { key: 'routing', label: 'routes' },
  { key: 'action_execution', label: 'playlists' },
] as const

export type PhaseState = 'done' | 'current' | 'later'

// A phase is completed only when the reported phase is later in the fixed
// order. An unknown phase marks nothing done or current.
export function phaseStates(current: string | undefined): PhaseState[] {
  const at = haulPhases.findIndex((p) => p.key === current)
  return haulPhases.map((_, i) => (at < 0 ? 'later' : i < at ? 'done' : i === at ? 'current' : 'later'))
}
