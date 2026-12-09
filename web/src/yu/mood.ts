// Yu's mood is a truthful summary of system state (Depot Board design §6.2).
// It never depends on the time of day: night is a sky, not a mood.

export const moods = ['offline', 'needs-you', 'stuck', 'hauling', 'out-of-fuel', 'proud', 'ready'] as const
export type Mood = (typeof moods)[number]

export const moodLabels: Record<Mood, string> = {
  offline: "can't reach the depot",
  'needs-you': 'needs you',
  stuck: 'stuck',
  hauling: 'hauling',
  'out-of-fuel': 'out of fuel',
  proud: 'proud',
  ready: 'ready',
}

export interface MoodInput {
  // The page's main data request failed.
  offline?: boolean
  // Authorization state is known and not usable.
  accountNeedsReconnect?: boolean
  errorCount?: number
  // The latest haul is saved as running but is endable (nothing executes it).
  latestRunEndable?: boolean
  // The last Haul Now was refused with resume_unavailable.
  resumeUnavailable?: boolean
  // A production haul is executing (status running, not endable).
  productionRunExecuting?: boolean
  quotaRemaining?: number
  // The latest finished haul delivered ≥ 1 video and this browser has not yet
  // shown it as proud. Only the Board decides this.
  proudEligible?: boolean
}

export function selectMood(input: MoodInput): Mood {
  if (input.offline) return 'offline'
  if (input.accountNeedsReconnect || (input.errorCount ?? 0) > 0) return 'needs-you'
  if (input.latestRunEndable || input.resumeUnavailable) return 'stuck'
  if (input.productionRunExecuting) return 'hauling'
  if (input.quotaRemaining === 0) return 'out-of-fuel'
  if (input.proudEligible) return 'proud'
  return 'ready'
}

// Mood inputs available from GET /api/overview alone.
export interface OverviewLike {
  last_run: { status: string; endable?: boolean | null; run_type?: string } | null
  quota: { remaining: number }
  error_count: number
}

export function moodInputFromOverview(o: OverviewLike): MoodInput {
  const run = o.last_run
  const running = run?.status === 'running'
  return {
    errorCount: o.error_count,
    latestRunEndable: running && run?.endable === true,
    productionRunExecuting:
      running && run?.endable !== true && (run?.run_type === 'scheduled' || run?.run_type === 'manual'),
    quotaRemaining: o.quota.remaining,
  }
}

const PROUD_KEY = 'yuhaul.yu.proud-seen-run'

// True when this browser has not yet shown `runId` as proud.
export function proudNotYetShown(runId: number): boolean {
  try {
    return localStorage.getItem(PROUD_KEY) !== String(runId)
  } catch {
    return false
  }
}

export function markProudShown(runId: number): void {
  try {
    localStorage.setItem(PROUD_KEY, String(runId))
  } catch {
    // Storage unavailable: Yu simply is not proud next time either.
  }
}
