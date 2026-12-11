import type { ChannelsReport, ChannelDetail, TrendBucket, RouteMatchRate, RetentionPlaylist, QuotaBudget, QuotaBreakdown } from '../types'
import { api } from './core'

/** An inclusive range of UTC days (YYYY-MM-DD); omitted means all time. */
export interface FiguresRange {
  from: string
  to: string
}

function rangeQuery(range?: FiguresRange): string {
  return range ? `?${new URLSearchParams({ from: range.from, to: range.to }).toString()}` : ''
}

export async function listChannels(range?: FiguresRange): Promise<ChannelsReport> {
  const data = await api<ChannelsReport>(`/api/analytics/channels${rangeQuery(range)}`)
  return { ...data, channels: data.channels ?? [] }
}

export async function getChannel(id: string, range?: FiguresRange): Promise<ChannelDetail | undefined> {
  try {
    return await api<ChannelDetail>(`/api/analytics/channels/${encodeURIComponent(id)}${rangeQuery(range)}`)
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) {
      return undefined
    }
    throw err
  }
}

export async function getTrends(
  from?: string,
  to?: string,
  granularity = 'day'
): Promise<{ from: string; to: string; granularity: string; buckets: TrendBucket[] }> {
  const params = new URLSearchParams()
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (granularity) params.set('granularity', granularity)
  return api(`/api/analytics/trends?${params.toString()}`)
}

export async function getRouteMatchRates(
  from?: string,
  to?: string,
  granularity = 'day'
): Promise<{ from: string; to: string; granularity: string; routes: RouteMatchRate[] }> {
  const params = new URLSearchParams()
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (granularity) params.set('granularity', granularity)
  const data = await api<{ from: string; to: string; granularity: string; routes: RouteMatchRate[] }>(
    `/api/analytics/route-match-rates?${params.toString()}`
  )
  return { ...data, routes: data.routes ?? [] }
}

// GET /api/analytics/quota (ARS-026): one quota day, already grouped.
export interface QuotaActivity { activity: string; units: number; calls: number }
export interface QuotaOperation {
  operation_type: string
  activity: string
  unit_cost: number
  units: number
  calls: number
  first_at: string | null
  last_at: string | null
}
export interface QuotaUnitsCalls { units: number; calls: number }
export interface QuotaSpender {
  kind: 'haul' | 'outside_haul'
  run_id?: number
  run_type?: string | null
  initiated_by?: string | null
  run_status?: string | null
  activity?: string
  first_at: string | null
  last_at: string | null
  units: number
  calls: number
  failed: QuotaUnitsCalls
  not_recorded: QuotaUnitsCalls
  activities: { activity: string; units: number }[]
}
export interface QuotaOutcome {
  outcome: string
  units: number
  calls: number
  first_at: string | null
  last_at: string | null
  operations: { operation_type: string; http_status: number | null; units: number; calls: number }[]
}
export interface QuotaHour {
  starts_at: string
  activities: QuotaActivity[]
  operations: { operation_type: string; units: number; calls: number }[]
}
export interface QuotaDay {
  date: string
  is_today: boolean
  starts_at: string
  ends_at: string
  reset_zone: string
  limit: number
  limit_basis: 'current'
  units: number
  calls: number
  unplaced_units: number
  first_quota_refusal: { at: string; run_id: number | null } | null
  activities: QuotaActivity[]
  operations: QuotaOperation[]
  spenders: QuotaSpender[]
  outcomes: QuotaOutcome[]
  hours: QuotaHour[]
}
export interface QuotaDaySummary {
  date: string
  starts_at: string
  units: number
  calls: number
  quota_refusals: number
  first_quota_refusal_at: string | null
}
export interface QuotaForecast {
  state: 'scheduling_off' | 'after_reset' | 'no_estimate' | 'fits' | 'tight' | 'not_enough' | (string & {})
  schedule_state: string
  next_haul_at: string | null
  next_haul_after_reset: boolean
  compared_with: 'remaining' | 'limit' | null
  remaining: number
  reset_at: string | null
  estimate: { median: number; min: number; max: number; hauls: number; left_out: number } | null
}
export interface QuotaInsights {
  budget: QuotaBudget
  breakdown: (QuotaBreakdown & { date: string })[]
  day: QuotaDay
  days: QuotaDaySummary[]
  forecast: QuotaForecast | null
}

/** One quota day; no date is today. */
export async function getQuota(date?: string): Promise<QuotaInsights> {
  return api(`/api/analytics/quota${date ? `?${new URLSearchParams({ date }).toString()}` : ''}`)
}

export async function listRetentionPlaylists(): Promise<RetentionPlaylist[]> {
  const data = await api<{ playlists: RetentionPlaylist[] }>('/api/settings/retention-playlists')
  return data.playlists ?? []
}

export async function createRetentionPlaylist(playlist: { playlist_id: string; playlist_name: string }): Promise<RetentionPlaylist> {
  return api<RetentionPlaylist>('/api/settings/retention-playlists', {
    method: 'POST',
    body: JSON.stringify(playlist),
  })
}

export async function deleteRetentionPlaylist(id: number): Promise<void> {
  await api<void>(`/api/settings/retention-playlists/${id}`, { method: 'DELETE' })
}
