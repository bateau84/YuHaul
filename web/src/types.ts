import type { ScheduleStatus } from './lib/schedule'
// Shared YuHaul Admin SPA types, aligned with the backend contract and design spec.

export type Composition = 'AND' | 'OR'

export type ConditionField =
  | 'title'
  | 'channel_id'
  | 'channel_name'
  | 'description'
  | 'duration_seconds'

export type ConditionOperator =
  | 'contains'
  | 'equals'
  | 'starts_with'
  | 'ends_with'
  | 'matches_regex'
  | 'greater_than'
  | 'less_than'
  | 'between'

export type ExclusionType =
  | 'channel'
  | 'video'
  | 'title'
  | 'word'
  | 'duration_min'
  | 'duration_max'

export interface RouteCondition {
  id?: number
  route_id?: string
  condition_index: number
  field: ConditionField
  operator: ConditionOperator
  value: string
}

// Public API action type (ADR-007 / ARS-001). The internal persistence and
// execution key is translated at the server API boundary; the browser only
// ever sees and sends this canonical value.
export type RouteActionType = 'add_to_playlist'

export interface RouteAction {
  id?: number
  route_id?: string
  action_type: RouteActionType
  target_playlist_id: string
  action_index: number
}

export interface RouteExclusion {
  id?: number
  route_id?: string
  exclusion_type: ExclusionType
  exclusion_value: string
}

export interface Route {
  // Public route identity is a canonical UUIDv4 string (ADR-011 / ARS-004).
  // Display names are labels and may repeat; never key or look up routes by name.
  id: string
  name: string
  description: string
  evaluation_order: number
  is_final: boolean
  is_enabled: boolean
  condition_composition: Composition
  conditions: RouteCondition[]
  actions: RouteAction[]
  exclusions: RouteExclusion[]
  match_count?: number
  created_at: string
  updated_at: string
}

export type RunType =
  | 'scheduled'
  | 'manual'
  | 'dry_run'
  | 'replay'
  | 'backtest'

// The persisted run lifecycle (System Architecture §Run Recovery / ADR-002):
// `failed` is a terminal state distinct from the resumable `interrupted`.
// `stopped` is the terminal state of a run the user stopped (ARS-015). A run
// that is `running` with a non-null stop_requested_at is "stopping".
export type RunStatus = 'running' | 'completed' | 'failed' | 'interrupted' | 'stopped'

export interface Run {
  id: number
  started_at: string
  completed_at?: string
  run_type: RunType
  status: RunStatus
  config_version_id?: number
  videos_discovered: number
  // videos_selected mirrors the persisted selected_video_count: null (or an
  // absent field from a pre-diagnostics server) means the selection was never
  // captured and is unknown; 0 means selection completed with no inputs.
  // Unknown must never be presented as zero (ARD-010 / BR-020).
  videos_selected?: number | null
  // videos_evaluated counts distinct videos with persisted route-decision
  // evidence for this run (ARD-010). It is decision evidence, not proof that
  // every selected video finished evaluation.
  videos_evaluated?: number
  videos_accepted: number
  videos_rejected: number
  videos_excluded: number
  videos_deferred: number
  videos_failed: number
  // Videos committed as unavailable_on_youtube (ARS-017 §1.3). Absent from
  // servers that predate re-queue; treat absence as 0 only where a count is shown.
  videos_unavailable?: number
  videos_not_yet_evaluated: number
  quota_cost: number
  duration_seconds?: number
  // Always present in server JSON: null when no reason was recorded. Rendered
  // only when non-null — the server has already vetted it for safety.
  interrupt_reason?: string | null
  // Set by the server when a stored interrupt/failure reason existed but was
  // withheld by safe-diagnostic vetting; the raw text is never sent (ARD-010).
  failure_reason_unavailable?: boolean
  // The run's saved channel-scan outcome (discovery ARS-010 section 4.5).
  // in_progress: the scan has started and the run is still running. null or
  // absent: unknown (never scanned, a simulation, or an older server).
  discovery_scan?: 'completed' | 'cut_short' | 'no_source_scanned' | 'in_progress' | null
  // Videos this production run discovered and saved, then handed to the
  // deferred queue instead of processing (ARS-024 §11). null for simulations;
  // absent from older servers. It never shrinks when a later run takes them.
  discovery_handoff_count?: number | null
  // Closed-set provenance, always present in server JSON and null when unknown
  // or legacy. Run Detail uses both only to tell a manual Run Now run that
  // stopped at its time limit apart from every other interrupted run.
  initiated_by?: 'run_now' | 'schedule' | 'queue_retry' | null
  interrupt_cause?: 'time_limit' | 'shutdown' | null
  current_phase?: string
  // RFC 3339 UTC instant a stop was recorded; null when none. status
  // 'running' with this set means stopping (ARS-015 §4.2).
  stop_requested_at?: string | null
  // true only for the one run Discard would currently accept; null when the
  // server could not decide (every item then). Absent from older servers.
  discardable?: boolean | null
  // Present only when discardable is true.
  discard_cause?: DiscardCause
  // true for a stuck legacy production run the user may mark as ended (BR-036);
  // false for every other run; null on every item when the server could not
  // decide. Absent from older servers, which never offer the action.
  endable?: boolean | null
  // true only while this server process is executing the run (the in-process
  // run control). A saved status of 'running' does not imply it: a stuck legacy
  // run is saved as running and is not executing.
  executing?: boolean
  // Backtest/Replay only: the saved UTC-day range of YouTube published dates
  // (null bound = none). Both null means no date filter was applied. Absent
  // or null for every other run type.
  published_range?: PublishedRange | null
}

export type DiscardCause = 'snapshot_unavailable' | 'snapshot_unreadable' | 'checkpoint_unrecognized'

// A run is stopping while it still runs but a stop has been recorded.
// The one predicate for offering Stop: the run is saved as running and this
// server is actually executing it. Absent or false means no Stop button.
export function canOfferStop(run: Pick<Run, 'status' | 'executing'>): boolean {
  return run.status === 'running' && run.executing === true
}

export function isStopping(run: Pick<Run, 'status' | 'stop_requested_at'>): boolean {
  return run.status === 'running' && !!run.stop_requested_at
}

export interface PublishedRange {
  from: string | null
  to: string | null
}

export type VideoProcessingState =
  | 'discovered'
  | 'evaluating'
  | 'evaluated'
  | 'acted'
  | 'completed'
  | 'deferred'
  | 'failed'
  | 'not_yet_evaluated'

export type VideoFinalOutcome =
  | 'accepted'
  | 'rejected'
  | 'excluded'
  | 'deferred'
  | 'failed'
  | 'unavailable_on_youtube'
  | 'not_yet_evaluated'

export interface VideoOutcome {
  id: number
  video_id: string
  channel_id: string
  processing_state: VideoProcessingState
  final_outcome: VideoFinalOutcome | null
  deferred_reason?: string
  deferred_reason_unavailable?: boolean
  error_message?: string
  // Set when a stored error message exists but was withheld by safe-diagnostic
  // vetting; the raw text is never sent (ARD-010).
  error_message_unavailable?: boolean
  current_local_metadata?: CurrentLocalMetadata | null
  metadata_context_status?: 'available' | 'context_read_failed' | string
  unresolved_mutations?: UnresolvedMutation[]
  route_decisions?: RouteDecisionSummary[]
  // List only (ARS-008): the runs, ascending, whose decisions this run's
  // actions for the video continued. Absent from an older server.
  continued_decision_run_ids?: number[]
}

// An action this run sent for a video whose routing decision was made by an
// earlier run (BR-039 partly done video; run-initiation ARS-018 §8.1).
export interface ContinuedAction extends ActionOutcome {
  decision_run_id: number
  route_decision_id: number
  // Stable public route UUID; the internal integer key never leaves the server.
  route_id: string
  // From the decision run's snapshot; null when it cannot be read.
  route_name: string | null
}

// GET /api/runs/{id}/videos/{videoId}. continued_actions is an empty array
// when the run continued no earlier decision.
export interface RunVideoDetail extends VideoOutcome {
  continued_actions: ContinuedAction[]
}

export interface UnresolvedMutation {
  action_type: RouteActionType
  target_playlist_id: string
  prepared_at?: string
  application_state: 'unknown'
}

export type MetadataAvailability = 'current_local' | 'known_expired' | 'withheld' | 'unknown'

export interface CurrentLocalMetadata {
  attribution: 'current_local_not_necessarily_evaluated' | string
  source_fetched_at?: string | null
  title?: string | null
  title_availability: MetadataAvailability
  channel_name?: string | null
  channel_name_availability: MetadataAvailability
  duration_seconds?: number | null
  duration_availability: MetadataAvailability
}

export type RouteDecisionType =
  | 'matched'
  | 'not_matched'
  | 'deferred'
  | 'skipped'

export type SkipReason =
  | 'final_route_matched'
  | 'exclusion'
  | 'disabled'

export interface ConditionAudit {
  id: number
  condition_index: number
  field: string
  operator: string
  expected_value: string
  actual_value?: string
  matched: boolean
}

export interface ActionOutcome {
  id: number
  action_type: RouteActionType
  target_playlist_id: string
  outcome: 'succeeded' | 'failed' | 'deferred' | 'not_attempted'
  // Optional explanatory evidence for a recorded outcome — for example the
  // already_completed idempotency suppression. It is not an outcome category;
  // the server has vetted it for safe display (ARD-010).
  outcome_reason?: string
  outcome_reason_unavailable?: boolean
  error_message?: string
  // Set when a stored error message exists but was withheld by
  // safe-diagnostic vetting; the raw text is never sent (ARD-010).
  error_message_unavailable?: boolean
  // Present only when a YouTube action was actually attempted. A quota
  // deferral, simulation, or idempotency suppression has no attempt
  // timestamp (ARD-010).
  executed_at?: string
}

export interface CausalExclusion {
  status: string
  config_version_id: number | null
  exclusion_index: number | null
  semantics_version: number | null
  exclusion_type: string | null
  field: string | null
  comparison: string | null
  configured_value: string | null
  configured_value_status: string
  matched: boolean | null
  compared_input_status: string
}

// List-only summary of why a route did not match. It names the first failed
// condition as configured in the run's snapshot and never holds the video's
// compared value. Absent means the list read cannot name one.
export interface FailedCondition {
  field: string
  operator: string
  value: string | null
  composition: 'AND' | 'OR' | string
  condition_count: number
  further_failed: number
}

export interface RouteDecisionSummary {
  // Route identity in a decision is the route UUID (ARS-004); the decision
  // row id mirrors it because each route is evaluated at most once per video.
  id: string
  route_id: string
  route_name: string
  route_name_source?: string
  causal_exclusion?: CausalExclusion | null
  failed_condition?: FailedCondition | null
  evaluation_order: number
  decision: RouteDecisionType
  skip_reason?: SkipReason
  rejection_reason?: string
  // List only (ARS-008): this run's action rows under the decision, by
  // recorded outcome. Absent from an older server.
  action_counts?: ActionCounts
}

export interface ActionCounts {
  succeeded: number
  failed: number
  deferred: number
  not_attempted: number
}

export interface RouteDecision extends RouteDecisionSummary {
  condition_audits: ConditionAudit[]
  actions: ActionOutcome[]
}

export interface DecisionDetail {
  video: VideoOutcome
  processing_state: VideoProcessingState
  final_outcome: VideoFinalOutcome | null
  route_decisions: RouteDecision[]
  // Playlist additions this run sent under an earlier run's decision (BR-039).
  continued_actions: ContinuedAction[]
}

export interface QuotaBudget {
  daily_limit: number
  consumed_today: number
  remaining: number
  reset_at?: string
}

export interface QuotaBreakdown {
  operation_type: string
  units_consumed: number
  call_count: number
}

// Channel figures (ARS-022 §7): YuHaul's own counts per channel. A value that
// is not measured or has no denominator carries no number.
export type KeepReason =
  | 'no_keeper_designated'
  | 'no_counting_keeper'
  | 'no_completed_check'
  | 'not_checked_before_period_end'

export type FigureCount =
  | { status: 'measured'; value: number }
  | { status: 'not_measured'; reason: KeepReason }

export type FigureRate =
  | { status: 'measured'; numerator: number; denominator: number; value: number }
  | { status: 'no_data'; numerator: number; denominator: 0 }
  | { status: 'not_measured'; reason: KeepReason }

export interface FigureTrend {
  recent: FigureRate
  earlier: FigureRate
  direction: 'up' | 'down' | 'unchanged' | null
  change: number | null
  left_out_initial_backlog: { recent: number; earlier: number } | null
}

export interface ChannelFigures {
  channel_id: string
  channel_name: string | null
  last_discovered_at: string | null
  picked_up: number
  delivered: number
  kept: FigureCount
  kept_of_picked_up: FigureRate
  kept_of_delivered: FigureRate
  duplicates: number
  duplicate_share: FigureRate
  delivery_trend: FigureTrend
  keep_trend: FigureTrend
}

export type FiguresPeriod = { kind: 'all_time' } | { kind: 'range'; from: string; to: string }

export interface TrendWindow {
  from: string
  to: string
  days: number
}

export interface TrendWindows {
  recent: TrendWindow
  earlier: TrendWindow
}

export interface KeepStatus {
  status: 'measured' | 'not_measured'
  reason: KeepReason | null
  as_of: string | null
  keepers_not_yet_checked: number
  keepers_not_counting: number
  last_check: null
}

export interface ChannelsReport {
  period: FiguresPeriod
  trend_windows: TrendWindows
  keep: KeepStatus
  channels: ChannelFigures[]
}

// A recent video on the channel detail (GET /api/analytics/channels/{id}).
// Unlike run videos, this summary carries the stored title and published time.
export interface ChannelVideoSummary {
  id: number
  video_id: string
  channel_id: string
  title?: string
  processing_state: string
  /** Null while the video has no final outcome yet. */
  final_outcome: string | null
  published_at?: string
  discovered_at: string
  completed_at?: string
}

export interface VideoProvenance {
  video_id: string
  title?: string
  duplicate_credit?: 'discovery' | 'relevance'
}

export interface DuplicateProvenanceBreakdown {
  discovery_credit: number
  relevance_credit: number
}

// One route identity matched by a channel's videos in production runs
// (ARS-001). `name` is a label that may repeat; key and group by `route_id`.
export interface MatchedRoute {
  route_id: string
  name: string
  match_count: number
}

// GET /api/analytics/channels/{id}: the channel's figures, from the same read
// as the table, plus its routes, duplicate credit and recent videos.
export interface ChannelDetail {
  period: FiguresPeriod
  trend_windows: TrendWindows
  keep: KeepStatus
  figures: ChannelFigures
  duplicate_provenance: DuplicateProvenanceBreakdown
  recent_videos: ChannelVideoSummary[]
  recent_video_provenance?: VideoProvenance[]
  matched_routes: MatchedRoute[]
}

// One /api/analytics/trends bucket. Names mirror the API (videos_*).
// videos_discovered and acceptance_rate count only runs whose discovery
// finished (BR-023 AC12–13); the other counts come from every counted run.
// acceptance_rate is a fraction (0–1), or null when there is no data.
export interface TrendBucket {
  bucket: string
  videos_discovered: number
  videos_accepted: number
  videos_rejected: number
  videos_deferred: number
  videos_failed: number
  videos_not_yet_evaluated: number
  videos_unavailable: number
  // Accepted count of the runs behind videos_discovered and acceptance_rate.
  videos_accepted_discovery_finished: number
  acceptance_rate: number | null
}

export interface RouteMatchRate {
  bucket: string
  route_id: string
  route_name: string
  evaluated: number
  matched: number
  match_rate: number
}

export interface ConfigVersion {
  id: number
  created_at: string
  snapshot: {
    routes: Route[]
    duplicate_threshold: number
    duplicate_behavior: string
  }
  change_description?: string
}

export interface Settings {
  schedule: string
  /**
   * Whether and when the schedule starts a haul, and its zone (ARS-025 §2).
   * Read-only: never sent back.
   */
  schedule_status?: ScheduleStatus | null
  /**
   * Canonical initial upload lookback (BR-002 AC12). Absent: the server did not
   * report it. Null: the saved value cannot be read and must be saved again.
   */
  initial_upload_lookback?: string | null
  quota_limit: number
  duplicate_threshold: number
  duplicate_behavior: string
  account_connected: boolean
  /** Truthful account state; prefer this over account_connected for display. */
  authorization_state?: string
  authorization_reason?: string | null
  account_email?: string
  /** Channel trend period lengths in days (BR-045 AC7). */
  channel_trend_recent_days?: number
  channel_trend_earlier_days?: number
}

export interface RetentionPlaylist {
  id: number
  playlist_id: string
  playlist_name: string
  designated_at: string
  is_active: boolean
}

// Corpus import (ARS-002): direct SQLite upload, in-process job status, and
// terminal summary. Job status is process-local and not durable history; the
// source contract has no date field, so no preview field carries one.
export type CorpusImportJobStatus =
  | 'queued'
  | 'running'
  | 'cancel_requested'
  | 'cancelled'
  | 'completed'
  | 'failed'

export interface CorpusImportPreview {
  source_row_count: number
  already_present_count: number
  sample_titles: string[]
}

export interface CorpusImportStart {
  import_id: string
  status: 'queued'
}

export interface CorpusImportStatus {
  import_id: string
  status: CorpusImportJobStatus
  total: number
  processed: number
  inserted: number
  skipped: number
  errors: number
  error_counts_by_reason: Record<string, number>
  rate_per_second: number | null
  estimated_seconds_remaining: number | null
  // Actual destination COUNT(*) after the final committed transaction, present
  // on terminal states (null on `failed` when it cannot be read). Never derive
  // it from inserted + skipped.
  total_corpus_size?: number | null
}

// Durable corpus import metadata (ARS-002 GET /api/corpus/import/metadata).
// Independent of process-local job status and readable after a restart.
// `last_successful_corpus_import_at` is the canonical RFC 3339 Nano UTC
// timestamp of the most recent successful import, or null when no reliable
// completion timestamp is recorded (e.g. a database predating import
// tracking). Null is not proof that no import ever occurred.
export interface CorpusImportMetadata {
  last_successful_corpus_import_at: string | null
}

export interface Playlist {
  playlist_id: string
  playlist_name: string
}

export interface ErrorEntry {
  id: number
  video_id: number
  video_title?: string
  channel_name?: string
  run_id: number
  error_category: 'api_error' | 'authorization' | 'runtime'
  error_message: string
  error_message_unavailable?: boolean
  external_video_id?: string
  status: 'active' | 'retrying' | 'dismissed' | 'resolved'
  created_at: string
  retry_count: number
  // 'final_outcome' when the entry was closed because its video already has a
  // final outcome (BR-039); video_final_outcome is then set.
  closed_reason?: 'final_outcome' | null
  video_final_outcome?: VideoFinalOutcome
  // The run that claimed the entry for a retry, when there is one.
  retry_run_id?: number
}

export type DeferredReason =
  | 'quota_exhausted'
  | 'api_rate_limited'
  | 'authorization_pending'
  | 'stopped_by_user'
  | 'discarded_by_user'
  | 'requeued_by_user'
  | 'discovery_processing_pending'

// The seven stored deferral reasons, in the order the Deferred reason filter
// offers them: the order of the admin UI design's reason table. There is no
// "other" value.
export const deferredReasons: readonly DeferredReason[] = [
  'requeued_by_user',
  'quota_exhausted',
  'authorization_pending',
  'stopped_by_user',
  'discarded_by_user',
  'api_rate_limited',
  'discovery_processing_pending',
]

export interface DeferredItem {
  id: number
  video_id: number
  external_video_id?: string
  video_title?: string
  channel_name?: string
  run_id: number
  retry_run_id?: number
  deferral_reason: DeferredReason | (string & {})
  deferred_reason_unavailable?: boolean
  retry_after?: string
  status: 'pending' | 'retrying' | 'completed' | 'discarded'
  created_at: string
  retry_count: number
  closed_reason?: 'final_outcome' | null
  video_final_outcome?: VideoFinalOutcome
}

export type ToastType = 'success' | 'error' | 'info'

export interface Toast {
  id: string
  type: ToastType
  message: string
}

export interface ConfigDiffResult {
  from_id: number
  to_id: number
  settings_changed: Record<string, { old: string; new: string }>
  routes_added: Route[]
  routes_removed: Route[]
  routes_changed: ConfigRouteChange[]
}

export interface ConfigRouteChange {
  // Route identity in a config diff is the route UUID (ARS-004).
  id: string
  old: Route
  new: Route
  changes: ConfigFieldChange[]
}

export interface ConfigFieldChange {
  field: string
  old: string
  new: string
}

export interface BacktestComparison {
  baseline_run_ids: number[]
  baseline_accepted: number
  proposed_accepted: number
  new_catches: number
  lost_catches: number
  net_change: number
}

// ---- Paged deferred queue (run-initiation ARS-017 §7.2) -------------------

export interface DeferredPageInfo {
  limit: number
  number: number
  total_pages: number
  first_position: number | null
  last_position: number | null
  next_after_id: number | null
  prev_before_id: number | null
}

export interface DeferredPage {
  deferred: DeferredItem[]
  /** Items matching the include and reason filters. */
  total: number
  /** Items matching include only (no reason filter). */
  queue_total: number
  by_reason: Partial<Record<DeferredReason, number>>
  page: DeferredPageInfo
}

// ---- Re-queue stranded videos (ARS-017 §8) ---------------------------------

export type StrandedUnavailableReason = 'startup_recovery_active' | 'production_run_active' | 'shutting_down'
export type StrandedBlockReason = 'uncertain_addition' | 'unresolved_send_guard' | 'ambiguous_legacy_evidence'

export interface StrandedBlockedVideo {
  video_id: number
  youtube_video_id: string
  reasons: { reason: StrandedBlockReason; run_id: number }[]
}

export interface StrandedReport {
  requeue: number
  already_queued: { videos: number; in_errors_queue: number }
  removed_by_user: number
  blocked: {
    videos: number
    by_reason: Partial<Record<StrandedBlockReason, number>>
    items: StrandedBlockedVideo[]
  }
  not_ended: { videos: number; runs: { run_id: number; videos: number }[] }
  no_origin_run: number
  retained_without_queue_item: { videos: number; removed_by_user: number }
}

export interface StrandedPreview extends StrandedReport {
  available: boolean
  unavailable_reason: StrandedUnavailableReason | null
}

export interface RequeueResult extends StrandedReport {
  outcome: 'requeued' | 'nothing_to_requeue'
  requeued: number
  skipped_concurrently: number
  expected_requeue: number | null
  differs_from_preview: boolean
}

// Closed refusal codes of POST /api/stranded-videos/requeue (ARS-017 §8.2).
// They arrive as ApiError.code next to the HTTP status.
export type RequeueRefusalCode =
  | 'invalid_body'
  | 'shutting_down'
  | 'startup_recovery_active'
  | 'production_run_active'
  | 'production_ending_stalled'
  | 'requeue_failed'
  | 'requeue_outcome_unknown'

export const requeueRefusalCodes: readonly RequeueRefusalCode[] = [
  'invalid_body',
  'shutting_down',
  'startup_recovery_active',
  'production_run_active',
  'production_ending_stalled',
  'requeue_failed',
  'requeue_outcome_unknown',
]

// ---- Video search (video-search ARS-020 §4) --------------------------------

export type VideoRecord = 'known' | 'imported_reference' | 'simulation_only'
export type SearchAvailability = 'current_local' | 'expired' | 'unavailable'

export interface VideoSummary {
  video_id: string
  record: VideoRecord
  title: { text: string | null; availability: SearchAvailability }
  channel: { name: string | null; name_availability: SearchAvailability; channel_id: string | null }
  latest_outcome: VideoLatestOutcome
  queue_state: VideoQueueState
}

export type VideoLatestOutcome =
  | { state: 'committed'; outcome: VideoFinalOutcome; run_id: number | null; committed_at: string | null }
  | { state: 'not_yet_evaluated' }
  | { state: 'imported_reference' }
  | { state: 'simulation_only' }

export type VideoQueueState =
  | { state: 'deferred_claimed'; reason: string; claiming_run_id: number | null }
  | { state: 'deferred_pending'; reason: string }
  | { state: 'errors_claimed'; category: string; claiming_run_id: number | null }
  | { state: 'errors_active'; category: string }
  | { state: 'removed_by_user' }
  | { state: 'none' }

export interface VideoRunEntry {
  run_id: number
  run_type: RunType
  mode: 'production' | 'simulation'
  /** RFC 3339 UTC; null when the stored value does not parse. */
  started_at: string | null
  /** Stored run.initiated_by. Null for runs before migration 024 and for simulations; never guess a value. */
  initiated_by: 'run_now' | 'queue_retry' | 'schedule' | null
  run_status: RunStatus
  /** Null: the production run recorded no outcome. Never a negative outcome. */
  outcome: VideoFinalOutcome | null
  decision_detail_path: string
  /**
   * True when the run recorded no decision for the video and is listed only
   * because it sent playlist additions under an earlier run's decision (BR-039).
   */
  continued_only: boolean
}

export interface VideoView extends VideoSummary {
  runs: VideoRunEntry[]
}

export interface VideoSearchPage {
  items: VideoSummary[]
  total: number
  page_size: number
  number: number
  total_pages: number
  first_position: number | null
  last_position: number | null
  next_cursor: string | null
  prev_cursor: string | null
}

export type VideoSearchResponse =
  | { kind: 'empty' | 'invalid_text' | 'too_long' | 'unusable_link' | 'too_short' }
  | { kind: 'video'; video_id: string; from_link: boolean }
  | { kind: 'id_not_found'; video_id: string; from_link: boolean; results?: VideoSearchPage }
  | { kind: 'results'; results: VideoSearchPage }

export type VideoSearchKind = VideoSearchResponse['kind']

// One recorded failed uploads-source scan (discovery ARS-010 section 4.2).
// A row is history: it never says whether the channel scans successfully now.
export interface SourceFailure {
  id: number
  run_id: number
  // Null when the server withheld an invalid ID.
  channel_id: string | null
  // The channel's current local name, not a snapshot; null when none is known.
  channel_name: string | null
  // UTC RFC 3339; null when unreadable.
  occurred_at: string | null
  category: 'permanent' | 'transient'
  operation: 'playlist_items_list'
  http_status: number | null
  // A provider reason the server admitted, else null.
  reason: string | null
}

export interface SourceFailurePage {
  items: SourceFailure[]
  // The last returned id, only while an older row exists.
  next_before_id: number | null
}
