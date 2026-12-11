// Why a haul failed, as far as its saved record says (admin design “Run Detail —
// Why a Haul Failed”). Shared by the Run Detail failure region and Yu's Ill
// bubbles, so both tell the four cases apart the same way.
import type { Run } from '../types'
import { parseDiag } from './failure-reason'

// Decided in this order. The server sets failure_reason_unavailable for an
// admitted unknown_error too (ARS-019: no cause detail), so the reason is
// checked before the flag: the flag alone means withheld.
export type FailureCase =
  | { kind: 'specific'; message: string }
  | { kind: 'unidentified'; message: string }
  | { kind: 'withheld' }
  | { kind: 'none' }

export function runFailureCase(run: Pick<Run, 'interrupt_reason' | 'failure_reason_unavailable'>): FailureCase {
  if (run.interrupt_reason) {
    const message = run.interrupt_reason
    return parseDiag(message)?.code === 'unknown_error' ? { kind: 'unidentified', message } : { kind: 'specific', message }
  }
  return run.failure_reason_unavailable ? { kind: 'withheld' } : { kind: 'none' }
}

const OPERATION_WORDS: Record<string, string> = {
  start_run: 'starting the haul',
  load_run: "loading the haul's saved record",
  load_token: 'loading YouTube access',
  select_inputs: 'choosing which videos to process',
  capture_selection: 'saving which videos to process',
  discover: 'discovering new videos',
  subscriptions_list: 'reading your subscriptions from YouTube',
  channels_list: 'reading channel details from YouTube',
  playlist_items_list: "reading a channel's uploads from YouTube",
  videos_list: 'reading video details from YouTube',
  load_metadata: 'loading video details',
  apply_exclusions: 'checking no-entry lists',
  detect_duplicates: 'checking for duplicates',
  evaluate_video: 'evaluating routes',
  record_decision: 'saving a route decision',
  execute_action: 'adding videos to playlists',
  playlist_items_insert: 'adding a video to a playlist on YouTube',
  record_action: 'saving a playlist action',
  retry: 'retrying earlier work',
  refresh_token: 'renewing YouTube access',
  dispatch_request: 'sending a request to YouTube',
  record_phase: "saving the haul's progress",
  finalize_run: 'finishing the haul',
}

const PHASE_WORDS: Record<string, string> = {
  discovery: 'discovering videos',
  exclusion: 'checking exclusions',
  duplicate_detection: 'checking duplicates',
  routing: 'evaluating routes',
  action_execution: 'processing playlist actions',
}

// A saved phase in the existing phase labels, lower case; undefined for
// `unknown` or anything unlisted.
export function phaseWords(phase: string | undefined): string | undefined {
  return phase !== undefined && Object.hasOwn(PHASE_WORDS, phase) ? PHASE_WORDS[phase] : undefined
}

// Where an admitted diag:v1 reason says the failure happened: its operation in
// plain words, else its phase, else undefined. `unknown` is never shown.
export function failureWhere(message: string | null | undefined): string | undefined {
  const facts = parseDiag(message)
  if (!facts) return undefined
  if (Object.hasOwn(OPERATION_WORDS, facts.operation)) return OPERATION_WORDS[facts.operation]
  return phaseWords(facts.phase)
}
