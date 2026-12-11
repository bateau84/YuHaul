package stats

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/state"
)

// Channel figures (ARS-022 §6, §7; BR-044, BR-045). Tests named F<n> follow
// ARS-022 §9. Kept is not measured until keeper checks exist (WP4), so the
// kept-dependent parts of F1, F4 and F8 are checked as not measured here.

var figuresNow = time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)

type figuresFixture struct {
	t     *testing.T
	ctx   context.Context
	db    *sql.DB
	svc   *Service
	route int64
	seq   int
}

func newFiguresFixture(t *testing.T) *figuresFixture {
	t.Helper()
	db, _, svc, cleanup := setupStatsTest(t)
	t.Cleanup(cleanup)
	f := &figuresFixture{t: t, ctx: context.Background(), db: db, svc: svc}
	f.route = seedRoute(t, f.ctx, db, "Lofi", 1)
	return f
}

func (f *figuresFixture) exec(q string, args ...any) {
	f.t.Helper()
	_, err := f.db.ExecContext(f.ctx, q, args...)
	require.NoError(f.t, err, q)
}

// run inserts a run that started at the given time. scan is the saved
// discovery_scan_outcome, or nil for a legacy run without one.
func (f *figuresFixture) run(started time.Time, runType, status string, scan any) int64 {
	f.t.Helper()
	insertStatus := status
	if status == "stopped" {
		insertStatus = "running" // a run reaches stopped only through a stop request
	}
	res, err := f.db.ExecContext(f.ctx,
		`INSERT INTO run (started_at, run_type, status, discovery_scan_outcome) VALUES (?, ?, ?, ?);`,
		started.UTC().Format(state.RunTimestampLayout), runType, insertStatus, scan)
	require.NoError(f.t, err)
	id, err := res.LastInsertId()
	require.NoError(f.t, err)
	if status == "stopped" {
		f.exec(`UPDATE run SET stop_requested_at = ? WHERE id = ?`, started.UTC().Format(time.RFC3339), id)
		f.exec(`UPDATE run SET status = 'stopped' WHERE id = ?`, id)
	}
	return id
}

func (f *figuresFixture) prodRun(started time.Time) int64 {
	return f.run(started, "scheduled", "completed", "completed")
}

// videos inserts n videos of a channel discovered by runID and returns their keys.
func (f *figuresFixture) videos(channelID string, runID int64, n int) []int64 {
	f.t.Helper()
	keys := make([]int64, n)
	for i := range keys {
		f.seq++
		keys[i] = seedVideo(f.t, f.ctx, f.db, fmt.Sprintf("vid-%d", f.seq), channelID, runID)
	}
	return keys
}

// action records one playlist addition disposition of a video by runID.
func (f *figuresFixture) action(videoKey, runID int64, target, outcome string) {
	f.t.Helper()
	var decision int64
	err := f.db.QueryRowContext(f.ctx,
		`SELECT id FROM route_decision WHERE video_id = ? AND run_id = ?;`, videoKey, runID).Scan(&decision)
	if err == sql.ErrNoRows {
		decision = seedMatchedDecision(f.t, f.ctx, f.db, videoKey, runID, f.route)
	} else {
		require.NoError(f.t, err)
	}
	seedActionDisposition(f.t, f.ctx, f.db, decision, runID, videoKey, target, outcome, "", nil)
}

func (f *figuresFixture) deliver(videoKey, runID int64) {
	f.action(videoKey, runID, "PLdeliver", "succeeded")
}

// duplicate records a duplicate match of a video against another video's
// fingerprint.
func (f *figuresFixture) duplicate(videoKey int64) {
	f.t.Helper()
	f.seq++
	fp := seedFingerprintRow(f.t, f.ctx, f.db, fmt.Sprintf("earlier-%d", f.seq), nil, "user_import", true)
	seedMatchRow(f.t, f.ctx, f.db, videoKey, fp)
}

func (f *figuresFixture) report(p Period) *ChannelsReport {
	f.t.Helper()
	r, err := f.svc.Channels(f.ctx, p, figuresNow)
	require.NoError(f.t, err)
	return r
}

func (f *figuresFixture) row(p Period, channelID string) ChannelFigures {
	f.t.Helper()
	for _, c := range f.report(p).Channels {
		if c.ChannelID == channelID {
			return c
		}
	}
	f.t.Fatalf("channel %s not listed", channelID)
	return ChannelFigures{}
}

func measured(num, den int) Rate {
	return Rate{Status: StatusMeasured, Numerator: num, Denominator: den, Value: float64(num) / float64(den)}
}

func TestChannelFigures_F1_FunnelWithoutKeepData(t *testing.T) {
	f := newFiguresFixture(t)
	prod := f.prodRun(figuresNow.Add(-48 * time.Hour))
	later := f.prodRun(figuresNow.Add(-24 * time.Hour))
	dry := f.run(figuresNow.Add(-24*time.Hour), "dry_run", "completed", "completed")
	v := f.videos("UCseed", prod, 10)
	f.deliver(v[0], prod)
	f.deliver(v[1], prod)
	f.action(v[1], later, "PLsecond", "succeeded") // one video delivered to two playlists counts once
	f.deliver(v[2], later)                         // delivered by a later production run
	f.deliver(v[3], prod)
	f.action(v[4], prod, "PLdeliver", "deferred")
	f.action(v[5], dry, "PLdeliver", "succeeded") // simulated addition
	f.action(v[6], prod, "PLdeliver", "failed")
	f.action(v[7], prod, "PLdeliver", "not_attempted")

	c := f.row(AllTime, "UCseed")
	assert.Equal(t, 10, c.PickedUp)
	assert.Equal(t, 4, c.Delivered)
	notMeasured := notMeasuredRate(KeepReasonNoKeeperDesignated)
	assert.Equal(t, notMeasuredCount(KeepReasonNoKeeperDesignated), c.Kept)
	assert.Equal(t, notMeasured, c.KeptOfPickedUp)
	assert.Equal(t, notMeasured, c.KeptOfDelivered)
	assert.Equal(t, notMeasured, c.KeepTrend.Recent)
	assert.Equal(t, notMeasured, c.KeepTrend.Earlier)
	assert.Nil(t, c.KeepTrend.Direction)
}

func TestChannelFigures_F2_WhichRunsCount(t *testing.T) {
	f := newFiguresFixture(t)
	at := figuresNow.Add(-72 * time.Hour)
	counted := []int64{
		f.run(at, "scheduled", "completed", "completed"),
		f.run(at, "scheduled", "completed", "cut_short"),
		f.run(at, "manual", "completed", "no_source_scanned"),
		f.run(at, "manual", "stopped", "completed"),
		f.run(at, "scheduled", "failed", nil), // run-14 shape: failed, no saved outcome
		f.run(at, "scheduled", "failed", "cut_short"),
	}
	notCounted := []int64{
		f.run(at, "scheduled", "running", nil),
		f.run(at, "manual", "interrupted", "cut_short"),
		f.run(at, "dry_run", "completed", "completed"),
		f.run(at, "replay", "completed", "completed"),
		f.run(at, "backtest", "completed", "completed"),
	}
	for _, r := range counted {
		f.videos("UCruns", r, 1)
	}
	var waiting []int64
	for _, r := range notCounted {
		waiting = append(waiting, f.videos("UCruns", r, 1)...)
	}
	// A handed-off video stays with its discovering run; a later production
	// run delivers it.
	receiver := f.prodRun(figuresNow.Add(-24 * time.Hour))
	handedOff := f.videos("UCruns", counted[1], 1)[0]
	f.deliver(handedOff, receiver)
	// A later delivery of a video whose run has not ended changes nothing.
	f.deliver(waiting[0], receiver)

	c := f.row(AllTime, "UCruns")
	assert.Equal(t, len(counted)+1, c.PickedUp)
	assert.Equal(t, 1, c.Delivered)

	// Once the running run ends, its video is picked up.
	f.exec(`UPDATE run SET status = 'completed' WHERE id = ?`, notCounted[0])
	c = f.row(AllTime, "UCruns")
	assert.Equal(t, len(counted)+2, c.PickedUp)
	assert.Equal(t, 2, c.Delivered)
}

func TestChannelFigures_F3_Period(t *testing.T) {
	f := newFiguresFixture(t)
	before := f.prodRun(time.Date(2026, 10, 31, 23, 59, 59, 0, time.UTC))
	first := f.prodRun(time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC))
	last := f.prodRun(time.Date(2026, 11, 30, 23, 59, 59, 0, time.UTC))
	after := f.prodRun(time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC))
	f.videos("UCp", before, 1)
	f.videos("UCp", first, 2)
	f.videos("UCp", last, 4)
	f.videos("UCp", after, 8)

	p, err := ParsePeriod("2026-11-01", "2026-11-30")
	require.NoError(t, err)
	r := f.report(p)
	assert.Equal(t, PeriodView{Kind: "range", From: "2026-11-01", To: "2026-11-30"}, r.Period)
	require.Len(t, r.Channels, 1)
	assert.Equal(t, 6, r.Channels[0].PickedUp)

	// A single day (from == to) is a valid period: the run at 23:59:59 counts.
	day, err := ParsePeriod("2026-11-30", "2026-11-30")
	require.NoError(t, err)
	r = f.report(day)
	assert.Equal(t, PeriodView{Kind: "range", From: "2026-11-30", To: "2026-11-30"}, r.Period)
	assert.Equal(t, 4, r.Channels[0].PickedUp)

	all := f.report(AllTime)
	assert.Equal(t, PeriodView{Kind: "all_time"}, all.Period)
	assert.Equal(t, 15, all.Channels[0].PickedUp)

	for _, bad := range [][2]string{{"2026-11-01", ""}, {"", "2026-11-30"}, {"2026-11-31", "2026-12-01"}, {"2026-12-01", "2026-11-30"}, {"11/01/2026", "2026-11-30"}} {
		_, err := ParsePeriod(bad[0], bad[1])
		assert.ErrorIs(t, err, ErrInvalidPeriod, "%v", bad)
	}
}

func TestChannelFigures_F4_KeepReasons(t *testing.T) {
	f := newFiguresFixture(t)
	f.videos("UCk", f.prodRun(figuresNow.Add(-time.Hour)), 2)
	assertReason := func(want KeepReason) {
		t.Helper()
		r := f.report(AllTime)
		assert.Equal(t, StatusNotMeasured, r.Keep.Status)
		require.NotNil(t, r.Keep.Reason)
		assert.Equal(t, want, *r.Keep.Reason)
		c := r.Channels[0]
		assert.Equal(t, notMeasuredCount(want), c.Kept)
		assert.Equal(t, notMeasuredRate(want), c.KeptOfPickedUp)
		assert.Equal(t, notMeasuredRate(want), c.KeptOfDelivered)
	}
	assertReason(KeepReasonNoKeeperDesignated)

	// An undesignated playlist is not a keeper.
	f.exec(`INSERT INTO retention_playlist (playlist_id, playlist_name, is_active) VALUES ('PLold', 'Old', 0)`)
	assertReason(KeepReasonNoKeeperDesignated)

	// A designated playlist that a route delivers to (enabled or disabled)
	// does not count.
	f.exec(`INSERT INTO retention_playlist (playlist_id, playlist_name) VALUES ('PLk', 'Keepers')`)
	disabled := seedRoute(t, f.ctx, f.db, "Parked", 2)
	f.exec(`UPDATE route SET is_enabled = 0 WHERE id = ?`, disabled)
	f.exec(`INSERT INTO route_action (route_id, action_type, target_playlist_id, action_index) VALUES (?, 'playlist_insert', 'PLk', 0)`, disabled)
	assertReason(KeepReasonNoCountingKeeper)
	r := f.report(AllTime)
	assert.Equal(t, 1, r.Keep.KeepersNotCounting)
	assert.Equal(t, 0, r.Keep.KeepersNotYetChecked)

	// A soft-deleted route's action does not stop it counting.
	f.exec(`UPDATE route SET deleted_at = '2026-12-01T00:00:00Z' WHERE id = ?`, disabled)
	assertReason(KeepReasonNoCompletedCheck)
	r = f.report(AllTime)
	assert.Equal(t, 0, r.Keep.KeepersNotCounting)
	assert.Equal(t, 1, r.Keep.KeepersNotYetChecked)
	assert.Nil(t, r.Keep.AsOf)
	assert.Nil(t, r.Keep.LastCheck)
}

func TestChannelFigures_F5_EveryChannelListed(t *testing.T) {
	f := newFiguresFixture(t)
	old := f.prodRun(time.Date(2026, 1, 5, 0, 0, 0, 0, time.UTC))
	f.videos("UCold", old, 3)
	f.videos("UCrunning", f.run(figuresNow.Add(-time.Hour), "manual", "running", nil), 2)
	f.videos("UCtiny", f.prodRun(figuresNow.Add(-time.Hour)), 3)
	// Known from the channel table only (an unsubscribed channel with no video,
	// or imported history): not listed.
	seedChannel(t, f.ctx, f.db, "UCimported", "Imported", 0, 0)
	seedFingerprintRow(t, f.ctx, f.db, "imp-1", "UCimported", "user_import", true)
	seedChannel(t, f.ctx, f.db, "UCtiny", "Tiny", 3, 1)

	p, err := ParsePeriod("2026-11-01", "2026-12-11")
	require.NoError(t, err)
	r := f.report(p)
	ids := make([]string, len(r.Channels))
	for i, c := range r.Channels {
		ids[i] = c.ChannelID
	}
	assert.Equal(t, []string{"UCold", "UCrunning", "UCtiny"}, ids, "ordered by channel_id")

	for _, id := range []string{"UCold", "UCrunning"} {
		c := f.row(p, id)
		assert.Equal(t, 0, c.PickedUp, id)
		assert.Equal(t, Rate{Status: StatusNoData}, c.DuplicateShare, id)
		assert.Nil(t, c.ChannelName, "no channel row means no name")
	}
	tiny := f.row(p, "UCtiny")
	assert.Equal(t, 3, tiny.PickedUp)
	require.NotNil(t, tiny.ChannelName)
	assert.Equal(t, "Tiny", *tiny.ChannelName)
}

func TestChannelFigures_F6_Duplicates(t *testing.T) {
	f := newFiguresFixture(t)
	r := f.prodRun(figuresNow.Add(-time.Hour))
	v := f.videos("UCdup", r, 10)
	f.duplicate(v[0])
	f.duplicate(v[1])
	f.duplicate(v[2])
	f.duplicate(v[2]) // two matches, one duplicate video
	// A legacy self-match row (the fingerprint is the video itself) is not a
	// duplicate.
	var self string
	require.NoError(t, f.db.QueryRowContext(f.ctx, `SELECT video_id FROM video WHERE id = ?`, v[3]).Scan(&self))
	seedMatchRow(t, f.ctx, f.db, v[3], seedFingerprintRow(t, f.ctx, f.db, self, "UCdup", "api_discovery", false))
	// A match whose fingerprint row was deleted still counts.
	f.duplicate(v[4])
	f.exec(`DELETE FROM title_fingerprint WHERE id = (SELECT matched_fingerprint_id FROM duplicate_match WHERE video_id = ?)`, v[4])
	// v[5] was excluded by every route: no match row, not a duplicate.

	c := f.row(AllTime, "UCdup")
	assert.Equal(t, 4, c.Duplicates)
	assert.Equal(t, measured(4, 10), c.DuplicateShare)
}

func TestChannelFigures_F7_DeliveryTrend(t *testing.T) {
	f := newFiguresFixture(t)
	earlier := f.prodRun(figuresNow.Add(-60 * 24 * time.Hour))
	recent := f.prodRun(figuresNow.Add(-10 * 24 * time.Hour))
	outside := f.prodRun(figuresNow.Add(-200 * 24 * time.Hour))
	ev := f.videos("UCtrend", earlier, 75)
	for _, k := range ev[:9] {
		f.deliver(k, earlier)
	}
	rv := f.videos("UCtrend", recent, 33)
	f.deliver(rv[0], recent)
	f.deliver(f.videos("UCtrend", outside, 5)[0], outside)
	f.videos("UConlyearlier", earlier, 4)

	r := f.report(AllTime)
	assert.Equal(t, 30, r.TrendWindows.Recent.Days)
	assert.Equal(t, 90, r.TrendWindows.Earlier.Days)
	assert.Equal(t, figuresNow, r.TrendWindows.Recent.To)
	assert.Equal(t, figuresNow.Add(-30*24*time.Hour), r.TrendWindows.Recent.From)
	assert.Equal(t, figuresNow.Add(-120*24*time.Hour), r.TrendWindows.Earlier.From)

	c := f.row(AllTime, "UCtrend")
	tr := c.DeliveryTrend
	assert.Equal(t, measured(1, 33), tr.Recent)
	assert.Equal(t, measured(9, 75), tr.Earlier)
	require.NotNil(t, tr.Direction)
	assert.Equal(t, DirectionDown, *tr.Direction)
	require.NotNil(t, tr.Change)
	assert.InDelta(t, 1.0/33-9.0/75, *tr.Change, 1e-12)
	assert.Nil(t, tr.LeftOutInitialBacklog)

	only := f.row(AllTime, "UConlyearlier").DeliveryTrend
	assert.Equal(t, Rate{Status: StatusNoData}, only.Recent)
	assert.Nil(t, only.Direction)
	assert.Nil(t, only.Change)

	// Changing the trend lengths moves the windows and nothing else.
	f.svc.settings = mapSettings{"channel_trend_recent_days": "90", "channel_trend_earlier_days": "30"}
	moved := f.row(AllTime, "UCtrend")
	assert.Equal(t, measured(10, 108), moved.DeliveryTrend.Recent)
	assert.Equal(t, Rate{Status: StatusNoData}, moved.DeliveryTrend.Earlier)
	moved.DeliveryTrend, c.DeliveryTrend = Trend{}, Trend{}
	assert.Equal(t, c, moved)
}

func TestTrendDirectionIsExact(t *testing.T) {
	// 1/3 and 2/6 are equal although their float quotients need not be.
	tr := deliveryTrend(measured(1, 3), measured(2, 6))
	require.NotNil(t, tr.Direction)
	assert.Equal(t, DirectionUnchanged, *tr.Direction)
	up := deliveryTrend(measured(2, 3), measured(1, 3))
	assert.Equal(t, DirectionUp, *up.Direction)
	// The smallest possible difference still has a direction.
	down := deliveryTrend(measured(1, 3), measured(1, 2))
	assert.Equal(t, DirectionDown, *down.Direction)
	slightlyUp := deliveryTrend(measured(1, 2), measured(1, 3))
	assert.Equal(t, DirectionUp, *slightlyUp.Direction)
}

func TestChannelFigures_F9_DetailEqualsRow(t *testing.T) {
	f := newFiguresFixture(t)
	r := f.prodRun(figuresNow.Add(-5 * 24 * time.Hour))
	v := f.videos("UCa", r, 6)
	f.deliver(v[0], r)
	f.duplicate(v[1])
	f.videos("UCb", r, 3)
	p, err := ParsePeriod("2026-12-01", "2026-12-11")
	require.NoError(t, err)

	detail, err := f.svc.ChannelDetail(f.ctx, "UCa", p, figuresNow)
	require.NoError(t, err)
	assert.Equal(t, f.row(p, "UCa"), detail.Figures)
	assert.Equal(t, f.report(p).Keep, detail.Keep)
	assert.Equal(t, f.report(p).TrendWindows, detail.TrendWindows)
	assert.Equal(t, PeriodView{Kind: "range", From: "2026-12-01", To: "2026-12-11"}, detail.Period)

	_, err = f.svc.ChannelDetail(f.ctx, "UCunknown", p, figuresNow)
	assert.ErrorIs(t, err, state.ErrNotFound)
}

// P1: the detail statement filters by channel inside the cohort, so SQLite
// uses the video.channel_id index instead of aggregating every channel.
func TestChannelFigures_P1_DetailFilterInsideCohort(t *testing.T) {
	f := newFiguresFixture(t)
	f.videos("UCa", f.prodRun(figuresNow.Add(-time.Hour)), 2)
	args := figuresArgs(AllTime, trendWindowsAt(figuresNow, 30, 90), "UCa")
	rows, err := f.db.QueryContext(f.ctx, "EXPLAIN QUERY PLAN "+channelFiguresSQL(true), args...)
	require.NoError(t, err)
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		require.NoError(t, rows.Scan(&id, &parent, &notused, &detail))
		plan = append(plan, detail)
	}
	require.NoError(t, rows.Err())
	joined := strings.Join(plan, "\n")
	assert.Contains(t, joined, "idx_video_channel_id (channel_id=?)", joined)
	assert.NotContains(t, joined, "SCAN v\n", joined)
}

type mapSettings map[string]string

func (m mapSettings) GetSetting(_ context.Context, key string) (string, error) { return m[key], nil }

// A recent video still on its way has no final outcome (NULL). The detail
// must not fail on it: the review found a 500 that would also make
// figurestiming exit 1 on the production copy.
func TestChannelDetail_RecentVideoWithoutFinalOutcome(t *testing.T) {
	f := newFiguresFixture(t)
	r := f.prodRun(figuresNow.Add(-time.Hour))
	f.videos("UCpending", r, 1)
	f.exec(`INSERT INTO video (video_id, channel_id, discovered_at, discovered_in_run_id, processing_state, final_outcome)
		VALUES ('pending1', 'UCpending', ?, ?, 'discovered', NULL)`, time.Now().UTC(), r)

	detail, err := f.svc.ChannelDetail(f.ctx, "UCpending", AllTime, figuresNow)
	require.NoError(t, err)
	require.Len(t, detail.RecentVideos, 2)
	var pending *VideoSummary
	for i := range detail.RecentVideos {
		if detail.RecentVideos[i].VideoID == "pending1" {
			pending = &detail.RecentVideos[i]
		}
	}
	require.NotNil(t, pending)
	assert.Nil(t, pending.FinalOutcome)
	body, err := json.Marshal(pending)
	require.NoError(t, err)
	assert.Contains(t, string(body), `"final_outcome":null`)
}
