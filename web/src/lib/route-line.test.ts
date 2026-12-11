import { describe, expect, it } from 'vitest'
import type { CausalExclusion, RouteDecisionSummary } from '../types'
import { exclusionReason, routeLabel, truncateValue } from './route-line'

const ID = 'a3f5b2c1-1111-4222-8333-444455556666'

const base: RouteDecisionSummary = {
  id: ID, route_id: ID, route_name: 'New Listens', route_name_source: 'run_snapshot',
  evaluation_order: 0, decision: 'matched',
}

const cause = (over: Partial<CausalExclusion> = {}): CausalExclusion => ({
  status: 'available', config_version_id: 42, exclusion_index: 0, semantics_version: 1,
  exclusion_type: 'duration_min', field: 'duration_seconds', comparison: 'strict_less_than',
  configured_value: '75', configured_value_status: 'available', matched: true, compared_input_status: 'unavailable', ...over,
})

describe('route label', () => {
  it('shows the first 8 characters of the route UUID by attribution', () => {
    expect(routeLabel(base)).toBe('New Listens (a3f5b2c1)')
    expect(routeLabel({ ...base, route_name_source: 'current_local' })).toBe('New Listens (current name, a3f5b2c1)')
    expect(routeLabel({ ...base, route_name_source: 'unavailable' })).toBe('Route name unavailable (a3f5b2c1)')
    expect(routeLabel({ ...base, route_name_source: 'mystery' })).toBe('Route name unavailable (a3f5b2c1)')
    expect(routeLabel({ ...base, route_name: '' })).toBe('Route name unavailable (a3f5b2c1)')
  })
})

describe('exclusion vocabulary (visible / spoken)', () => {
  it.each([
    ['channel', 'channel_id', 'exact', 'UC1', 'channel ID = “UC1”', 'channel ID equals UC1'],
    ['video', 'video_id', 'exact', 'abc', 'video ID = “abc”', 'video ID equals abc'],
    ['title', 'title', 'trimmed_equal_fold', 'Hello', 'title = “Hello” (any case)', 'title equals Hello, any case'],
    ['word', 'title', 'lowercase_substring', 'asmr', 'title contains “asmr” (any case)', 'title contains asmr, any case'],
    ['duration_min', 'duration_seconds', 'strict_less_than', '75', 'duration < 75 s', 'duration less than 75 seconds'],
    ['duration_max', 'duration_seconds', 'strict_greater_than', '3600', 'duration > 3600 s', 'duration greater than 3600 seconds'],
  ])('%s', (type, field, comparison, value, visible, spoken) => {
    expect(exclusionReason(cause({ exclusion_type: type, field, comparison, configured_value: value }))).toEqual({ visible, spoken })
  })

  it('uses the spoken wording, no symbol, beside a missing value', () => {
    expect(exclusionReason(cause({ configured_value: null, configured_value_status: 'withheld' })))
      .toEqual({ visible: 'duration less than (value unavailable for display)', spoken: 'duration less than (value unavailable for display)' })
    expect(exclusionReason(cause({ configured_value: null, configured_value_status: 'unavailable' })).visible)
      .toBe('duration less than (value unavailable)')
  })

  it.each([
    [undefined, 'rule unavailable (record incomplete)'],
    [null, 'rule unavailable (record incomplete)'],
    [cause({ status: 'not_recorded' }), 'rule unavailable (record incomplete)'],
    [cause({ status: 'definition_unavailable' }), 'rule definition unavailable (record incomplete)'],
    [cause({ status: 'unsupported' }), 'rule not readable by this version (record incomplete)'],
    [cause({ status: 'some_future_status' }), 'rule not readable by this version (record incomplete)'],
    [cause({ comparison: 'some_future_comparison' }), 'rule not readable by this version (record incomplete)'],
    [cause({ semantics_version: 2 }), 'rule not readable by this version (record incomplete)'],
    [cause({ status: 'invalid_reference' }), 'rule reference invalid (record incomplete)'],
  ])('incomplete state %#', (c, text) => {
    const reason = exclusionReason(c as CausalExclusion | null | undefined)
    expect(reason.visible).toBe(text)
    expect(reason.visible).not.toMatch(/some_future|not captured/)
  })

  it('does not present a non-numeric duration value as a rule', () => {
    expect(exclusionReason(cause({ configured_value: '75; drop' })).visible).toBe('rule not readable by this version (record incomplete)')
  })
})

describe('truncation to 40 characters', () => {
  it('keeps a 40-character value whole and cuts a longer one with …', () => {
    const forty = 'a'.repeat(40)
    expect(truncateValue(forty)).toBe(forty)
    expect(truncateValue(forty + 'b')).toBe(forty + '…')
  })
  it('counts code points, never splitting a surrogate pair', () => {
    const cut = truncateValue('🎵'.repeat(41))
    expect(cut).toBe('🎵'.repeat(40) + '…')
  })
  it('marks a cut value inside the quotes in a rule', () => {
    const long = 'x'.repeat(50)
    expect(exclusionReason(cause({ exclusion_type: 'word', field: 'title', comparison: 'lowercase_substring', configured_value: long })).visible)
      .toBe(`title contains “${'x'.repeat(40)}…” (any case)`)
  })
})
