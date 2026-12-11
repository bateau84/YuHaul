import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChannelCoverage } from '../components/ChannelCoverage'
import * as sourceApi from '../api/source-failures'
import { handoffSentence } from './discovery-handoff'
import { deferredReasonLabels } from './outcome'
import { sourceFailureLabel, sourceFailureSentence } from './source-failure'
import { deferredReasons, type Run, type SourceFailure } from '../types'

// Copy for ADR-042 / ARS-024 (design: "Discovery Survives Temporary YouTube
// Faults — Copy").

const run: Run = {
  id: 109, started_at: '2026-12-10T06:00:00Z', run_type: 'scheduled', status: 'failed',
  videos_discovered: 12, videos_accepted: 0, videos_rejected: 0, videos_excluded: 0,
  videos_deferred: 0, videos_failed: 0, videos_not_yet_evaluated: 12, quota_cost: 895,
}

const transient = (over: Partial<SourceFailure> = {}): SourceFailure => ({
  id: 7, run_id: 109, channel_id: `UC${'T'.repeat(22)}`, channel_name: 'Channel T', occurred_at: '2026-12-10T06:03:00Z',
  category: 'transient', operation: 'playlist_items_list', http_status: null, reason: null, ...over,
})

afterEach(() => vi.restoreAllMocks())

describe('saved and queued sentence', () => {
  it('names the count by run ending', () => {
    expect(handoffSentence({ ...run, discovery_handoff_count: 12 })).toBe(
      '12 videos found before the failure were saved and queued for a later haul. They show as Not evaluated in this haul.')
    expect(handoffSentence({ ...run, status: 'interrupted', interrupt_cause: 'time_limit', discovery_handoff_count: 1 })).toBe(
      '1 video found before the time limit was saved and queued for a later haul. It shows as Not evaluated in this haul, and resuming this haul with Haul Now skips it.')
    expect(handoffSentence({ ...run, status: 'completed', discovery_handoff_count: 3 })).toBe(
      'Channel scanning is incomplete: 3 saved videos were queued for a later haul instead of being processed in this one. They show as Not evaluated in this haul.')
    expect(handoffSentence({ ...run, status: 'interrupted', interrupt_cause: 'shutdown', discovery_handoff_count: 2 })).toBe(
      '2 videos found by this haul were saved and queued for a later haul. They show as Not evaluated in this haul.')
  })
  it('shows nothing for 0, null (a simulation) or an older server', () => {
    expect(handoffSentence({ ...run, discovery_handoff_count: 0 })).toBeNull()
    expect(handoffSentence({ ...run, discovery_handoff_count: null })).toBeNull()
    expect(handoffSentence(run)).toBeNull()
  })
})

describe('deferred reason', () => {
  it('labels discovery_processing_pending and offers it in the filter', () => {
    expect(deferredReasonLabels.discovery_processing_pending).toBe('Picked up, not yet routed')
    expect(deferredReasons).toContain('discovery_processing_pending')
  })
})

describe('transient channel skip', () => {
  it('has its own label and reason sentences from the category, never the reason alone', () => {
    expect(sourceFailureLabel(transient())).toBe('Channel skipped (temporary problem)')
    expect(sourceFailureLabel({ category: 'permanent' })).toBe('Channel scan error')
    expect(sourceFailureLabel({ category: 'something_new' as unknown as SourceFailure['category'] })).toBe('Channel scan error')
    const lead = "YouTube couldn't be read for this channel after one retry, so it was skipped in this haul. It is polled again in the next haul."
    expect(sourceFailureSentence(transient({ reason: 'rateLimitExceeded' }))).toBe(`${lead} YouTube asked YuHaul to slow down.`)
    expect(sourceFailureSentence(transient({ reason: 'backendError', http_status: 503 }))).toBe(`${lead} YouTube reported a problem on its side.`)
    expect(sourceFailureSentence(transient())).toBe(`${lead} The specific reason is unavailable.`)
  })
  it('is listed in Haul Detail channel coverage beside permanent entries', async () => {
    vi.spyOn(sourceApi, 'getRunSourceFailures').mockResolvedValue({ items: [transient()], next_before_id: null })
    render(<ChannelCoverage run={{ ...run, status: 'completed', discovery_scan: 'completed' }} />)
    expect(await screen.findByText('Channel skipped (temporary problem)')).toBeInTheDocument()
    expect(screen.getByText('Channel T')).toBeInTheDocument()
  })
})
