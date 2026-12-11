// Package stats implements YuHaul's analytics layer: run/route/channel
// statistics, temporal aggregation, channel figures and duplicate provenance.
package stats

import "time"

// RunStats is a computed view of a single run's outcomes, rejection breakdown,
// and quota consumption.
type RunStats struct {
	RunID                 int64          `json:"run_id"`
	RunType               string         `json:"run_type"`
	Status                string         `json:"status"`
	StartedAt             time.Time      `json:"started_at"`
	CompletedAt           *time.Time     `json:"completed_at,omitempty"`
	ConfigVersionID       *int64         `json:"config_version_id,omitempty"`
	VideosDiscovered      int            `json:"videos_discovered"`
	VideosAccepted        int            `json:"videos_accepted"`
	VideosRejected        int            `json:"videos_rejected"`
	VideosDeferred        int            `json:"videos_deferred"`
	VideosFailed          int            `json:"videos_failed"`
	VideosNotYetEvaluated int            `json:"videos_not_yet_evaluated"`
	VideosUnavailable     int            `json:"videos_unavailable"`
	RejectionByReason     map[string]int `json:"rejection_by_reason"`
	QuotaByOperation      map[string]int `json:"quota_by_operation"`
	DurationSeconds       *float64       `json:"duration_seconds,omitempty"`
}

// RouteStats is a computed view of a route's performance within a run.
// RouteID is the route's stable public UUID (ARS-004); the internal integer
// route key never reaches the wire. RouteName is the label recorded in the
// run's immutable ConfigVersion snapshot (ARS-001).
//
// EvaluationOrder is the route's order in the requested run, not its current
// row order. It is projected from historical evidence only: the run's
// immutable ConfigVersion snapshot first, then persisted route_decision
// orders when the snapshot has no usable order for the route. It is omitted
// when neither source supplies one consistent positive order. The current
// route row's evaluation_order is never used: ADR-003/ADR-012 store a
// negative -route_id sentinel there for soft-deleted routes and proposal-only
// anchors (ARS-001).
type RouteStats struct {
	RouteID           string         `json:"route_id"`
	RouteName         string         `json:"route_name"`
	EvaluationOrder   *int           `json:"evaluation_order,omitempty"`
	VideosEvaluated   int            `json:"videos_evaluated"`
	VideosMatched     int            `json:"videos_matched"`
	VideosNotMatched  int            `json:"videos_not_matched"`
	VideosSkipped     int            `json:"videos_skipped"`
	RejectionByReason map[string]int `json:"rejection_by_reason"`
	SkipBreakdown     map[string]int `json:"skip_breakdown"`
	// ActionsExecuted counts actual external action attempts: succeeded rows
	// plus the producer's attempted-and-failed rows. Deferred and
	// not_attempted dispositions (quota deferral, idempotency suppression,
	// skipped-after-failure, simulation) never count (BR-020).
	ActionsExecuted  int `json:"actions_executed"`
	ActionsSucceeded int `json:"actions_succeeded"`
	ActionsFailed    int `json:"actions_failed"`
}

// TemporalBucket aggregates run outcomes over a calendar period (BR-023
// AC10–AC13). Outcome counts come from every counted run; VideosDiscovered
// and AcceptanceRate come only from runs whose discovery finished.
type TemporalBucket struct {
	Bucket                string `json:"bucket"`
	VideosDiscovered      int    `json:"videos_discovered"`
	VideosAccepted        int    `json:"videos_accepted"`
	VideosRejected        int    `json:"videos_rejected"`
	VideosDeferred        int    `json:"videos_deferred"`
	VideosFailed          int    `json:"videos_failed"`
	VideosNotYetEvaluated int    `json:"videos_not_yet_evaluated"`
	VideosUnavailable     int    `json:"videos_unavailable"`
	// VideosAcceptedDiscoveryFinished is the accepted count of the runs whose
	// discovery finished: the numerator of AcceptanceRate (BR-023 AC13), over
	// the same runs as VideosDiscovered. VideosAccepted covers every counted run.
	VideosAcceptedDiscoveryFinished int `json:"videos_accepted_discovery_finished"`
	// AcceptanceRate is accepted/discovered over the runs whose discovery
	// finished, as a fraction in [0,1]. It is null when no such run exists or
	// their discovered total is 0 ("no data", never 0%).
	AcceptanceRate *float64 `json:"acceptance_rate"`
}

// DuplicateProvenance describes one distinct-pair duplicate match anchored at
// an evaluated video. DiscoveryCreditChannelID/Name name the earlier native
// observation of the matched pair (ADR-014 chronology) and are empty when the
// pair has no orderable native evidence; ChannelID is the evaluated video's
// channel, never an imported fingerprint association.
type DuplicateProvenance struct {
	VideoID                    string  `json:"video_id"`
	ChannelID                  string  `json:"channel_id"`
	MatchedFingerprintID       int64   `json:"matched_fingerprint_id"`
	SimilarityScore            float64 `json:"similarity_score"`
	MatchType                  string  `json:"match_type"`
	DiscoveryCreditChannelID   string  `json:"discovery_credit_channel_id"`
	DiscoveryCreditChannelName string  `json:"discovery_credit_channel_name"`
}

// RetentionPlaylist is a user-designated playlist used for usefulness signals.
type RetentionPlaylist struct {
	ID             int64      `json:"id"`
	PlaylistID     string     `json:"playlist_id"`
	PlaylistName   string     `json:"playlist_name"`
	DesignatedAt   time.Time  `json:"designated_at"`
	UnDesignatedAt *time.Time `json:"un_designated_at,omitempty"`
	IsActive       bool       `json:"is_active"`
	LastCheckedAt  *time.Time `json:"last_checked_at,omitempty"`
}

// QuotaBreakdown is one operation's ledger total for a quota bucket date.
// The JSON names are the web's wire contract (web/src/types.ts).
type QuotaBreakdown struct {
	Date      string `json:"date"`
	Operation string `json:"operation_type"`
	Units     int    `json:"units_consumed"`
	CallCount int    `json:"call_count"`
}

// RouteMatchRate aggregates route decisions for a single route and bucket.
// RouteID is the route's stable public UUID; RouteName is the current
// persisted display label (cross-run analytics are not run-scoped).
type RouteMatchRate struct {
	RouteID   string  `json:"route_id"`
	RouteName string  `json:"route_name"`
	Bucket    string  `json:"bucket"`
	Evaluated int     `json:"evaluated"`
	Matched   int     `json:"matched"`
	MatchRate float64 `json:"match_rate"`
}

// DuplicateProvenanceBreakdown counts how often a channel earned discovery
// credit as the earlier native observation of a distinct matched pair versus
// relevance credit as the later one (ADR-014). Pairs without orderable
// native chronology contribute to neither count.
type DuplicateProvenanceBreakdown struct {
	DiscoveryCredit int `json:"discovery_credit"`
	RelevanceCredit int `json:"relevance_credit"`
}

// MatchedRoute is one route identity's production match evidence for a
// channel: the stable public UUID, the current display label, and the number
// of distinct channel videos that route matched in production runs. Name is a
// label, never a key — two entries may carry the same name (ARS-001).
type MatchedRoute struct {
	RouteID    string `json:"route_id"`
	Name       string `json:"name"`
	MatchCount int    `json:"match_count"`
}

// ChannelDetail is one channel's analysis view: its figures for the period,
// computed by the same read as the channels table so the values agree
// (BR-045 AC10), plus matched routes, duplicate credit and recent videos.
type ChannelDetail struct {
	Period       PeriodView     `json:"period"`
	TrendWindows TrendWindows   `json:"trend_windows"`
	Keep         KeepStatus     `json:"keep"`
	Figures      ChannelFigures `json:"figures"`
	// DuplicateProvenance is the channel's discovery versus relevance credit.
	DuplicateProvenance DuplicateProvenanceBreakdown `json:"duplicate_provenance"`
	RecentVideos        []VideoSummary               `json:"recent_videos"`
	// RecentVideoProvenance is matched client-side against recent_videos by
	// video_id.
	RecentVideoProvenance []VideoProvenance `json:"recent_video_provenance"`
	// MatchedRoutes holds one entry per route identity with production match
	// evidence for this channel; same-named routes stay separate (ARS-001).
	MatchedRoutes []MatchedRoute `json:"matched_routes"`

	timings readTimings
}

// VideoSummary is the subset of video state exposed on the channel detail view.
type VideoSummary struct {
	ID              int64  `json:"id"`
	VideoID         string `json:"video_id"`
	ChannelID       string `json:"channel_id"`
	Title           string `json:"title,omitempty"`
	ProcessingState string `json:"processing_state"`
	// FinalOutcome is null while the video has no final outcome yet.
	FinalOutcome *string    `json:"final_outcome"`
	PublishedAt  *time.Time `json:"published_at,omitempty"`
	DiscoveredAt time.Time  `json:"discovered_at"`
	CompletedAt  *time.Time `json:"completed_at,omitempty"`
}

// VideoProvenance tags a recent video with duplicate provenance.
// DuplicateCredit is "discovery" when the video was the earlier native
// observation of a distinct matched pair and "relevance" when it was the
// later one (ADR-014); it is absent when the video holds no chronology-based
// credit.
type VideoProvenance struct {
	VideoID         string  `json:"video_id"`
	DuplicateCredit *string `json:"duplicate_credit,omitempty"`
}
