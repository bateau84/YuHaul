import type { SourceFailure } from '../types'

// Sentences for a recorded uploads-source failure (design: "Channel scan
// history and coverage block"). Chosen from the server-admitted reason only;
// never a status number, playlist ID, URL or raw text.

export const UPLOADS_NOT_SCANNED = 'Uploads could not be scanned.'

// A transient entry: the channel's uploads read still failed after its one
// retry, so the channel was skipped in that haul (ARS-024 §4.2). The category
// comes from the API's category field, never from the reason; an unknown
// category keeps the permanent wording.
export function isTransientSource(f: Pick<SourceFailure, 'category'>): boolean {
  return f.category === 'transient'
}

export function sourceFailureLabel(f: Pick<SourceFailure, 'category'>): string {
  return isTransientSource(f) ? 'Channel skipped (temporary problem)' : 'Channel scan error'
}

const TRANSIENT_SKIPPED =
  "YouTube couldn't be read for this channel after one retry, so it was skipped in this haul. It is polled again in the next haul."

// The full sentence of an entry: what happened, then the vetted reason.
export function sourceFailureSentence(f: Pick<SourceFailure, 'category' | 'reason'>): string {
  if (!isTransientSource(f)) return `${UPLOADS_NOT_SCANNED} ${sourceReasonSentence(f)}`
  let reason = 'The specific reason is unavailable.'
  if (f.reason === 'rateLimitExceeded' || f.reason === 'userRateLimitExceeded') reason = 'YouTube asked YuHaul to slow down.'
  else if (f.reason === 'backendError' || f.reason === 'internalError') reason = 'YouTube reported a problem on its side.'
  return `${TRANSIENT_SKIPPED} ${reason}`
}

export function sourceReasonSentence(f: Pick<SourceFailure, 'reason'>): string {
  return f.reason === 'playlistNotFound'
    ? 'YouTube reported that the uploads playlist was not found.'
    : 'The specific reason is unavailable.'
}

// The channel line: its name, else its ID, else "Channel details unavailable."
export function sourceChannelLabel(f: Pick<SourceFailure, 'channel_name' | 'channel_id'>): string {
  return f.channel_name || f.channel_id || 'Channel details unavailable.'
}

// The ID follows on its own line when it is valid and is not already the
// first line.
export function showSourceChannelId(f: Pick<SourceFailure, 'channel_name' | 'channel_id'>): boolean {
  return Boolean(f.channel_id) && Boolean(f.channel_name)
}
