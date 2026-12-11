// Yu's bubbles on the Hauls pages (Depot Board design §7). Real data only.
import type { Run } from '../types'
import type { BubbleData } from './speech'
import { simulationMode } from '../lib/outcome'
import { failureSentence } from '../lib/failure-reason'
import { runEnding } from '../lib/run-ending'
import { failureWhere, phaseWords, runFailureCase } from '../lib/run-failure'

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

// The latest haul the Hauls list bubble names, when it is saved as failed:
// the list's Yu is then Ill (§6.2).
export function haulsListFailedRun(runs: ReadonlyArray<Run>): Run | null {
  const last = latest(runs)
  return last?.status === 'failed' ? last : null
}

export function haulsListBubbles(runs: ReadonlyArray<Run>): BubbleData[] {
  const last = latest(runs)
  if (!last) return []
  const n = runs.length
  const text = `${n} ${n === 1 ? 'haul' : 'hauls'} so far. The latest one ${haulStatusPhrase(last)}.`
  return [last.status === 'failed' ? { text, actions: [openHaul(last)] } : { text }]
}

// ---- Ill (§6.3, 2026-12-11): only from the haul's saved record. ----

// "haul 109", or the simulation's own name ("test drive 109").
function haulName(run: Pick<Run, 'id' | 'run_type'>): string {
  return `${(simulationMode(run.run_type) ?? 'haul').toLowerCase()} ${run.id}`
}
const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function openHaul(run: Pick<Run, 'id' | 'run_type'>) {
  return { label: `Open ${haulName(run)}`, to: `/runs/${run.id}` }
}

// The Run Detail failure region's heading; [Read why] moves focus there.
export const HAUL_FAILED_HEADING_ID = 'haul-failed'
const readWhy = { label: 'Read why', href: `#${HAUL_FAILED_HEADING_ID}` }

// A haul the person discarded or marked as ended: said as such, never as a fault.
function endedByPerson(run: Run): BubbleData | null {
  const name = haulName(run)
  switch (runEnding(run)) {
    case 'discarded_by_user':
      return { text: `You discarded ${name}, so it's saved as failed and won't be resumed. Its unfinished videos went to the holding bay.` }
    case 'ended_by_user':
      return { text: `You marked ${name} as ended, so it's saved as failed. It was an older haul that nothing was executing.` }
    default:
      return null
  }
}

// "Haul {id} failed while {where}." from the admitted reason, else the last
// recorded phase (which is where it last reported progress, not proof).
function whereText(run: Run): string {
  const name = capitalised(haulName(run))
  const where = failureWhere(run.interrupt_reason)
  if (where) return `${name} failed while ${where}.`
  const phase = phaseWords(run.current_phase)
  if (phase) return `${name} failed. The last recorded step was ${phase}.`
  return `${name} failed. I don't know which step it was on.`
}

function reasonBubble(run: Run): BubbleData {
  const c = runFailureCase(run)
  switch (c.kind) {
    case 'specific':
      return { text: failureSentence(c.message, { kind: 'own' }), actions: [readWhy] }
    case 'unidentified':
      return { text: "I couldn't tell what went wrong.", actions: [readWhy] }
    case 'withheld':
      return { text: "A reason was recorded, but it can't be shown safely here.", actions: [readWhy] }
    case 'none':
      return { text: 'No reason was recorded for this failure.' }
  }
}

// Haul detail of a failed haul: where it failed, then why as far as known.
export function illBubbles(run: Run): BubbleData[] {
  const ended = endedByPerson(run)
  return ended ? [ended] : [{ text: whereText(run) }, reasonBubble(run)]
}

// The Board's one Ill bubble.
export function illBoardBubble(run: Run): BubbleData {
  return { ...(endedByPerson(run) ?? { text: whereText(run) }), actions: [openHaul(run)] }
}

// A Journey of a failed haul: the lead before the video's own sentence.
export function illJourneyLead(run: Pick<Run, 'id' | 'run_type'>): BubbleData {
  return { text: `This video is from ${haulName(run)}, which failed.`, actions: [openHaul(run)] }
}

// Haul detail: counts, the live phase sentence while the haul executes, or
// the Ill bubbles for a failed haul (the count strip shows its counts).
export function haulDetailBubbles(run: Run, executing: boolean, phaseLabel: string | undefined): BubbleData[] {
  if (executing) {
    return [{ text: phaseLabel ? `Haul ${run.id} is on the road: ${phaseLabel}.` : `Haul ${run.id} is on the road.` }]
  }
  if (run.status === 'failed') return illBubbles(run)
  // A simulation's results are hypothetical (admin design: simulation labels).
  if (simulationMode(run.run_type)) {
    return [{ text: `Haul ${run.id}: ${run.videos_discovered} picked up, ${run.videos_accepted} hypothetical delivered. Nothing was added to a playlist.` }]
  }
  return [{ text: `Haul ${run.id}: ${run.videos_discovered} picked up, ${run.videos_accepted} delivered.` }]
}
