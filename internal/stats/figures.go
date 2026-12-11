package stats

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/bateau84/YuHaul/internal/channeltrend"
	"github.com/bateau84/YuHaul/internal/state"
)

// Channel figures (BR-044, BR-045; ARS-022 §5.1, §6, §7): per channel, the
// videos picked up in a period, how many of them were delivered and kept, the
// duplicates among them and a recent-versus-earlier trend. Everything is
// computed when read from the run, video, action and duplicate records; there
// is no stored counter to drift.

// EndedProductionRun is the SQL predicate for a production run that has ended
// (ARS-022 §6.1): a scheduled or Run Now run that completed, failed or
// stopped, whatever its discovery scan outcome. alias names the run table.
func EndedProductionRun(alias string) string {
	return alias + `.run_type IN ('manual','scheduled') AND ` + alias + `.status IN ('completed','failed','stopped')`
}

// DiscoveryFinished is the SQL predicate for a run whose discovery scan
// finished (ARS-022 §6.1, BR-023 AC13): the saved scan outcome, or for legacy
// runs without one, whether the run completed. It is used only for per-run
// totals that need a complete scan, never for channel figures.
func DiscoveryFinished(alias string) string {
	return `CASE WHEN ` + alias + `.discovery_scan_outcome IS NOT NULL THEN ` + alias + `.discovery_scan_outcome = 'completed' ELSE ` + alias + `.status = 'completed' END`
}

// Status says whether a figure has a value.
type Status string

const (
	StatusMeasured    Status = "measured"
	StatusNotMeasured Status = "not_measured"
	StatusNoData      Status = "no_data"
)

// KeepReason says why kept is not measured (ARS-022 §6.3).
type KeepReason string

const (
	KeepReasonNoKeeperDesignated        KeepReason = "no_keeper_designated"
	KeepReasonNoCountingKeeper          KeepReason = "no_counting_keeper"
	KeepReasonNoCompletedCheck          KeepReason = "no_completed_check"
	KeepReasonNotCheckedBeforePeriodEnd KeepReason = "not_checked_before_period_end"
)

// Count is a count that may not be measured.
type Count struct {
	Status Status
	Value  int
	Reason KeepReason
}

// MarshalJSON writes {"status":"measured","value":n} or
// {"status":"not_measured","reason":…}; a not-measured count has no value.
func (c Count) MarshalJSON() ([]byte, error) {
	if c.Status == StatusMeasured {
		return json.Marshal(struct {
			Status Status `json:"status"`
			Value  int    `json:"value"`
		}{c.Status, c.Value})
	}
	return json.Marshal(struct {
		Status Status     `json:"status"`
		Reason KeepReason `json:"reason"`
	}{c.Status, c.Reason})
}

// Rate is a quotient with the counts it is built from. A rate with a zero
// denominator is no data; a rate built on kept while kept is not measured is
// not measured, which takes precedence (ARS-022 §7 rule 1).
type Rate struct {
	Status      Status
	Numerator   int
	Denominator int
	Value       float64
	Reason      KeepReason
}

// MarshalJSON writes the ARS-022 §7 Rate shape. Only a measured rate carries a
// numeric value.
func (r Rate) MarshalJSON() ([]byte, error) {
	switch r.Status {
	case StatusMeasured:
		return json.Marshal(struct {
			Status      Status  `json:"status"`
			Numerator   int     `json:"numerator"`
			Denominator int     `json:"denominator"`
			Value       float64 `json:"value"`
		}{r.Status, r.Numerator, r.Denominator, r.Value})
	case StatusNoData:
		return json.Marshal(struct {
			Status      Status `json:"status"`
			Numerator   int    `json:"numerator"`
			Denominator int    `json:"denominator"`
		}{r.Status, r.Numerator, 0})
	default:
		return json.Marshal(struct {
			Status Status     `json:"status"`
			Reason KeepReason `json:"reason"`
		}{r.Status, r.Reason})
	}
}

func ratio(numerator, denominator int) Rate {
	if denominator == 0 {
		return Rate{Status: StatusNoData, Numerator: numerator}
	}
	return Rate{Status: StatusMeasured, Numerator: numerator, Denominator: denominator,
		Value: float64(numerator) / float64(denominator)}
}

func notMeasuredRate(reason KeepReason) Rate {
	return Rate{Status: StatusNotMeasured, Reason: reason}
}

func notMeasuredCount(reason KeepReason) Count {
	return Count{Status: StatusNotMeasured, Reason: reason}
}

// Direction is the plain comparison of a trend's two rates.
type Direction string

const (
	DirectionUp        Direction = "up"
	DirectionDown      Direction = "down"
	DirectionUnchanged Direction = "unchanged"
)

// LeftOut counts, per trend window, keep marks from a keeper's first completed
// check that the keep trend leaves out (BR-045 AC7).
type LeftOut struct {
	Recent  int `json:"recent"`
	Earlier int `json:"earlier"`
}

// Trend compares a recent window's rate with the earlier window's.
type Trend struct {
	Recent                Rate       `json:"recent"`
	Earlier               Rate       `json:"earlier"`
	Direction             *Direction `json:"direction"`
	Change                *float64   `json:"change"`
	LeftOutInitialBacklog *LeftOut   `json:"left_out_initial_backlog"`
}

// deliveryTrend builds a trend from two rates. Direction and change are set
// only when both are measured; the direction is the exact sign of the
// cross-multiplied difference, so equal fractions never read as a change.
func deliveryTrend(recent, earlier Rate) Trend {
	t := Trend{Recent: recent, Earlier: earlier}
	if recent.Status != StatusMeasured || earlier.Status != StatusMeasured {
		return t
	}
	d := DirectionUnchanged
	switch diff := int64(recent.Numerator)*int64(earlier.Denominator) - int64(earlier.Numerator)*int64(recent.Denominator); {
	case diff > 0:
		d = DirectionUp
	case diff < 0:
		d = DirectionDown
	}
	change := recent.Value - earlier.Value
	t.Direction, t.Change = &d, &change
	return t
}

// ChannelFigures is one channel's row (ARS-022 §7).
type ChannelFigures struct {
	ChannelID        string     `json:"channel_id"`
	ChannelName      *string    `json:"channel_name"`
	LastDiscoveredAt *time.Time `json:"last_discovered_at"`
	PickedUp         int        `json:"picked_up"`
	Delivered        int        `json:"delivered"`
	Kept             Count      `json:"kept"`
	KeptOfPickedUp   Rate       `json:"kept_of_picked_up"`
	KeptOfDelivered  Rate       `json:"kept_of_delivered"`
	Duplicates       int        `json:"duplicates"`
	DuplicateShare   Rate       `json:"duplicate_share"`
	DeliveryTrend    Trend      `json:"delivery_trend"`
	KeepTrend        Trend      `json:"keep_trend"`
}

// KeepStatus says whether kept is measured and why not (ARS-022 §6.3).
type KeepStatus struct {
	Status               Status      `json:"status"`
	Reason               *KeepReason `json:"reason"`
	AsOf                 *time.Time  `json:"as_of"`
	KeepersNotYetChecked int         `json:"keepers_not_yet_checked"`
	KeepersNotCounting   int         `json:"keepers_not_counting"`
	// LastCheck is the latest keeper check. No check exists before keeper
	// checking ships (ARS-022 WP4), so it is always null.
	LastCheck any `json:"last_check"`
}

// ErrInvalidPeriod rejects a period that is not "all time" or a valid
// inclusive range of UTC days.
var ErrInvalidPeriod = errors.New("invalid period")

// Period is the set of runs whose videos are picked up: all time, or the runs
// started within an inclusive range of UTC days.
type Period struct {
	from, to time.Time // to is the exclusive end: the day after the last day
	ranged   bool
}

// AllTime is the default period.
var AllTime = Period{}

const dayLayout = "2006-01-02"

// ParsePeriod parses the from and to query parameters (YYYY-MM-DD). Both empty
// means all time; anything but two valid dates with from <= to is
// ErrInvalidPeriod.
func ParsePeriod(from, to string) (Period, error) {
	if from == "" && to == "" {
		return AllTime, nil
	}
	f, errF := time.Parse(dayLayout, from)
	t, errT := time.Parse(dayLayout, to)
	if errF != nil || errT != nil || f.After(t) {
		return Period{}, ErrInvalidPeriod
	}
	return Period{from: f, to: t.AddDate(0, 0, 1), ranged: true}, nil
}

// PeriodView is the period as the API echoes it.
type PeriodView struct {
	Kind string `json:"kind"`
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
}

// View returns the period's wire form.
func (p Period) View() PeriodView {
	if !p.ranged {
		return PeriodView{Kind: "all_time"}
	}
	return PeriodView{Kind: "range", From: p.from.Format(dayLayout), To: p.to.AddDate(0, 0, -1).Format(dayLayout)}
}

// Window is one trend window [From, To).
type Window struct {
	From time.Time `json:"from"`
	To   time.Time `json:"to"`
	Days int       `json:"days"`
}

// TrendWindows are the recent window ending now and the earlier one before it.
type TrendWindows struct {
	Recent  Window `json:"recent"`
	Earlier Window `json:"earlier"`
}

func trendWindowsAt(now time.Time, recentDays, earlierDays int) TrendWindows {
	now = now.UTC()
	split := now.AddDate(0, 0, -recentDays)
	return TrendWindows{
		Recent:  Window{From: split, To: now, Days: recentDays},
		Earlier: Window{From: split.AddDate(0, 0, -earlierDays), To: split, Days: earlierDays},
	}
}

// ChannelsReport is the channels table response (ARS-022 §5.1).
type ChannelsReport struct {
	Period       PeriodView       `json:"period"`
	TrendWindows TrendWindows     `json:"trend_windows"`
	Keep         KeepStatus       `json:"keep"`
	Channels     []ChannelFigures `json:"channels"`

	timings readTimings
}

// readTimings are the durations of the two statements, for the slow-read log.
type readTimings struct {
	cohort time.Duration
	keep   time.Duration
}

// channelFiguresSQL is the cohort aggregation of ARS-022 §6.2 without the kept
// columns, which come with keeper checks. It counts what §6.2 counts, but is
// restructured for cost: each cohort video's delivered and duplicate flags are
// computed once into a materialized CTE (flattening would repeat the delivered
// probe for every SUM that uses it) and aggregated once per channel before the
// join to the base set, instead of indexing and grouping the whole cohort per
// channel. On a synthetic production-size database this halved the read.
// With detail, the channel filter sits inside the cohort and the base set
// (critic finding 5), so one channel does not cost the whole table.
// Parameters: ?1 channel ID (detail only), ?2/?3 period bounds (?2 NULL for
// all time), ?4/?5 recent window, ?6/?7 earlier window.
func channelFiguresSQL(detail bool) string {
	cohortFilter, baseFilter := "", ""
	if detail {
		cohortFilter = "\n    AND v.channel_id = ?1"
		baseFilter = " WHERE channel_id = ?1"
	}
	return `WITH cohort AS MATERIALIZED (
  SELECT v.channel_id, r.started_at,
         EXISTS (SELECT 1 FROM executed_action ea JOIN run er ON er.id = ea.run_id
                 WHERE ea.video_id = v.id AND ea.action_type = 'playlist_insert'
                   AND ea.outcome = 'succeeded' AND er.run_type IN ('manual','scheduled')) AS delivered,
         EXISTS (SELECT 1 FROM duplicate_match dm
                 LEFT JOIN title_fingerprint tf ON tf.id = dm.matched_fingerprint_id
                 WHERE dm.video_id = v.id
                   AND (tf.video_id IS NULL OR tf.video_id <> v.video_id)) AS duplicate
  FROM video v
  JOIN run r ON r.id = v.discovered_in_run_id
  WHERE ` + EndedProductionRun("r") + cohortFilter + `
), per_channel AS MATERIALIZED (
  SELECT channel_id,
    SUM(in_p)             AS picked_up,
    SUM(in_p * delivered) AS delivered,
    SUM(in_p * duplicate) AS duplicates,
    SUM(in_r)             AS recent_picked_up,
    SUM(in_r * delivered) AS recent_delivered,
    SUM(in_e)             AS earlier_picked_up,
    SUM(in_e * delivered) AS earlier_delivered
  FROM (SELECT channel_id, delivered, duplicate,
          (?2 IS NULL OR (started_at >= ?2 AND started_at < ?3)) AS in_p,
          (started_at >= ?4 AND started_at < ?5) AS in_r,
          (started_at >= ?6 AND started_at < ?7) AS in_e
        FROM cohort)
  GROUP BY channel_id
)
SELECT ch.channel_id, c.channel_name, c.last_discovered_at,
  COALESCE(a.picked_up, 0), COALESCE(a.delivered, 0), COALESCE(a.duplicates, 0),
  COALESCE(a.recent_picked_up, 0), COALESCE(a.recent_delivered, 0),
  COALESCE(a.earlier_picked_up, 0), COALESCE(a.earlier_delivered, 0)
FROM (SELECT DISTINCT channel_id FROM video` + baseFilter + `) ch
LEFT JOIN channel c ON c.channel_id = ch.channel_id
LEFT JOIN per_channel a ON a.channel_id = ch.channel_id
ORDER BY ch.channel_id;`
}

func figuresArgs(p Period, w TrendWindows, channelID string) []any {
	ts := func(t time.Time) string { return t.UTC().Format(state.RunTimestampLayout) }
	var pFrom, pTo any
	if p.ranged {
		pFrom, pTo = ts(p.from), ts(p.to)
	}
	var ch any
	if channelID != "" {
		ch = channelID
	}
	return []any{ch, pFrom, pTo, ts(w.Recent.From), ts(w.Recent.To), ts(w.Earlier.From), ts(w.Earlier.To)}
}

// keepStatusSQL counts designated keepers and those a live route delivers to
// (ARS-022 §3.1: enabled and disabled routes count, soft-deleted ones do not).
// Until the keeper registry exists (ARS-022 WP2) the designations are the
// active retention playlists, which that migration carries over.
const keepStatusSQL = `SELECT
  COUNT(*),
  COALESCE(SUM(EXISTS (SELECT 1 FROM route_action ra JOIN route r ON r.id = ra.route_id
                       WHERE r.deleted_at IS NULL AND ra.target_playlist_id = k.playlist_id)), 0)
FROM retention_playlist k
WHERE k.is_active = 1;`

// keepStatus applies ARS-022 §6.3. No keeper check can have completed before
// keeper checking ships (WP4), so kept is never measured yet.
func keepStatus(designated, notCounting int) KeepStatus {
	reason := KeepReasonNoCompletedCheck
	switch {
	case designated == 0:
		reason = KeepReasonNoKeeperDesignated
	case designated == notCounting:
		reason = KeepReasonNoCountingKeeper
	}
	return KeepStatus{
		Status:               StatusNotMeasured,
		Reason:               &reason,
		KeepersNotYetChecked: designated - notCounting,
		KeepersNotCounting:   notCounting,
	}
}

// readChannelFigures runs the figures and keep-status statements in one read
// transaction, so they see one snapshot (ARS-022 §6.2). channelID "" reads
// every channel.
func (s *Store) readChannelFigures(ctx context.Context, p Period, w TrendWindows, channelID string) ([]ChannelFigures, KeepStatus, readTimings, error) {
	var timings readTimings
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, KeepStatus{}, timings, fmt.Errorf("channel figures: begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }() // read-only: nothing to commit

	start := time.Now()
	var designated, notCounting int
	if err := tx.QueryRowContext(ctx, keepStatusSQL).Scan(&designated, &notCounting); err != nil {
		return nil, KeepStatus{}, timings, fmt.Errorf("channel figures: keep status: %w", err)
	}
	keep := keepStatus(designated, notCounting)
	timings.keep = time.Since(start)

	start = time.Now()
	rows, err := tx.QueryContext(ctx, channelFiguresSQL(channelID != ""), figuresArgs(p, w, channelID)...)
	if err != nil {
		return nil, KeepStatus{}, timings, fmt.Errorf("channel figures: query: %w", err)
	}
	defer rows.Close()
	out := make([]ChannelFigures, 0)
	for rows.Next() {
		var (
			c                                      ChannelFigures
			name, lastDiscovered                   sql.NullString
			dups, recentP, recentD, earlyP, earlyD int
		)
		if err := rows.Scan(&c.ChannelID, &name, &lastDiscovered, &c.PickedUp, &c.Delivered, &dups,
			&recentP, &recentD, &earlyP, &earlyD); err != nil {
			return nil, KeepStatus{}, timings, fmt.Errorf("channel figures: scan: %w", err)
		}
		if name.Valid {
			c.ChannelName = &name.String
		}
		if lastDiscovered.Valid {
			if t, ok := parseDiscoveredAt(lastDiscovered.String); ok {
				c.LastDiscoveredAt = &t
			}
		}
		c.Duplicates = dups
		c.DuplicateShare = ratio(dups, c.PickedUp)
		c.DeliveryTrend = deliveryTrend(ratio(recentD, recentP), ratio(earlyD, earlyP))
		reason := *keep.Reason
		c.Kept = notMeasuredCount(reason)
		c.KeptOfPickedUp = notMeasuredRate(reason)
		c.KeptOfDelivered = notMeasuredRate(reason)
		c.KeepTrend = Trend{Recent: notMeasuredRate(reason), Earlier: notMeasuredRate(reason)}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, KeepStatus{}, timings, fmt.Errorf("channel figures: iterate: %w", err)
	}
	timings.cohort = time.Since(start)
	return out, keep, timings, nil
}

func (s *Service) trendWindows(ctx context.Context, now time.Time) (TrendWindows, error) {
	recent, earlier, err := channeltrend.Days(ctx, s.settings)
	if err != nil {
		return TrendWindows{}, err
	}
	return trendWindowsAt(now, recent, earlier), nil
}

// Channels returns the channel figures of every channel YuHaul has discovered
// a video from, for period p, with the trend windows ending at now.
func (s *Service) Channels(ctx context.Context, p Period, now time.Time) (*ChannelsReport, error) {
	w, err := s.trendWindows(ctx, now)
	if err != nil {
		return nil, err
	}
	rows, keep, timings, err := s.store.readChannelFigures(ctx, p, w, "")
	if err != nil {
		return nil, err
	}
	return &ChannelsReport{Period: p.View(), TrendWindows: w, Keep: keep, Channels: rows, timings: timings}, nil
}
