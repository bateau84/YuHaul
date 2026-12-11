import type { CausalExclusion, RouteDecisionSummary } from '../types'

// Compact route vocabulary for the haul list's No entry reason and its
// disclosure (design: "Compact route lines on the Run Detail list", kept for
// the simplified list). Every text has a visible form
// and a spoken form so symbols (=, <, >, –) never reach assistive technology.

export interface Piece {
  visible: string
  spoken: string
}

const same = (text: string): Piece => ({ visible: text, spoken: text })

export const MAX_VALUE_CHARS = 40

// Cut by code point so a surrogate pair is never split. A cut value ends in …
// so it is never presented as complete.
export function truncateValue(value: string): string {
  const chars = Array.from(value)
  return chars.length > MAX_VALUE_CHARS ? `${chars.slice(0, MAX_VALUE_CHARS).join('')}…` : value
}

const quoted = (value: string) => `“${truncateValue(value)}”`

export function shortRouteId(decision: RouteDecisionSummary): string {
  return decision.route_id.slice(0, 8)
}

export function routeLabel(decision: RouteDecisionSummary): string {
  const id = shortRouteId(decision)
  if (decision.route_name && decision.route_name_source === 'run_snapshot') return `${decision.route_name} (${id})`
  if (decision.route_name && decision.route_name_source === 'current_local') return `${decision.route_name} (current name, ${id})`
  return `Route name unavailable (${id})`
}

// --- Exclusion rules -------------------------------------------------------

interface ExclusionForm {
  textual: boolean
  visible: (v: string) => string
  spoken: (v: string, known: boolean) => string
}

const exclusionForms: Record<string, ExclusionForm> = {
  'channel/channel_id/exact': { textual: true, visible: (v) => `channel ID = ${v}`, spoken: (v) => `channel ID equals ${v}` },
  'video/video_id/exact': { textual: true, visible: (v) => `video ID = ${v}`, spoken: (v) => `video ID equals ${v}` },
  'title/title/trimmed_equal_fold': { textual: true, visible: (v) => `title = ${v} (any case)`, spoken: (v) => `title equals ${v}, any case` },
  'word/title/lowercase_substring': { textual: true, visible: (v) => `title contains ${v} (any case)`, spoken: (v) => `title contains ${v}, any case` },
  'duration_min/duration_seconds/strict_less_than': { textual: false, visible: (v) => `duration < ${v} s`, spoken: (v, known) => `duration less than ${v}${known ? ' seconds' : ''}` },
  'duration_max/duration_seconds/strict_greater_than': { textual: false, visible: (v) => `duration > ${v} s`, spoken: (v, known) => `duration greater than ${v}${known ? ' seconds' : ''}` },
}

const WHOLE_NUMBER = /^\d+$/

function exclusionReference(cause: CausalExclusion): boolean {
  const id = cause.config_version_id
  const index = cause.exclusion_index
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 &&
    typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 && index < Number.MAX_SAFE_INTEGER
}

// The reason shown after “excluded:”. Mirrors the full CausalExclusion states:
// only a supported, matched, referenced rule is shown as a rule; every other
// state says what is incomplete and never echoes an unknown raw value.
export function exclusionReason(cause: CausalExclusion | null | undefined): Piece {
  if (!cause) return same('rule unavailable (record incomplete)')
  switch (cause.status) {
    case 'not_recorded':
      return same('rule unavailable (record incomplete)')
    case 'definition_unavailable':
      return same('rule definition unavailable (record incomplete)')
    case 'invalid_reference':
      return same('rule reference invalid (record incomplete)')
  }
  const unreadable = same('rule not readable by this version (record incomplete)')
  if (cause.status !== 'available' || cause.semantics_version !== 1 || cause.matched !== true || !exclusionReference(cause)) return unreadable
  const form = exclusionForms[`${cause.exclusion_type}/${cause.field}/${cause.comparison}`]
  if (!form) return unreadable
  if (cause.configured_value_status !== 'available' || typeof cause.configured_value !== 'string') {
    const text = cause.configured_value_status === 'withheld' ? '(value unavailable for display)' : '(value unavailable)'
    return same(form.spoken(text, false))
  }
  const value = cause.configured_value
  if (!form.textual && !WHOLE_NUMBER.test(value)) return unreadable
  const shown = form.textual ? quoted(value) : value
  return { visible: form.visible(shown), spoken: form.spoken(truncateValue(value), true) }
}
