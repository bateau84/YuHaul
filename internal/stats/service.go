package stats

import (
	"context"
	"fmt"
	"time"

	"github.com/bateau84/YuHaul/internal/state"

	"github.com/bateau84/YuHaul/internal/quota"
)

// SettingsReader reads effective-configuration settings.
type SettingsReader interface {
	GetSetting(ctx context.Context, key string) (string, error)
}

// Service computes analytics views from raw pipeline data.
type Service struct {
	store    *Store
	settings SettingsReader
	ledger   *quota.Ledger
	schedule ScheduleStatusProvider
}

// NewService returns an analytics service. ledger may be nil; quota endpoints
// will return an error in that case.
func NewService(store *Store, settings SettingsReader, ledger *quota.Ledger) *Service {
	return &Service{store: store, settings: settings, ledger: ledger}
}

// WithScheduleStatus wires the scheduler whose next start the quota forecast
// checks. Without it the forecast reports scheduling as off (ARS-026 §5).
func (s *Service) WithScheduleStatus(p ScheduleStatusProvider) *Service {
	s.schedule = p
	return s
}

// RunStats returns statistics for a run.
func (s *Service) RunStats(ctx context.Context, runID int64) (*RunStats, error) {
	return s.store.GetRunStats(ctx, runID)
}

// RouteStats returns per-route statistics for a run.
func (s *Service) RouteStats(ctx context.Context, runID int64) ([]RouteStats, error) {
	return s.store.ListRouteStats(ctx, runID)
}

// ChannelDetail returns one channel's figures for period p, from the same read
// as the channels table, plus its matched routes, duplicate credit and recent
// videos. A channel YuHaul has discovered no video from is state.ErrNotFound.
func (s *Service) ChannelDetail(ctx context.Context, channelIDText string, p Period, now time.Time) (*ChannelDetail, error) {
	w, err := s.trendWindows(ctx, now)
	if err != nil {
		return nil, err
	}
	rows, keep, timings, err := s.store.readChannelFigures(ctx, p, w, channelIDText)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, fmt.Errorf("channel %s: %w", channelIDText, state.ErrNotFound)
	}

	dupBreakdown, err := s.store.DuplicateProvenanceBreakdown(ctx, channelIDText)
	if err != nil {
		return nil, err
	}
	matchedRoutes, err := s.store.MatchedRoutesForChannel(ctx, channelIDText)
	if err != nil {
		return nil, err
	}
	recentVideos, err := s.store.ListRecentVideos(ctx, channelIDText)
	if err != nil {
		return nil, err
	}
	provenance, err := s.store.ListRecentVideoProvenance(ctx, channelIDText)
	if err != nil {
		return nil, err
	}
	recentIDs := make(map[string]bool, len(recentVideos))
	for _, v := range recentVideos {
		recentIDs[v.VideoID] = true
	}
	recentProvenance := make([]VideoProvenance, 0, len(provenance))
	for _, p := range provenance {
		if recentIDs[p.VideoID] {
			recentProvenance = append(recentProvenance, p)
		}
	}

	return &ChannelDetail{
		Period:                p.View(),
		TrendWindows:          w,
		Keep:                  keep,
		Figures:               rows[0],
		DuplicateProvenance:   dupBreakdown,
		RecentVideos:          recentVideos,
		RecentVideoProvenance: recentProvenance,
		MatchedRoutes:         matchedRoutes,
		timings:               timings,
	}, nil
}

// TemporalStats returns time-bucketed run statistics.
func (s *Service) TemporalStats(ctx context.Context, from, to time.Time, granularity string) ([]TemporalBucket, error) {
	return s.store.GetTemporalStats(ctx, from, to, granularity)
}

// RouteMatchRates returns time-bucketed per-route match rates.
func (s *Service) RouteMatchRates(ctx context.Context, from, to time.Time, granularity string) ([]RouteMatchRate, error) {
	return s.store.GetRouteMatchRates(ctx, from, to, granularity)
}

// DuplicateProvenance returns duplicate credit breakdown for a channel.
func (s *Service) DuplicateProvenance(ctx context.Context, channelIDText string) ([]DuplicateProvenance, error) {
	return s.store.ListDuplicateProvenance(ctx, channelIDText)
}

// RetentionPlaylists lists designated retention playlists.
func (s *Service) RetentionPlaylists(ctx context.Context) ([]RetentionPlaylist, error) {
	return s.store.ListRetentionPlaylists(ctx)
}

// DesignateRetentionPlaylist marks a playlist as a retention signal source.
func (s *Service) DesignateRetentionPlaylist(ctx context.Context, playlistID, playlistName string) (*RetentionPlaylist, error) {
	if playlistID == "" {
		return nil, fmt.Errorf("stats: playlist_id is required")
	}
	return s.store.CreateRetentionPlaylist(ctx, playlistID, playlistName)
}

// RemoveRetentionPlaylist removes a retention playlist designation.
func (s *Service) RemoveRetentionPlaylist(ctx context.Context, id int64) error {
	return s.store.DeleteRetentionPlaylist(ctx, id)
}

// QuotaStatus returns the current quota budget plus a per-operation breakdown.
func (s *Service) QuotaStatus(ctx context.Context) (*quota.BudgetSnapshot, []QuotaBreakdown, error) {
	if s.ledger == nil {
		return nil, nil, fmt.Errorf("stats: quota status requires a quota ledger")
	}
	budget, err := s.ledger.Budget(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("stats: quota budget: %w", err)
	}

	rows, err := s.store.db.QueryContext(ctx,
		`SELECT date, operation_type, SUM(units_consumed), SUM(call_count)
		 FROM quota_ledger
		 WHERE date = ?
		 GROUP BY date, operation_type
		 ORDER BY operation_type;`, budget.Date)
	if err != nil {
		return nil, nil, fmt.Errorf("stats: quota breakdown: %w", err)
	}
	defer rows.Close()

	breakdown := make([]QuotaBreakdown, 0)
	for rows.Next() {
		var q QuotaBreakdown
		if err := rows.Scan(&q.Date, &q.Operation, &q.Units, &q.CallCount); err != nil {
			return nil, nil, fmt.Errorf("stats: scan quota breakdown: %w", err)
		}
		breakdown = append(breakdown, q)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, fmt.Errorf("stats: iterate quota breakdown: %w", err)
	}
	return budget, breakdown, nil
}
