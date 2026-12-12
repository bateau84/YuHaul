import { describe, expect, it } from 'vitest'
import {
  accountNeed,
  boardRouteOrder,
  deliveredByRoute,
  lastMatchDays,
  phaseStates,
  quietRoute,
  routeRowStatus,
} from './board'
import type { RouteMatchRate, VideoOutcome } from '../types'

const now = new Date(2026, 11, 9, 8, 40)
const iso = (y: number, m: number, d: number) => new Date(y, m, d).toISOString()
const old = { is_enabled: true, created_at: iso(2026, 0, 1) }

function rate(route_id: string, day: number, matched: number): RouteMatchRate {
  return { bucket: iso(2026, 10, day), route_id, route_name: route_id, evaluated: 5, matched, match_rate: matched / 5 }
}

describe('routeRowStatus (§9.1)', () => {
  it('parks a disabled route whatever else is known', () => {
    expect(routeRowStatus({ route: { ...old, is_enabled: false }, delivered: 3, daysSinceMatch: 1, now })).toEqual({ text: 'PARKED', tone: 'muted' })
  })
  it('is on time when the route delivered in the haul, even without match rates', () => {
    expect(routeRowStatus({ route: old, delivered: 2, daysSinceMatch: undefined, now })?.text).toBe('● ON TIME')
  })
  it('is quiet when it delivered 0 but matched within 14 days', () => {
    expect(routeRowStatus({ route: old, delivered: 0, daysSinceMatch: 13, now })?.text).toBe('○ QUIET')
  })
  it('flags nothing in {d} days from 14 days on', () => {
    expect(routeRowStatus({ route: old, delivered: 0, daysSinceMatch: 14, now })?.text).toBe('▲ NOTHING IN 14 DAYS')
    expect(routeRowStatus({ route: old, delivered: 0, daysSinceMatch: 22, now })).toEqual({ text: '▲ NOTHING IN 22 DAYS', tone: 'warn', narrowHidden: 'NOTHING IN ' })
  })
  it('reads 30+ days for an old route with no match in the window, and quiet for a new one', () => {
    expect(routeRowStatus({ route: old, delivered: 0, daysSinceMatch: null, now })?.text).toBe('▲ NOTHING IN 30+ DAYS')
    expect(routeRowStatus({ route: { ...old, created_at: iso(2026, 11, 1) }, delivered: 0, daysSinceMatch: null, now })?.text).toBe('○ QUIET')
  })
  it('omits QUIET and NOTHING statuses when match rates cannot be read (§12 fallback)', () => {
    expect(routeRowStatus({ route: old, delivered: 0, daysSinceMatch: undefined, now })).toBeNull()
    expect(routeRowStatus({ route: old, delivered: null, daysSinceMatch: undefined, now })).toBeNull()
  })
  it('does not claim a status requiring a known zero when the delivered count is unknown', () => {
    expect(routeRowStatus({ route: old, delivered: null, daysSinceMatch: 2, now })).toBeNull()
  })
})

describe('lastMatchDays', () => {
  it('uses the newest bucket with matched > 0 per route', () => {
    const days = lastMatchDays([rate('a', 20, 1), rate('a', 30, 2), rate('a', 30 + 1, 0), rate('b', 10, 0)], now)
    expect(days.get('a')).toBe(9) // 30 Nov → 9 Dec
    expect(days.has('b')).toBe(false)
  })
})

describe('deliveredByRoute', () => {
  it('counts each delivered video once per matching route', () => {
    const v = (decisions: Array<[string, string]>) =>
      ({ route_decisions: decisions.map(([route_id, decision]) => ({ route_id, decision })) }) as unknown as VideoOutcome
    const counts = deliveredByRoute([
      v([['r1', 'matched'], ['r2', 'not_matched']]),
      v([['r1', 'matched'], ['r3', 'matched']]),
      v([['r2', 'skipped']]),
      v([]),
    ])
    expect(Object.fromEntries(counts)).toEqual({ r1: 2, r3: 1 })
  })
})

describe('quietRoute (second bubble)', () => {
  const routes = [
    { id: 'a', name: 'New Discoveries', is_enabled: true, evaluation_order: 1 },
    { id: 'p', name: 'Parked', is_enabled: false, evaluation_order: 0 },
    { id: 'b', name: 'Ambient', is_enabled: true, evaluation_order: 2 },
  ]
  it('names the first enabled route whose known last match is older than 14 days', () => {
    expect(quietRoute(routes, new Map([['a', 3], ['b', 15], ['p', 40]]))).toEqual({ number: '02', name: 'Ambient', days: 15 })
  })
  it('says nothing at exactly 14 days, for unknown dates, or without match rates', () => {
    expect(quietRoute(routes, new Map([['b', 14]]))).toBeUndefined()
    expect(quietRoute(routes, new Map())).toBeUndefined()
    expect(quietRoute(routes, undefined)).toBeUndefined()
  })
  it('orders enabled routes first, parked last', () => {
    expect(boardRouteOrder(routes).map((r) => r.id)).toEqual(['a', 'b', 'p'])
  })
})

describe('phaseStates', () => {
  it('marks earlier phases done only from a known current phase', () => {
    expect(phaseStates('duplicate_detection')).toEqual(['done', 'done', 'current', 'later', 'later'])
    expect(phaseStates(undefined)).toEqual(['later', 'later', 'later', 'later', 'later'])
    expect(phaseStates('something_new')).toEqual(['later', 'later', 'later', 'later', 'later'])
  })
})

describe('accountNeed', () => {
  it('asks to reconnect only an account that was connected and needs authorizing again', () => {
    expect(accountNeed({ connected: false, authorization_state: 'reconnect_required' })).toBe('reconnect')
    expect(accountNeed({ connected: true, authorization_state: 'reconnect_required' })).toBe('reconnect')
  })
  it('asks to connect an account that is not configured or not connected', () => {
    expect(accountNeed({ connected: false, authorization_state: 'not_configured' })).toBe('connect')
    expect(accountNeed({ connected: false, authorization_state: 'disconnected' })).toBe('connect')
    expect(accountNeed({ connected: false })).toBe('connect')
  })
  it('asks nothing of a usable account or an unknown status', () => {
    expect(accountNeed({ connected: true, authorization_state: 'renewal_unavailable' })).toBeNull()
    expect(accountNeed({ connected: true, authorization_state: 'usable' })).toBeNull()
    expect(accountNeed(null)).toBeNull()
  })
})
