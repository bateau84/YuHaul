import type { ZoneCheck } from '../lib/schedule'
// Mock API implementation for development and UI verification.
// Toggle to false to call the real backend endpoints (requires a running server).
export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'

import type {
  Route,
  Run,
  VideoOutcome,
  DecisionDetail,
  ChannelFigures,
  ChannelsReport,
  FigureRate,
  FigureTrend,
  VideoProvenance,
  ChannelDetail,
  TrendBucket,
  RouteMatchRate,
  ConfigVersion,
  ConfigDiffResult,
  ConfigRouteChange,
  BacktestComparison,
  Settings,
  ErrorEntry,
  DeferredItem,
  DeferredPage,
  DeferredReason,
  RetentionPlaylist,
  Playlist,
  CorpusImportPreview,
  CorpusImportStart,
  CorpusImportStatus,
  CorpusImportMetadata,
} from '../types'

let mockRoutes: Route[] = [
  {
    id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
    name: 'Music Discovery',
    description: 'Route music-related uploads to the discovery playlist.',
    evaluation_order: 1,
    is_final: true,
    is_enabled: true,
    condition_composition: 'AND',
    conditions: [
      { id: 101, route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', condition_index: 0, field: 'title', operator: 'contains', value: 'music' },
      { id: 102, route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', condition_index: 1, field: 'duration_seconds', operator: 'greater_than', value: '180' },
    ],
    actions: [{ id: 201, route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', action_index: 0 }],
    exclusions: [{ id: 301, route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', exclusion_type: 'channel', exclusion_value: 'UCexcluded' }],
    match_count: 2,
    created_at: '2026-08-01T10:00:00Z',
    updated_at: '2026-09-08T10:00:00Z',
  },
  {
    id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
    name: 'Ambient',
    description: 'Long-form ambient and atmospheric content.',
    evaluation_order: 2,
    is_final: false,
    is_enabled: false,
    condition_composition: 'OR',
    conditions: [
      { id: 103, route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', condition_index: 0, field: 'title', operator: 'contains', value: 'ambient' },
      { id: 104, route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', condition_index: 1, field: 'duration_seconds', operator: 'greater_than', value: '600' },
    ],
    actions: [{ id: 202, route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', action_type: 'add_to_playlist', target_playlist_id: 'PLambient', action_index: 0 }],
    exclusions: [],
    match_count: 0,
    created_at: '2026-08-02T10:00:00Z',
    updated_at: '2026-09-08T10:00:00Z',
  },
]

let mockRuns: Run[] = [
  {
    id: 1,
    started_at: '2026-09-08T06:00:00Z',
    completed_at: '2026-09-08T06:05:00Z',
    run_type: 'scheduled',
    status: 'completed',
    config_version_id: 1,
    videos_discovered: 42,
    videos_accepted: 3,
    videos_rejected: 23,
    videos_excluded: 4,
    videos_deferred: 12,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 89,
    duration_seconds: 305,
  },
  {
    id: 2,
    started_at: '2026-09-07T06:00:00Z',
    completed_at: '2026-09-07T06:04:00Z',
    run_type: 'manual',
    status: 'completed',
    config_version_id: 1,
    videos_discovered: 12,
    videos_accepted: 1,
    videos_rejected: 6,
    videos_excluded: 2,
    videos_deferred: 3,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 52,
    duration_seconds: 245,
  },
]

// Run videos carry title, channel and duration only as current/local metadata,
// exactly as GET /api/runs/{id}/videos sends them.
function local(title: string, channel_name: string, duration_seconds: number): VideoOutcome['current_local_metadata'] {
  return {
    attribution: 'current_local_not_necessarily_evaluated', source_fetched_at: '2026-09-08T06:00:00Z',
    title, title_availability: 'current_local', channel_name, channel_name_availability: 'current_local',
    duration_seconds, duration_availability: 'current_local',
  }
}

const mockVideos: Record<number, VideoOutcome[]> = {
  1: [
    {
      id: 1001,
      video_id: 'dQw4w9WgXcQ',
      channel_id: 'UCdemo1',
      current_local_metadata: local('Late Night Jazz Mix', 'Jazz Club', 184),
      processing_state: 'completed',
      final_outcome: 'accepted',
    },
    {
      id: 1002,
      video_id: 'abc123',
      channel_id: 'UCdemo2',
      current_local_metadata: local('Ambient Study Session', 'Focus Sounds', 620),
      processing_state: 'evaluated',
      final_outcome: 'rejected',
    },
    {
      id: 1003,
      video_id: 'xyz789',
      channel_id: 'UCdemo3',
      current_local_metadata: local('Pop Hit 2026', 'Pop Central', 210),
      processing_state: 'deferred',
      final_outcome: 'deferred',
      deferred_reason: 'quota',
    },
  ],
}

const mockDecisionDetails: Record<string, DecisionDetail> = {
  '1/1001': {
    video: mockVideos[1][0],
    processing_state: 'completed',
    final_outcome: 'accepted',
    continued_actions: [],
    route_decisions: [
      {
        id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_name: 'Music Discovery',
        evaluation_order: 1,
        decision: 'matched',
        condition_audits: [
          { id: 6001, condition_index: 0, field: 'title', operator: 'contains', expected_value: 'music', actual_value: 'Late Night Jazz Mix', matched: true },
          { id: 6002, condition_index: 1, field: 'duration_seconds', operator: 'greater_than', expected_value: '180', actual_value: '184', matched: true },
        ],
        actions: [{ id: 7001, action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', outcome: 'succeeded' }],
      },
      {
        id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
        route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
        route_name: 'Ambient',
        evaluation_order: 2,
        decision: 'skipped',
        skip_reason: 'final_route_matched',
        condition_audits: [],
        actions: [],
      },
    ],
  },
  '1/1002': {
    video: mockVideos[1][1],
    processing_state: 'evaluated',
    final_outcome: 'rejected',
    continued_actions: [],
    route_decisions: [
      {
        id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_name: 'Music Discovery',
        evaluation_order: 1,
        decision: 'not_matched',
        rejection_reason: 'title does not contain "music"',
        condition_audits: [
          { id: 6011, condition_index: 0, field: 'title', operator: 'contains', expected_value: 'music', actual_value: 'Ambient Study Session', matched: false },
          { id: 6012, condition_index: 1, field: 'duration_seconds', operator: 'greater_than', expected_value: '180', actual_value: '620', matched: true },
        ],
        actions: [],
      },
      {
        id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
        route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
        route_name: 'Ambient',
        evaluation_order: 2,
        decision: 'skipped',
        skip_reason: 'disabled',
        condition_audits: [],
        actions: [],
      },
    ],
  },
  '1/1003': {
    video: mockVideos[1][2],
    processing_state: 'deferred',
    final_outcome: 'deferred',
    continued_actions: [],
    route_decisions: [
      {
        id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
        route_name: 'Music Discovery',
        evaluation_order: 1,
        decision: 'matched',
        condition_audits: [
          { id: 6021, condition_index: 0, field: 'title', operator: 'contains', expected_value: 'music', actual_value: 'Pop Hit 2026', matched: false },
        ],
        actions: [{ id: 7021, action_type: 'add_to_playlist', target_playlist_id: 'PLmusic', outcome: 'deferred' }],
      },
    ],
  },
}

// Channel figures (ARS-022 §7). Kept is not measured until keeper checks exist.
const keepNotMeasured = { status: 'not_measured', reason: 'no_keeper_designated' } as const

function rate(numerator: number, denominator: number): FigureRate {
  return denominator === 0
    ? { status: 'no_data', numerator, denominator: 0 }
    : { status: 'measured', numerator, denominator, value: numerator / denominator }
}

function trend(recent: FigureRate, earlier: FigureRate): FigureTrend {
  if (recent.status !== 'measured' || earlier.status !== 'measured') {
    return { recent, earlier, direction: null, change: null, left_out_initial_backlog: null }
  }
  const diff = recent.numerator * earlier.denominator - earlier.numerator * recent.denominator
  return {
    recent,
    earlier,
    direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'unchanged',
    change: recent.value - earlier.value,
    left_out_initial_backlog: null,
  }
}

function figures(channel_id: string, channel_name: string, pickedUp: number, delivered: number, duplicates: number, recent: [number, number], earlier: [number, number]): ChannelFigures {
  return {
    channel_id,
    channel_name,
    last_discovered_at: '2026-09-08T06:00:00Z',
    picked_up: pickedUp,
    delivered,
    kept: keepNotMeasured,
    kept_of_picked_up: keepNotMeasured,
    kept_of_delivered: keepNotMeasured,
    duplicates,
    duplicate_share: rate(duplicates, pickedUp),
    delivery_trend: trend(rate(recent[0], recent[1]), rate(earlier[0], earlier[1])),
    keep_trend: { recent: keepNotMeasured, earlier: keepNotMeasured, direction: null, change: null, left_out_initial_backlog: null },
  }
}

interface MockChannel {
  figures: ChannelFigures
  duplicate_provenance: ChannelDetail['duplicate_provenance']
  recent_videos: ChannelDetail['recent_videos']
  recent_video_provenance: VideoProvenance[]
  matched_routes: ChannelDetail['matched_routes']
}

const mockChannels: MockChannel[] = [
  {
    figures: figures('UCdemo1', 'Jazz Club', 60, 12, 15, [3, 20], [9, 40]),
    duplicate_provenance: { discovery_credit: 45, relevance_credit: 15 },
    recent_videos: [{ id: 1001, video_id: 'dQw4w9WgXcQ', channel_id: 'UCdemo1', title: 'Late Night Jazz Mix', processing_state: 'completed', final_outcome: 'accepted', discovered_at: '2026-09-08T06:00:00Z' }],
    recent_video_provenance: [{ video_id: 'dQw4w9WgXcQ', title: 'Late Night Jazz Mix', duplicate_credit: 'discovery' }],
    matched_routes: [{ route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce', name: 'Music Discovery', match_count: 2 }],
  },
  {
    figures: figures('UCdemo2', 'Focus Sounds', 30, 4, 20, [0, 0], [4, 30]),
    duplicate_provenance: { discovery_credit: 10, relevance_credit: 20 },
    recent_videos: [{ id: 1002, video_id: 'abc123', channel_id: 'UCdemo2', title: 'Ambient Study Session', processing_state: 'evaluated', final_outcome: 'rejected', discovered_at: '2026-09-08T06:00:00Z' }],
    recent_video_provenance: [{ video_id: 'abc123', title: 'Ambient Study Session', duplicate_credit: 'relevance' }],
    matched_routes: [{ route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51', name: 'Ambient', match_count: 1 }],
  },
]

function mockReportFrame(range?: { from: string; to: string }): Omit<ChannelsReport, 'channels'> {
  const recentDays = mockSettings.channel_trend_recent_days ?? 30
  const earlierDays = mockSettings.channel_trend_earlier_days ?? 90
  const now = Date.parse('2026-12-11T09:00:00Z')
  const day = 24 * 60 * 60 * 1000
  const iso = (ms: number) => new Date(ms).toISOString()
  return {
    period: range ? { kind: 'range', from: range.from, to: range.to } : { kind: 'all_time' },
    trend_windows: {
      recent: { from: iso(now - recentDays * day), to: iso(now), days: recentDays },
      earlier: { from: iso(now - (recentDays + earlierDays) * day), to: iso(now - recentDays * day), days: earlierDays },
    },
    keep: { status: 'not_measured', reason: 'no_keeper_designated', as_of: null, keepers_not_yet_checked: 0, keepers_not_counting: 0, last_check: null },
  }
}

const mockTrends: TrendBucket[] = Array.from({ length: 14 }).map((_, i) => ({
  bucket: `2026-08-${String(26 + i).padStart(2, '0')}T00:00:00Z`,
  videos_discovered: 10 + i,
  videos_accepted: 1 + (i % 3),
  videos_rejected: 6 + (i % 2),
  videos_deferred: 2 + (i % 2),
  videos_failed: i % 5 === 0 ? 1 : 0,
  videos_not_yet_evaluated: 0,
  videos_unavailable: i % 7 === 0 ? 1 : 0,
  videos_accepted_discovery_finished: i === 0 ? 0 : 1 + (i % 3),
  // Day 0 has no finished-discovery run, like a real "no data" bucket.
  acceptance_rate: i === 0 ? null : (1 + (i % 3)) / (10 + i),
}))

const mockRouteMatchRates: RouteMatchRate[] = Array.from({ length: 14 }).flatMap((_, i) => [
  {
    bucket: `2026-08-${String(26 + i).padStart(2, '0')}T00:00:00Z`,
    route_id: '3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce',
    route_name: 'Music Discovery',
    evaluated: 8 + i,
    matched: 1 + (i % 3),
    match_rate: (1 + (i % 3)) / (8 + i),
  },
  {
    bucket: `2026-08-${String(26 + i).padStart(2, '0')}T00:00:00Z`,
    route_id: '4c7c3b7e-f09e-4bf4-9b55-aec0cf479b51',
    route_name: 'Ambient',
    evaluated: 4 + i,
    matched: i % 4 === 0 ? 1 : 0,
    match_rate: i % 4 === 0 ? 1 / (4 + i) : 0,
  },
])

const mockConfigVersions: ConfigVersion[] = [
  {
    id: 1,
    created_at: '2026-08-01T10:00:00Z',
    snapshot: { routes: mockRoutes, duplicate_threshold: 0.5, duplicate_behavior: 'skip' },
    change_description: 'Initial configuration',
  },
]

let mockSettings: Settings = {
  schedule: '0 6 * * *',
  initial_upload_lookback: '1 year',
  quota_limit: 10000,
  duplicate_threshold: 0.5,
  duplicate_behavior: 'continue',
  account_connected: true,
  account_email: 'user@example.com',
  channel_trend_recent_days: 30,
  channel_trend_earlier_days: 90,
  schedule_status: {
    state: 'on',
    enabled: true,
    next_run_at: null,
    zone: { source: 'server', name: 'UTC', utc_offset_seconds: 0 },
  },
}

const mockErrors: ErrorEntry[] = [
  {
    id: 1,
    video_id: 1002,
    video_title: 'Ambient Study Session',
    channel_name: 'Focus Sounds',
    run_id: 1,
    error_category: 'authorization',
    error_message: 'diag:v1 phase=action_execution operation=execute_action code=oauth_error reason=invalid_grant',
    status: 'active',
    created_at: '2026-09-08T06:04:00Z',
    retry_count: 0,
  },
]

function defaultDeferred(): DeferredItem[] {
  return [
    {
      id: 1,
      video_id: 1003,
      video_title: 'Pop Hit 2026',
      channel_name: 'Pop Central',
      run_id: 1,
      deferral_reason: 'quota_exhausted',
      retry_after: '2026-09-09T06:00:00Z',
      status: 'pending',
      created_at: '2026-09-08T06:05:00Z',
      retry_count: 0,
    },
  ]
}

let mockDeferred: DeferredItem[] = defaultDeferred()

let mockRetentionPlaylists: RetentionPlaylist[] = [
  { id: 1, playlist_id: 'PLrotation', playlist_name: 'Rotation', designated_at: '2026-08-01T10:00:00Z', is_active: true },
]

const mockPlaylists: Playlist[] = [
  { playlist_id: 'PLmusic', playlist_name: 'Music Discovery' },
  { playlist_id: 'PLambient', playlist_name: 'Ambient' },
]

// The saved playlist list in ARS-001 wire form (ADR-039).
export interface MockSavedPlaylists {
  status: 'loaded' | 'not_loaded' | 'not_connected'
  fetched_at: string | null
  playlists: Playlist[]
}

let nextId = 10000

function uid(): number {
  return nextId++
}

// Mock counterpart of the server-assigned UUIDv4 route identity (ARS-004).
function mockUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function delay(ms = 300): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function getOverview() {
  await delay()
  const lastRun = mockRuns[0]
  return {
    last_run: lastRun,
    runs_today: mockRuns.length,
    quota: {
      daily_limit: mockSettings.quota_limit,
      consumed_today: 1245,
      remaining: mockSettings.quota_limit - 1245,
      reset_at: '2026-09-09T00:00:00Z',
    },
    error_count: mockErrors.filter((e) => e.status === 'active').length,
    deferred_count: mockDeferred.filter((d) => d.status === 'pending').length,
  }
}

export async function listRoutes(): Promise<Route[]> {
  await delay()
  return [...mockRoutes].sort((a, b) => a.evaluation_order - b.evaluation_order)
}

export async function getRoute(id: string): Promise<Route | undefined> {
  await delay()
  return mockRoutes.find((r) => r.id === id)
}

export async function createRoute(route: Omit<Route, 'id' | 'created_at' | 'updated_at'>): Promise<Route> {
  await delay()
  const now = new Date().toISOString()
  const created: Route = { ...route, id: mockUuid(), match_count: 0, created_at: now, updated_at: now }
  mockRoutes.push(created)
  return created
}

export async function updateRoute(id: string, route: Omit<Route, 'id' | 'created_at' | 'updated_at'>): Promise<Route> {
  await delay()
  const idx = mockRoutes.findIndex((r) => r.id === id)
  if (idx === -1) throw new Error('route not found')
  const now = new Date().toISOString()
  mockRoutes[idx] = { ...route, id, created_at: mockRoutes[idx].created_at, updated_at: now }
  return mockRoutes[idx]
}

export async function deleteRoute(id: string): Promise<void> {
  await delay()
  mockRoutes = mockRoutes.filter((r) => r.id !== id)
}

export async function reorderRoutes(ids: string[]): Promise<void> {
  await delay()
  const map = new Map(mockRoutes.map((r) => [r.id, r]))
  mockRoutes = ids.map((id, i) => {
    const r = map.get(id)
    if (!r) throw new Error('route not found')
    r.evaluation_order = i + 1
    return r
  })
}

// GET /api/playlists: the saved copy; never asks YouTube.
export async function getSavedPlaylists(): Promise<MockSavedPlaylists> {
  await delay()
  return { status: 'loaded', fetched_at: '2026-12-10T08:40:00Z', playlists: [...mockPlaylists] }
}

// POST /api/playlists/refresh: the only fetch from YouTube. Returns the
// HTTP status and body the server would send.
export async function refreshPlaylists(): Promise<{ status: number; body: unknown }> {
  await delay()
  return { status: 200, body: { status: 'loaded', fetched_at: new Date().toISOString(), playlists: [...mockPlaylists] } }
}

export async function listRuns(): Promise<Run[]> {
  await delay()
  return [...mockRuns].sort((a, b) => +new Date(b.started_at) - +new Date(a.started_at))
}

export async function getRun(id: number): Promise<Run | undefined> {
  await delay()
  return mockRuns.find((r) => r.id === id)
}

export async function getRunVideos(id: number): Promise<VideoOutcome[]> {
  await delay()
  return mockVideos[id] ?? []
}

export async function getDecisionDetail(runId: number, videoId: number): Promise<DecisionDetail | undefined> {
  await delay()
  return mockDecisionDetails[`${runId}/${videoId}`]
}

export async function startRun(): Promise<{ run_id: number; status: string; admission: 'started' | 'resumed' }> {
  await delay()
  const id = uid()
  const run: Run = {
    id,
    started_at: new Date().toISOString(),
    run_type: 'manual',
    status: 'running',
    config_version_id: 1,
    videos_discovered: 0,
    videos_accepted: 0,
    videos_rejected: 0,
    videos_excluded: 0,
    videos_deferred: 0,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 0,
    current_phase: 'discovery',
  }
  mockRuns.unshift(run)
  return { run_id: id, status: 'running', admission: 'started' }
}

export async function startDryRun(_draft?: { routes: Route[]; duplicate_threshold: number }): Promise<{ run_id: number; status: string }> {
  await delay()
  const id = uid()
  const run: Run = {
    id,
    started_at: new Date().toISOString(),
    run_type: 'dry_run',
    status: 'running',
    config_version_id: 1,
    videos_discovered: 0,
    videos_accepted: 0,
    videos_rejected: 0,
    videos_excluded: 0,
    videos_deferred: 0,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 0,
    current_phase: 'discovery',
  }
  mockRuns.unshift(run)
  return { run_id: id, status: 'running' }
}

export async function startReplay(_configVersionId?: number): Promise<{ run_id: number; status: string }> {
  return startDryRun()
}

export async function startBacktest(proposed: { routes: Route[]; duplicate_threshold: number }): Promise<{ run_id: number; status: string; comparison: BacktestComparison }> {
  await delay()
  const id = uid()
  // Simulate a completed backtest against the mock historical runs.
  const baselineAccepted = mockRuns
    .filter((r) => r.run_type === 'scheduled' || r.run_type === 'manual')
    .reduce((sum, r) => sum + r.videos_accepted, 0)
  const proposedAccepted = baselineAccepted + Math.floor(proposed.routes.length * 1.5)
  const newCatches = Math.max(0, proposedAccepted - baselineAccepted)
  const lostCatches = 0
  const comparison: BacktestComparison = {
    baseline_run_ids: mockRuns.map((r) => r.id),
    baseline_accepted: baselineAccepted,
    proposed_accepted: proposedAccepted,
    new_catches: newCatches,
    lost_catches: lostCatches,
    net_change: newCatches - lostCatches,
  }
  const run: Run = {
    id,
    started_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    run_type: 'backtest',
    status: 'completed',
    config_version_id: 1,
    videos_discovered: 42,
    videos_accepted: proposedAccepted,
    videos_rejected: 23,
    videos_excluded: 4,
    videos_deferred: 0,
    videos_failed: 0,
    videos_not_yet_evaluated: 0,
    quota_cost: 0,
    duration_seconds: 120,
  }
  mockRuns.unshift(run)
  return { run_id: id, status: 'completed', comparison }
}

export async function listChannels(range?: { from: string; to: string }): Promise<ChannelsReport> {
  await delay()
  return { ...mockReportFrame(range), channels: mockChannels.map((c) => ({ ...c.figures })) }
}

export async function getChannel(id: string, range?: { from: string; to: string }): Promise<ChannelDetail | undefined> {
  await delay()
  const c = mockChannels.find((x) => x.figures.channel_id === id)
  if (!c) return undefined
  const { figures: f, ...rest } = c
  return { ...mockReportFrame(range), figures: { ...f }, ...rest }
}

export async function getTrends(
  from?: string,
  to?: string,
  granularity = 'day'
): Promise<{ from: string; to: string; granularity: string; buckets: TrendBucket[] }> {
  await delay()
  return { from: from ?? '', to: to ?? '', granularity, buckets: mockTrends }
}

export async function getRouteMatchRates(
  from?: string,
  to?: string,
  granularity = 'day'
): Promise<{ from: string; to: string; granularity: string; routes: RouteMatchRate[] }> {
  await delay()
  return { from: from ?? '', to: to ?? '', granularity, routes: mockRouteMatchRates }
}

export async function getQuota() {
  await delay()
  return {
    budget: {
      daily_limit: mockSettings.quota_limit,
      consumed_today: 1245,
      remaining: mockSettings.quota_limit - 1245,
      reset_at: '2026-09-09T00:00:00Z',
    },
    breakdown: [
      { operation_type: 'videos_list', units_consumed: 50, call_count: 50 },
      { operation_type: 'playlist_items_insert', units_consumed: 150, call_count: 3 },
      { operation_type: 'playlist_items_list', units_consumed: 45, call_count: 45 },
    ],
  }
}

export async function listErrors(include = 'active'): Promise<ErrorEntry[]> {
  await delay()
  return include === 'all' ? mockErrors : mockErrors.filter((e) => e.status === 'active')
}

export async function retryError(id: number): Promise<ErrorEntry | undefined> {
  await delay()
  const e = mockErrors.find((x) => x.id === id)
  if (e) e.status = 'retrying'
  return e
}

export async function dismissError(id: number): Promise<ErrorEntry | undefined> {
  await delay()
  const e = mockErrors.find((x) => x.id === id)
  if (e) e.status = 'dismissed'
  return e
}

// listDeferredPage mirrors GET /api/deferred (ARS-017 §7.1): one page, exact
// positions, and totals with and without the reason filter. Request validation
// (400 invalid_page / invalid_reason) lives in the fetch stub in test/setup.ts.
export interface MockDeferredQuery {
  include?: string
  reason?: string
  limit?: number
  afterId?: number
  beforeId?: number
  page?: number | 'last'
}

export async function listDeferredPage(q: MockDeferredQuery = {}): Promise<DeferredPage> {
  await delay()
  const limit = q.limit ?? 50
  const scope = [...mockDeferred]
    .filter((d) => q.include === 'all' || d.status === 'pending')
    .sort((a, b) => a.id - b.id)
  const filtered = q.reason ? scope.filter((d) => d.deferral_reason === q.reason) : scope
  const totalPages = Math.max(1, Math.ceil(filtered.length / limit))
  const byReason: Partial<Record<DeferredReason, number>> = {}
  for (const d of scope) {
    const r = d.deferral_reason as DeferredReason
    byReason[r] = (byReason[r] ?? 0) + 1
  }

  let start: number
  let jumpPage: number | null = null
  if (q.page !== undefined) {
    jumpPage = q.page === 'last' ? totalPages : q.page
    start = (jumpPage - 1) * limit
  } else if (q.beforeId !== undefined) {
    const end = filtered.filter((d) => d.id < q.beforeId!).length
    start = Math.max(0, end - limit)
  } else {
    start = q.afterId !== undefined ? filtered.filter((d) => d.id <= q.afterId!).length : 0
  }
  const items = filtered.slice(start, start + limit)
  const first = items.length > 0 ? start + 1 : null
  return {
    deferred: items.map((d) => ({ ...d })),
    total: filtered.length,
    queue_total: scope.length,
    by_reason: byReason,
    page: {
      limit,
      number: jumpPage ?? (first === null ? 1 : Math.floor(start / limit) + 1),
      total_pages: totalPages,
      first_position: first,
      last_position: first === null ? null : start + items.length,
      next_after_id: items.length > 0 && start + items.length < filtered.length ? items[items.length - 1].id : null,
      prev_before_id: items.length > 0 && start > 0 ? items[0].id : null,
    },
  }
}

// resetMockDeferred replaces the mock deferred queue, so paging tests can seed
// as many items as they need. With no argument it restores the default seed.
export function resetMockDeferred(items: DeferredItem[] = defaultDeferred()): void {
  mockDeferred = items.map((d) => ({ ...d }))
}

export async function retryDeferred(id: number): Promise<DeferredItem | undefined> {
  await delay()
  const d = mockDeferred.find((x) => x.id === id)
  if (d) d.status = 'retrying'
  return d
}

export async function discardDeferred(id: number): Promise<DeferredItem | undefined> {
  await delay()
  const d = mockDeferred.find((x) => x.id === id)
  if (d) d.status = 'discarded'
  return d
}

export async function listConfigVersions(): Promise<ConfigVersion[]> {
  await delay()
  return [...mockConfigVersions]
}

export async function getConfigVersion(id: number): Promise<ConfigVersion | undefined> {
  await delay()
  return mockConfigVersions.find((v) => v.id === id)
}

export async function diffConfigVersion(id: number, compareTo?: number): Promise<ConfigDiffResult> {
  await delay()
  const to = mockConfigVersions.find((v) => v.id === id)
  if (!to) throw new Error('config version not found')
  const fromId = compareTo ?? (id > 1 ? id - 1 : id)
  const from = mockConfigVersions.find((v) => v.id === fromId) ?? to
  const toRouteIds = new Set(to.snapshot.routes.map((r) => r.id))
  const fromRouteIds = new Set(from.snapshot.routes.map((r) => r.id))
  const routesAdded = to.snapshot.routes.filter((r) => !fromRouteIds.has(r.id))
  const routesRemoved = from.snapshot.routes.filter((r) => !toRouteIds.has(r.id))
  const routesChanged: ConfigRouteChange[] = []
  for (const newRoute of to.snapshot.routes) {
    const oldRoute = from.snapshot.routes.find((r) => r.id === newRoute.id)
    if (!oldRoute || oldRoute.name === newRoute.name) continue
    const changes: { field: string; old: string; new: string }[] = []
    if (oldRoute.name !== newRoute.name) changes.push({ field: 'name', old: oldRoute.name, new: newRoute.name })
    if (oldRoute.is_enabled !== newRoute.is_enabled) {
      changes.push({ field: 'is_enabled', old: String(oldRoute.is_enabled), new: String(newRoute.is_enabled) })
    }
    routesChanged.push({ id: newRoute.id, old: oldRoute, new: newRoute, changes })
  }
  const settingsChanged: Record<string, { old: string; new: string }> = {}
  if (from.snapshot.duplicate_threshold !== to.snapshot.duplicate_threshold) {
    settingsChanged.duplicate_threshold = {
      old: String(from.snapshot.duplicate_threshold),
      new: String(to.snapshot.duplicate_threshold),
    }
  }
  return {
    from_id: from.id,
    to_id: to.id,
    settings_changed: settingsChanged,
    routes_added: routesAdded,
    routes_removed: routesRemoved,
    routes_changed: routesChanged,
  }
}

export async function restoreConfigVersion(id: number, description?: string): Promise<ConfigVersion> {
  await delay()
  const source = mockConfigVersions.find((v) => v.id === id)
  if (!source) throw new Error('config version not found')
  const restored: ConfigVersion = {
    id: uid(),
    created_at: new Date().toISOString(),
    snapshot: JSON.parse(JSON.stringify(source.snapshot)),
    change_description: description ?? `Restored from version ${id}`,
  }
  mockConfigVersions.push(restored)
  mockRoutes = restored.snapshot.routes.map((r) => JSON.parse(JSON.stringify(r)))
  return restored
}

export async function getSettings(): Promise<Settings> {
  await delay()
  return { ...mockSettings }
}

// The mock keeps the zone the browser saved and reports it like the server
// (ARS-025 §2); it never computes a next time.
export async function updateSettings(settings: Partial<Settings> & { schedule_zone?: string }): Promise<Settings> {
  await delay()
  const { schedule_zone: zone, schedule_status: _ignored, ...rest } = settings
  mockSettings = { ...mockSettings, ...rest }
  const status = mockSettings.schedule_status
  if (status) {
    const enabled = (mockSettings.schedule ?? '') !== ''
    mockSettings.schedule_status = {
      ...status,
      state: enabled ? (status.state === 'off' ? 'on' : status.state) : 'off',
      enabled,
      zone: zone ? { source: 'saved', name: zone, utc_offset_seconds: 0 } : status.zone,
    }
  }
  return { ...mockSettings }
}

export async function checkScheduleZone(zone: string): Promise<ZoneCheck> {
  await delay(0)
  let recognised = true
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
  } catch {
    recognised = false
  }
  return { zone, recognised, utc_offset_seconds: recognised ? 0 : null, equivalent_to_schedule_zone: recognised ? false : null }
}

export async function getDuplicateThreshold() {
  await delay()
  return { threshold: mockSettings.duplicate_threshold, default_threshold: 0.5, range: { min: 0.0, max: 1.0 } }
}

export async function setDuplicateThreshold(threshold: number): Promise<void> {
  await delay()
  mockSettings.duplicate_threshold = threshold
}

export async function setInitialUploadLookback(value: string): Promise<{ initial_upload_lookback: string }> {
  await delay()
  mockSettings.initial_upload_lookback = value.trim()
  return { initial_upload_lookback: mockSettings.initial_upload_lookback }
}

export async function listRetentionPlaylists(): Promise<RetentionPlaylist[]> {
  await delay()
  return [...mockRetentionPlaylists]
}

export async function createRetentionPlaylist(playlist: { playlist_id: string; playlist_name: string }): Promise<RetentionPlaylist> {
  await delay()
  const created: RetentionPlaylist = {
    id: uid(),
    playlist_id: playlist.playlist_id,
    playlist_name: playlist.playlist_name,
    designated_at: new Date().toISOString(),
    is_active: true,
  }
  mockRetentionPlaylists.push(created)
  return created
}

export async function deleteRetentionPlaylist(id: number): Promise<void> {
  await delay()
  mockRetentionPlaylists = mockRetentionPlaylists.filter((p) => p.id !== id)
}

// Corpus import (ARS-002). These exist only for the test fetch shim in
// src/test/setup.ts; the real client calls the contract paths directly and
// never falls back to mock data. Tests configure them with vi.spyOn; the
// defaults fail loudly when a flow is exercised without configuration, except
// getLatestCorpusImport, whose honest default is "no import state" (404), and
// getCorpusImportMetadata, whose honest default is "no recorded timestamp"
// (null), never a fabricated date.
export async function previewCorpusImport(_file: File): Promise<CorpusImportPreview> {
  throw new Error('corpus import preview is not configured in the mock layer')
}

export async function startCorpusImport(_file: File): Promise<CorpusImportStart> {
  throw new Error('corpus import start is not configured in the mock layer')
}

export async function getCorpusImportStatus(_importId: string): Promise<CorpusImportStatus | undefined> {
  throw new Error('corpus import status is not configured in the mock layer')
}

export async function getLatestCorpusImport(): Promise<CorpusImportStatus | null> {
  return null
}

// Honest default: no recorded completion timestamp (fresh or legacy database),
// mirroring getLatestCorpusImport's "no import state" default. It never
// fabricates a date; tests that assert recency configure it with vi.spyOn.
export async function getCorpusImportMetadata(): Promise<CorpusImportMetadata> {
  return { last_successful_corpus_import_at: null }
}

export async function cancelCorpusImport(_importId: string): Promise<CorpusImportStatus | undefined> {
  throw new Error('corpus import cancel is not configured in the mock layer')
}

export async function getAccountStatus() {
  await delay()
  return { connected: mockSettings.account_connected, email: mockSettings.account_email }
}

export async function disconnectAccount(): Promise<void> {
  await delay()
  mockSettings.account_connected = false
  mockSettings.account_email = undefined
}
