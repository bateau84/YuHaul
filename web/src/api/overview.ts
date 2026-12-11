import type { Run } from '../types'
import type { ScheduleStatus } from '../lib/schedule'
import { api } from './core'

export interface Overview {
  last_run: Run | null
  runs_today: number
  quota: {
    daily_limit: number
    consumed_today: number
    remaining: number
    reset_at?: string
  }
  error_count: number
  deferred_count: number
  // The same object GET /api/settings serves (ARS-025 §2); absent from an
  // older server, null when it has no scheduler.
  schedule_status?: ScheduleStatus | null
}

export async function getOverview(): Promise<Overview> {
  return api<Overview>('/api/overview')
}
