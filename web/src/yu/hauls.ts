// Yu's bubbles on the Hauls pages (Depot Board design §7). Real data only.
import type { Run } from '../types'
import type { BubbleData } from './speech'
import { simulationMode } from '../lib/outcome'

// "The latest one {status phrase}." Endable and stopping runs are told apart
// from executing ones, as the admin design requires.
export function haulStatusPhrase(run: Pick<Run, 'status' | 'endable' | 'stop_requested_at'>): string {
  switch (run.status) {
    case 'running':
      if (run.endable === true) return 'is marked as running, but nothing is executing it'
      if (run.stop_requested_at) return 'is stopping'
      return 'is on the road'
    case 'completed':
      return 'finished'
    case 'failed':
      return 'failed'
    case 'interrupted':
      return 'was interrupted'
    case 'stopped':
      return 'was stopped'
    default:
      return 'has an unknown status'
  }
}

function latest(runs: ReadonlyArray<Run>): Run | undefined {
  let best: Run | undefined
  for (const r of runs) {
    if (!best || new Date(r.started_at).getTime() > new Date(best.started_at).getTime()) best = r
  }
  return best
}

export function haulsListBubbles(runs: ReadonlyArray<Run>): BubbleData[] {
  const last = latest(runs)
  if (!last) return []
  const n = runs.length
  return [{ text: `${n} ${n === 1 ? 'haul' : 'hauls'} so far. The latest one ${haulStatusPhrase(last)}.` }]
}

// Haul detail: counts, or the live phase sentence while the haul executes.
export function haulDetailBubbles(run: Run, executing: boolean, phaseLabel: string | undefined): BubbleData[] {
  if (executing) {
    return [{ text: phaseLabel ? `Haul ${run.id} is on the road: ${phaseLabel}.` : `Haul ${run.id} is on the road.` }]
  }
  // A simulation's results are hypothetical (admin design: simulation labels).
  if (simulationMode(run.run_type)) {
    return [{ text: `Haul ${run.id}: ${run.videos_discovered} picked up, ${run.videos_accepted} hypothetical delivered. Nothing was added to a playlist.` }]
  }
  return [{ text: `Haul ${run.id}: ${run.videos_discovered} picked up, ${run.videos_accepted} delivered.` }]
}
