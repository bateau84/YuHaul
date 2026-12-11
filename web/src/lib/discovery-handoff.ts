import type { Run } from '../types'

// Run Detail's "saved and queued" sentence (design: "Discovery Survives
// Temporary YouTube Faults — Copy" §2). Production runs only; null (a
// simulation), absent (an older server) and 0 show nothing.
export function handoffSentence(run: Run): string | null {
  const n = run.discovery_handoff_count
  if (typeof n !== 'number' || n <= 0) return null
  const videos = n === 1 ? '1 video' : `${n} videos`
  const was = n === 1 ? 'was' : 'were'
  const shows = n === 1 ? 'It shows' : 'They show'
  if (run.status === 'failed') {
    return `${videos} found before the failure ${was} saved and queued for a later haul. ${shows} as Not evaluated in this haul.`
  }
  if (run.status === 'interrupted' && run.interrupt_cause === 'time_limit') {
    const skip = n === 1 ? 'skips it' : 'skips them'
    return `${videos} found before the time limit ${was} saved and queued for a later haul. ${shows} as Not evaluated in this haul, and resuming this haul with Haul Now ${skip}.`
  }
  if (run.status === 'completed') {
    const saved = n === 1 ? '1 saved video was' : `${n} saved videos were`
    return `Channel scanning is incomplete: ${saved} queued for a later haul instead of being processed in this one. ${shows} as Not evaluated in this haul.`
  }
  return `${videos} found by this haul ${was} saved and queued for a later haul. ${shows} as Not evaluated in this haul.`
}
