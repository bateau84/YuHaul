// Mock GET /api/analytics/quota (ARS-026 shape) for mock mode and tests: the
// ADR-047 example day, placed relative to `now` so "today" is always the
// quota day in progress. Hours are whole UTC hours from the day's start.
import type { QuotaDay, QuotaDaySummary, QuotaForecast, QuotaInsights, QuotaSpender } from './analytics'

export interface MockQuotaOptions {
  limit?: number
  // Units already used today (the example day's 792 by default; 0 = nothing).
  used?: 'example' | 'none' | 'out'
  forecast?: Partial<QuotaForecast>
  // Hours in the quota day (23 or 25 on a daylight-saving change day).
  hours?: number
}

const H = 3600_000
const iso = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')

function label(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** The quota day containing now: starts at 08:00 UTC (midnight Pacific in winter). */
function dayStart(now: Date): number {
  const d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8)
  return now.getTime() >= d ? d : d - 24 * H
}

function emptyDay(start: number, hours: number, limit: number, isToday: boolean): QuotaDay {
  return {
    date: label(start), is_today: isToday, starts_at: iso(start), ends_at: iso(start + hours * H),
    reset_zone: 'America/Los_Angeles', limit, limit_basis: 'current', units: 0, calls: 0, unplaced_units: 0,
    first_quota_refusal: null,
    activities: ['discovery', 'delivery', 'playlist_list', 'other'].map((activity) => ({ activity, units: 0, calls: 0 })),
    operations: [], spenders: [], outcomes: [],
    hours: Array.from({ length: hours }, (_, k) => ({ starts_at: iso(start + k * H), activities: [], operations: [] })),
  }
}

function spender(kind: 'haul' | 'outside_haul', first: number, last: number, units: number, calls: number, extra: Partial<QuotaSpender>): QuotaSpender {
  return {
    kind, first_at: iso(first), last_at: iso(last), units, calls,
    failed: { units: 0, calls: 0 }, not_recorded: { units: 0, calls: 0 }, activities: [], ...extra,
  }
}

/** The ADR-047 example spending, placed from the day's start. */
function exampleDay(start: number, hours: number, limit: number, isToday: boolean): QuotaDay {
  const d = emptyDay(start, hours, limit, isToday)
  const t = (h: number, m = 0, s = 0) => start + h * H + m * 60_000 + s * 1000
  d.units = 792
  d.calls = 157
  d.activities = [
    { activity: 'discovery', units: 140, calls: 140 },
    { activity: 'delivery', units: 650, calls: 13 },
    { activity: 'playlist_list', units: 2, calls: 2 },
    { activity: 'other', units: 0, calls: 0 },
  ]
  d.operations = [
    { operation_type: 'playlist_items_insert', activity: 'delivery', unit_cost: 50, units: 650, calls: 13, first_at: iso(t(1, 13, 2)), last_at: iso(t(3, 2, 40)) },
    { operation_type: 'playlist_items_list', activity: 'discovery', unit_cost: 1, units: 120, calls: 120, first_at: iso(t(1, 12, 5)), last_at: iso(t(3, 1)) },
    { operation_type: 'videos_list', activity: 'discovery', unit_cost: 1, units: 20, calls: 20, first_at: iso(t(1, 12, 30)), last_at: iso(t(3, 1, 30)) },
    { operation_type: 'playlists_list', activity: 'playlist_list', unit_cost: 1, units: 2, calls: 2, first_at: iso(t(0, 42, 10)), last_at: iso(t(0, 42, 11)) },
  ]
  d.spenders = [
    spender('outside_haul', t(0, 42, 10), t(0, 42, 11), 2, 2, { activity: 'playlist_list', activities: [{ activity: 'playlist_list', units: 2 }] }),
    spender('haul', t(1, 12, 5), t(1, 15, 40), 471, 81, {
      run_id: 112, run_type: 'manual', initiated_by: 'run_now', run_status: 'completed',
      failed: { units: 54, calls: 5 }, not_recorded: { units: 68, calls: 68 },
      activities: [{ activity: 'discovery', units: 71 }, { activity: 'delivery', units: 400 }],
    }),
    spender('haul', t(3, 0), t(3, 2, 40), 319, 74, {
      run_id: 113, run_type: 'scheduled', initiated_by: 'schedule', run_status: 'completed',
      not_recorded: { units: 69, calls: 69 },
      activities: [{ activity: 'discovery', units: 69 }, { activity: 'delivery', units: 250 }],
    }),
  ]
  d.outcomes = [
    { outcome: 'success', units: 601, calls: 15, first_at: iso(t(0, 42, 10)), last_at: iso(t(3, 2, 40)), operations: [{ operation_type: 'playlist_items_insert', http_status: 200, units: 600, calls: 12 }, { operation_type: 'playlists_list', http_status: 200, units: 1, calls: 1 }] },
    { outcome: 'transient', units: 53, calls: 4, first_at: iso(t(1, 13)), last_at: iso(t(1, 15, 40)), operations: [{ operation_type: 'playlist_items_insert', http_status: 500, units: 50, calls: 1 }, { operation_type: 'playlist_items_list', http_status: 503, units: 3, calls: 3 }] },
    { outcome: 'permanent', units: 1, calls: 1, first_at: iso(t(1, 14)), last_at: iso(t(1, 14)), operations: [{ operation_type: 'videos_list', http_status: 400, units: 1, calls: 1 }] },
    { outcome: 'not_recorded', units: 137, calls: 137, first_at: iso(t(1, 12, 5)), last_at: iso(t(3, 1, 30)), operations: [{ operation_type: 'playlist_items_list', http_status: null, units: 117, calls: 117 }, { operation_type: 'videos_list', http_status: null, units: 19, calls: 19 }, { operation_type: 'playlists_list', http_status: null, units: 1, calls: 1 }] },
  ]
  d.hours[0] = { starts_at: iso(t(0)), activities: [{ activity: 'playlist_list', units: 2, calls: 2 }], operations: [{ operation_type: 'playlists_list', units: 2, calls: 2 }] }
  d.hours[1] = { starts_at: iso(t(1)), activities: [{ activity: 'discovery', units: 71, calls: 71 }, { activity: 'delivery', units: 400, calls: 9 }], operations: [{ operation_type: 'playlist_items_insert', units: 400, calls: 9 }, { operation_type: 'playlist_items_list', units: 60, calls: 60 }, { operation_type: 'videos_list', units: 11, calls: 11 }] }
  d.hours[3] = { starts_at: iso(t(3)), activities: [{ activity: 'discovery', units: 69, calls: 69 }, { activity: 'delivery', units: 250, calls: 4 }], operations: [{ operation_type: 'playlist_items_insert', units: 250, calls: 4 }, { operation_type: 'playlist_items_list', units: 60, calls: 60 }, { operation_type: 'videos_list', units: 9, calls: 9 }] }
  return d
}

function outDay(start: number, hours: number, limit: number, isToday: boolean): QuotaDay {
  const d = exampleDay(start, hours, limit, isToday)
  const refusedAt = start + 6 * H + 12 * 60_000 + 31_000
  d.units = limit
  d.activities = [
    { activity: 'discovery', units: 1200, calls: 1200 },
    { activity: 'delivery', units: limit - 1200, calls: Math.round((limit - 1200) / 50) },
    { activity: 'playlist_list', units: 0, calls: 0 },
    { activity: 'other', units: 0, calls: 0 },
  ]
  d.first_quota_refusal = { at: iso(refusedAt), run_id: 105 }
  d.outcomes = [...d.outcomes, { outcome: 'quota', units: 3, calls: 3, first_at: iso(refusedAt), last_at: iso(refusedAt + 60_000), operations: [{ operation_type: 'playlist_items_insert', http_status: 403, units: 3, calls: 3 }] }]
  d.hours[6] = { starts_at: iso(start + 6 * H), activities: [{ activity: 'discovery', units: 1059, calls: 1059 }, { activity: 'delivery', units: limit - 1200 - 650 + 3, calls: 10 }], operations: [{ operation_type: 'playlist_items_insert', units: limit - 1850 + 3, calls: 10 }] }
  d.spenders = [...d.spenders, spender('haul', start + 6 * H, refusedAt + 60_000, limit - 792, 1200, {
    run_id: 105, run_type: 'scheduled', initiated_by: 'schedule', run_status: 'completed',
    failed: { units: 3, calls: 3 }, activities: [{ activity: 'discovery', units: 1059 }, { activity: 'delivery', units: limit - 792 - 1059 }],
  })]
  return d
}

export function buildQuotaInsights(now: Date, date?: string | null, o: MockQuotaOptions = {}): QuotaInsights {
  const limit = o.limit ?? 10_000
  const start = dayStart(now)
  const hours = o.hours ?? 24
  const todayLabel = label(start)
  const days: QuotaDaySummary[] = Array.from({ length: 14 }, (_, i) => {
    const s = start - (13 - i) * 24 * H
    const units = i === 13 ? (o.used === 'none' ? 0 : o.used === 'out' ? limit : 792) : i === 10 ? limit : i === 0 ? 0 : 300 + ((i * 137) % 900)
    const refused = i === 10 || (i === 13 && o.used === 'out')
    return {
      date: label(s), starts_at: iso(s), units, calls: units, quota_refusals: refused ? 3 : 0,
      first_quota_refusal_at: refused ? iso(s + 6 * H + 12 * 60_000 + 31_000) : null,
    }
  })
  const chosen = date && days.some((d) => d.date === date) ? date : todayLabel
  const isToday = chosen === todayLabel
  const chosenStart = start - (13 - days.findIndex((d) => d.date === chosen)) * 24 * H
  let day: QuotaDay
  if (isToday) {
    day = o.used === 'none' ? emptyDay(start, hours, limit, true) : o.used === 'out' ? outDay(start, hours, limit, true) : exampleDay(start, hours, limit, true)
  } else if (days.find((d) => d.date === chosen)!.quota_refusals > 0) {
    day = outDay(chosenStart, 24, limit, false)
  } else if (days.find((d) => d.date === chosen)!.units === 0) {
    day = emptyDay(chosenStart, 24, limit, false)
  } else {
    day = exampleDay(chosenStart, 24, limit, false)
  }
  const used = days[13].units
  const remaining = Math.max(0, limit - used)
  const resetAt = iso(start + hours * H)
  const forecast: QuotaForecast | null = isToday
    ? {
        state: 'fits', schedule_state: 'on', next_haul_at: iso(Math.max(now.getTime() + 2 * H, start + 9 * H)),
        next_haul_after_reset: false, compared_with: 'remaining', remaining, reset_at: resetAt,
        estimate: { median: 400, min: 288, max: 905, hauls: 7, left_out: 1 },
        ...o.forecast,
      }
    : null
  return {
    budget: { daily_limit: limit, consumed_today: used, remaining, reset_at: resetAt },
    breakdown: isToday ? day.operations.map((o) => ({ date: todayLabel, operation_type: o.operation_type, units_consumed: o.units, call_count: o.calls })) : [],
    day,
    days,
    forecast,
  }
}
