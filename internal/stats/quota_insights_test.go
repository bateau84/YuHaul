package stats

// ARS-026 §7 conformance tests Q1–Q12, Q14 and Q15 (Q13 is in cmd/server):
// a file-backed database at migration head, the real handler and an injected
// clock.

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/store"
)

// oslo1540 is 15:40 in Oslo on quota day 11 Dec (ADR-047's example).
var oslo1540 = time.Date(2026, 12, 11, 14, 40, 0, 0, time.UTC)

type stubSchedule struct {
	st  scheduler.Status
	err error
}

func (s *stubSchedule) Status(context.Context, time.Time) (scheduler.Status, error) {
	return s.st, s.err
}

func scheduleOn(next string) *stubSchedule {
	return &stubSchedule{st: scheduler.Status{State: scheduler.StateOn, Enabled: true, NextRunAt: &next}}
}

type quotaFixture struct {
	t      *testing.T
	ctx    context.Context
	db     *sql.DB
	ledger *quota.Ledger
	svc    *Service
	now    time.Time
	sched  *stubSchedule
}

func newQuotaFixture(t *testing.T, now time.Time) *quotaFixture {
	t.Helper()
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "quota.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	ledger := quota.New(db)
	f := &quotaFixture{t: t, ctx: ctx, db: db, ledger: ledger, now: now, sched: &stubSchedule{st: scheduler.Status{State: "off"}}}
	f.svc = NewService(NewStore(db), &fakeSettings{}, ledger).WithScheduleStatus(f.sched)
	return f
}

type insightsWire struct {
	Budget    json.RawMessage   `json:"budget"`
	Breakdown json.RawMessage   `json:"breakdown"`
	Day       QuotaDay          `json:"day"`
	Days      []QuotaDaySummary `json:"days"`
	Forecast  *QuotaForecast    `json:"forecast"`
}

func (f *quotaFixture) request(query string) *httptest.ResponseRecorder {
	f.t.Helper()
	h := NewHandler(f.svc, slog.New(slog.NewTextHandler(io.Discard, nil))).WithClock(func() time.Time { return f.now })
	rec := httptest.NewRecorder()
	h.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/analytics/quota"+query, nil))
	return rec
}

func (f *quotaFixture) get(query string) insightsWire {
	f.t.Helper()
	rec := f.request(query)
	require.Equal(f.t, http.StatusOK, rec.Code, rec.Body.String())
	var out insightsWire
	require.NoError(f.t, json.Unmarshal(rec.Body.Bytes(), &out))
	return out
}

// row inserts one ledger row; recordedAt is a time.Time (driver format) or a
// string (stored as is). runID, outcome and status may be nil.
func (f *quotaFixture) row(date, op string, units, calls int, runID any, recordedAt any, outcome any, status any) int64 {
	f.t.Helper()
	res, err := f.db.ExecContext(f.ctx,
		`INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at, outcome_category, http_status)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, date, op, units, calls, runID, recordedAt, outcome, status)
	require.NoError(f.t, err)
	id, err := res.LastInsertId()
	require.NoError(f.t, err)
	return id
}

// run inserts a run. A "stopped" run is inserted running, marked and then
// stopped, as the triggers require.
func (f *quotaFixture) run(runType string, initiatedBy any, status string, reason any, scanOutcome any) int64 {
	f.t.Helper()
	insertStatus := status
	if status == "stopped" {
		insertStatus = "running"
	}
	res, err := f.db.ExecContext(f.ctx,
		`INSERT INTO run (run_type, status, initiated_by, interrupt_reason, discovery_scan_outcome) VALUES (?, ?, ?, ?, ?)`,
		runType, insertStatus, initiatedBy, reason, scanOutcome)
	require.NoError(f.t, err)
	id, err := res.LastInsertId()
	require.NoError(f.t, err)
	if status == "stopped" {
		_, err = f.db.ExecContext(f.ctx, `UPDATE run SET stop_requested_at = '2026-12-01T10:00:00Z' WHERE id = ?`, id)
		require.NoError(f.t, err)
		_, err = f.db.ExecContext(f.ctx, `UPDATE run SET status = 'stopped' WHERE id = ?`, id)
		require.NoError(f.t, err)
	}
	return id
}

// costedRun inserts an ended production run whose ledger rows cost units.
func (f *quotaFixture) costedRun(status string, units int) int64 {
	f.t.Helper()
	id := f.run("scheduled", "schedule", status, nil, nil)
	if units > 0 {
		f.row("2026-12-01", "videos_list", units, units, id, time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC), nil, nil)
	}
	return id
}

func at(h, m, s int) time.Time { return time.Date(2026, 12, 11, h, m, s, 0, time.UTC) }

// Q1: no date is today with a forecast; budget and breakdown are today's
// values, as QuotaStatus reports them (same rows, same limit, same reset).
func TestQuotaInsightsQ1TodayByDefault(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	f.row("2026-12-11", "videos_list", 3, 3, nil, at(9, 0, 0), nil, nil)
	f.row("2026-12-11", "playlist_items_insert", 100, 2, nil, at(9, 5, 0), "success", 200)
	f.row("2026-12-10", "videos_list", 7, 7, nil, time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC), nil, nil)

	got, err := f.svc.QuotaInsights(f.ctx, "", f.now)
	require.NoError(t, err)
	assert.Equal(t, "2026-12-11", got.Day.Date)
	assert.True(t, got.Day.IsToday)
	assert.NotNil(t, got.Forecast)
	assert.Equal(t, "2026-12-11", got.Budget.Date)
	assert.Equal(t, 10000, got.Budget.DailyLimit)
	assert.Equal(t, 103, got.Budget.Consumed)
	assert.Equal(t, 9897, got.Budget.Remaining)
	assert.Equal(t, time.Date(2026, 12, 12, 8, 0, 0, 0, time.UTC), got.Budget.NextReset.UTC())
	assert.Equal(t, []QuotaBreakdown{
		{Date: "2026-12-11", Operation: "playlist_items_insert", Units: 100, CallCount: 2},
		{Date: "2026-12-11", Operation: "videos_list", Units: 3, CallCount: 3},
	}, got.Breakdown)
	assert.Equal(t, 103, got.Day.Units)

	wire := f.get("")
	assert.Equal(t, "2026-12-11", wire.Day.Date)
	require.NotNil(t, wire.Forecast)
}

// Q2: today−13 is accepted; anything else malformed or out of range is 400.
func TestQuotaInsightsQ2DateValidation(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	assert.Equal(t, "2026-11-28", f.get("?date=2026-11-28").Day.Date)
	assert.Nil(t, f.get("?date=2026-11-28").Forecast)
	for _, q := range []string{"?date=2026-11-27", "?date=2026-12-12", "?date=2026-02-30", "?date=11-12-2026", "?date="} {
		rec := f.request(q)
		assert.Equal(t, http.StatusBadRequest, rec.Code, q)
		assert.JSONEq(t, `{"error":"invalid_date"}`, rec.Body.String(), q)
	}
}

// Q3: day bounds across daylight-saving changes and a stored schedule.
func TestQuotaInsightsQ3DayBounds(t *testing.T) {
	spring := newQuotaFixture(t, time.Date(2026, 3, 8, 20, 0, 0, 0, time.UTC))
	d := spring.get("").Day
	assert.Equal(t, "2026-03-08", d.Date)
	assert.Equal(t, "2026-03-08T08:00:00Z", d.StartsAt)
	assert.Equal(t, "2026-03-09T07:00:00Z", d.EndsAt)
	assert.Len(t, d.Hours, 23)

	autumn := newQuotaFixture(t, time.Date(2026, 11, 1, 20, 0, 0, 0, time.UTC))
	d = autumn.get("").Day
	assert.Equal(t, "2026-11-01T07:00:00Z", d.StartsAt)
	assert.Equal(t, "2026-11-02T08:00:00Z", d.EndsAt)
	assert.Len(t, d.Hours, 25)
	assert.Equal(t, "2026-11-02T07:00:00Z", d.Hours[24].StartsAt)

	plain := newQuotaFixture(t, oslo1540)
	d = plain.get("").Day
	assert.Len(t, d.Hours, 24)
	assert.Equal(t, "2026-12-11T08:00:00Z", d.StartsAt)
	assert.Equal(t, "2026-12-11T08:00:00Z", d.Hours[0].StartsAt)
	assert.Equal(t, "America/Los_Angeles", d.ResetZone)

	require.NoError(t, plain.ledger.SetResetSchedule(plain.ctx, "Europe/Oslo", "00:00"))
	d = plain.get("").Day
	assert.Equal(t, "2026-12-11", d.Date)
	assert.Equal(t, "2026-12-10T23:00:00Z", d.StartsAt)
	assert.Equal(t, "Europe/Oslo", d.ResetZone)
	assert.Equal(t, "2026-11-27T23:00:00Z", plain.get("").Days[0].StartsAt)
}

// Q4: hour placement at the bucket edges, identical for both stored formats.
func TestQuotaInsightsQ4HourPlacement(t *testing.T) {
	for name, format := range map[string]func(time.Time) any{
		"driver time":    func(t time.Time) any { return t },
		"column default": func(t time.Time) any { return t.Format("2006-01-02T15:04:05Z") },
	} {
		t.Run(name, func(t *testing.T) {
			f := newQuotaFixture(t, oslo1540)
			f.row("2026-12-11", "videos_list", 1, 1, nil, format(at(8, 0, 0)), nil, nil)
			f.row("2026-12-11", "videos_list", 2, 2, nil, format(at(8, 59, 59)), nil, nil)
			f.row("2026-12-11", "videos_list", 4, 4, nil, format(at(9, 0, 0)), nil, nil)
			// Labelled today but recorded half an hour before the day starts
			// (possible after a reset-schedule change): counted, in no hour.
			f.row("2026-12-11", "videos_list", 8, 8, nil, format(at(7, 30, 0)), nil, nil)
			d := f.get("").Day
			require.Len(t, d.Hours[0].Activities, 1)
			assert.Equal(t, ActivityTotal{Activity: "discovery", Units: 3, Calls: 3}, d.Hours[0].Activities[0])
			assert.Equal(t, []HourOperation{{OperationType: "videos_list", Units: 4, Calls: 4}}, d.Hours[1].Operations)
			assert.Empty(t, d.Hours[2].Activities)
			assert.Equal(t, 8, d.UnplacedUnits)
			assert.Equal(t, 15, d.Units)
			require.Len(t, d.Operations, 1)
			assert.Equal(t, "2026-12-11T07:30:00Z", *d.Operations[0].FirstAt, "placed, so it still has a time")
			assert.Equal(t, "2026-12-11T09:00:00Z", *d.Operations[0].LastAt)
		})
	}
}

// Q5: the activity map, keeper only with keeper rows, documented unit cost.
func TestQuotaInsightsQ5ActivitiesAndOperations(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	ts := at(9, 0, 0)
	for _, op := range []string{"subscriptions_list", "channels_list", "playlist_items_list", "videos_list", "search_list"} {
		f.row("2026-12-11", op, 1, 1, nil, ts, "success", 200)
	}
	f.row("2026-12-11", "playlist_items_insert", 100, 2, nil, ts, "success", 200)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, nil, ts, "quota", 403)
	f.row("2026-12-11", "playlists_list", 3, 3, nil, ts, "success", 200)
	f.row("2026-12-11", "mystery_call", 7, 1, nil, ts, nil, nil)

	d := f.get("").Day
	assert.Equal(t, []ActivityTotal{
		{Activity: "discovery", Units: 5, Calls: 5},
		{Activity: "delivery", Units: 101, Calls: 3},
		{Activity: "playlist_list", Units: 3, Calls: 3},
		{Activity: "other", Units: 7, Calls: 1},
	}, d.Activities)
	byOp := map[string]OperationTotal{}
	for _, o := range d.Operations {
		byOp[o.OperationType] = o
	}
	assert.Equal(t, 50, byOp["playlist_items_insert"].UnitCost)
	assert.Equal(t, 101, byOp["playlist_items_insert"].Units)
	assert.Equal(t, "other", byOp["mystery_call"].Activity)
	assert.Equal(t, 1, byOp["mystery_call"].UnitCost)
	assert.Equal(t, 100, byOp["search_list"].UnitCost)
	assert.Equal(t, "discovery", byOp["search_list"].Activity)
	assert.Equal(t, "playlist_items_insert", d.Operations[0].OperationType, "ordered by units")

	f.row("2026-12-11", "keeper_playlist_items_list", 2, 2, nil, ts, "success", 200)
	d = f.get("").Day
	names := []string{}
	for _, a := range d.Activities {
		names = append(names, a.Activity)
	}
	assert.Equal(t, []string{"discovery", "delivery", "playlist_list", "keeper", "other"}, names)
}

// Q6: hauls and outside-haul sessions in time order, joined run facts, and
// failed and not-recorded split.
func TestQuotaInsightsQ6Spenders(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	a := f.run("manual", "run_now", "completed", nil, nil)
	b := f.run("scheduled", "schedule", "completed", nil, nil)
	f.row("2026-12-11", "playlist_items_list", 68, 68, a, at(9, 12, 5), nil, nil)
	f.row("2026-12-11", "playlist_items_insert", 400, 8, a, at(9, 14, 0), "success", 200)
	f.row("2026-12-11", "playlist_items_insert", 50, 1, a, at(9, 15, 40), "transient", 500)
	f.row("2026-12-11", "videos_list", 3, 3, a, at(9, 13, 0), "permanent", 400)
	f.row("2026-12-11", "playlist_items_insert", 319, 7, b, at(11, 0, 0), "success", 200)
	base := at(8, 42, 10)
	for _, off := range []int{0, 1, 100, 400} {
		f.row("2026-12-11", "playlists_list", 1, 1, nil, base.Add(time.Duration(off)*time.Second), "success", 200)
	}

	sp := f.get("").Day.Spenders
	require.Len(t, sp, 4)
	assert.Equal(t, "outside_haul", sp[0].Kind)
	assert.Equal(t, "playlist_list", sp[0].Activity)
	assert.Equal(t, "2026-12-11T08:42:10Z", *sp[0].FirstAt)
	assert.Equal(t, "2026-12-11T08:43:50Z", *sp[0].LastAt)
	assert.Equal(t, 3, sp[0].Units)
	assert.Nil(t, sp[0].HaulFields)
	assert.Equal(t, "2026-12-11T08:48:50Z", *sp[1].FirstAt)
	assert.Equal(t, 1, sp[1].Calls)

	assert.Equal(t, "haul", sp[2].Kind)
	require.NotNil(t, sp[2].HaulFields)
	assert.Equal(t, a, sp[2].RunID)
	assert.Equal(t, "manual", *sp[2].RunType)
	assert.Equal(t, "run_now", *sp[2].InitiatedBy)
	assert.Equal(t, "completed", *sp[2].RunStatus)
	assert.Equal(t, "2026-12-11T09:12:05Z", *sp[2].FirstAt)
	assert.Equal(t, "2026-12-11T09:15:40Z", *sp[2].LastAt)
	assert.Equal(t, 521, sp[2].Units)
	assert.Equal(t, UnitsCalls{Units: 53, Calls: 4}, sp[2].Failed)
	assert.Equal(t, UnitsCalls{Units: 68, Calls: 68}, sp[2].NotRecorded)
	assert.Equal(t, []ActivityUnits{{Activity: "discovery", Units: 71}, {Activity: "delivery", Units: 450}}, sp[2].Activities)
	assert.Equal(t, b, sp[3].RunID)
	assert.Equal(t, "scheduled", *sp[3].RunType)
	assert.Equal(t, UnitsCalls{}, sp[3].Failed)

	raw := f.request("").Body.String()
	assert.Contains(t, raw, `"kind":"outside_haul","activity":"playlist_list"`, "no run fields on outside-haul sessions")
	assert.NotContains(t, raw[:strings.Index(raw, `"kind":"haul"`)], `"run_id"`)
}

// Q6 edges: a row exactly 120 s after the session's latest row joins it, one
// at 121 s starts a new one, and a row of another activity in between ends
// the session.
func TestQuotaInsightsQ6SessionEdges(t *testing.T) {
	sessions := func(f *quotaFixture) []string {
		var out []string
		for _, s := range f.get("").Day.Spenders {
			out = append(out, fmt.Sprintf("%s %s-%s %d", s.Activity, (*s.FirstAt)[11:19], (*s.LastAt)[11:19], s.Calls))
		}
		return out
	}
	t.Run("120 s joins, 121 s splits", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		base := at(9, 0, 0)
		for _, off := range []int{0, 120, 241} {
			f.row("2026-12-11", "playlists_list", 1, 1, nil, base.Add(time.Duration(off)*time.Second), "success", 200)
		}
		assert.Equal(t, []string{"playlist_list 09:00:00-09:02:00 2", "playlist_list 09:04:01-09:04:01 1"}, sessions(f))
	})
	t.Run("another activity in between ends the session", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		base := at(9, 0, 0)
		f.row("2026-12-11", "playlists_list", 1, 1, nil, base, "success", 200)
		f.row("2026-12-11", "mystery_call", 1, 1, nil, base.Add(10*time.Second), nil, nil)
		f.row("2026-12-11", "playlists_list", 1, 1, nil, base.Add(20*time.Second), "success", 200)
		assert.Equal(t, []string{"playlist_list 09:00:00-09:00:00 1", "other 09:00:10-09:00:10 1", "playlist_list 09:00:20-09:00:20 1"}, sessions(f))
	})
}

// Q7: result groups in order, NULL as not_recorded, status split kept.
func TestQuotaInsightsQ7Outcomes(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	ts := at(10, 0, 0)
	f.row("2026-12-11", "videos_list", 5, 5, nil, ts, "success", 200)
	f.row("2026-12-11", "playlist_items_list", 3, 3, nil, ts, "transient", 503)
	f.row("2026-12-11", "playlist_items_insert", 50, 1, nil, ts, "transient", 500)
	f.row("2026-12-11", "playlist_items_list", 3, 3, nil, ts, "transient", nil)
	f.row("2026-12-11", "videos_list", 1, 1, nil, ts, "permanent", 400)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, nil, ts, "quota", 403)
	f.row("2026-12-11", "videos_list", 1, 1, nil, ts, "auth", 401)
	f.row("2026-12-11", "playlist_items_list", 9, 9, nil, ts, nil, nil)

	out := f.get("").Day.Outcomes
	names := []string{}
	for _, o := range out {
		names = append(names, o.Outcome)
	}
	assert.Equal(t, []string{"success", "transient", "permanent", "quota", "auth", "not_recorded"}, names)
	tr := out[1]
	assert.Equal(t, 56, tr.Units)
	require.Len(t, tr.Operations, 3)
	assert.Equal(t, "playlist_items_insert", tr.Operations[0].OperationType)
	assert.Equal(t, int64(500), *tr.Operations[0].HTTPStatus)
	assert.Nil(t, tr.Operations[1].HTTPStatus, "null status first among equals of one operation")
	assert.Equal(t, int64(503), *tr.Operations[2].HTTPStatus)
	assert.Equal(t, 9, out[5].Units)
}

// Q8: the first quota refusal ties on ts by lowest id; outside a haul is null.
func TestQuotaInsightsQ8FirstQuotaRefusal(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	r1 := f.run("manual", "run_now", "completed", nil, nil)
	r2 := f.run("scheduled", "schedule", "completed", nil, nil)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, r2, at(14, 12, 31), "quota", 403)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, r1, at(14, 12, 31), "quota", 403)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, nil, "garbage", "quota", 403)
	r := f.get("").Day.FirstQuotaRefusal
	require.NotNil(t, r)
	assert.Equal(t, "2026-12-11T14:12:31Z", r.At)
	assert.Equal(t, r2, *r.RunID)

	f.row("2026-12-08", "playlists_list", 1, 1, nil, time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC), "quota", 403)
	r = f.get("?date=2026-12-08").Day.FirstQuotaRefusal
	require.NotNil(t, r)
	assert.Nil(t, r.RunID)
	assert.Nil(t, f.get("?date=2026-12-07").Day.FirstQuotaRefusal)
}

// Q9: 14 days oldest first, empty days included.
func TestQuotaInsightsQ9Days(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	f.row("2026-11-28", "videos_list", 612, 590, nil, time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC), nil, nil)
	f.row("2026-12-08", "videos_list", 9999, 9999, nil, time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC), "success", 200)
	f.row("2026-12-08", "playlist_items_insert", 1, 1, nil, time.Date(2026, 12, 8, 22, 12, 31, 0, time.UTC), "quota", 403)
	f.row("2026-12-08", "playlist_items_insert", 1, 1, nil, time.Date(2026, 12, 8, 22, 40, 0, 0, time.UTC), "quota", 403)
	f.row("2026-11-27", "videos_list", 5, 5, nil, time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC), nil, nil)

	days := f.get("").Days
	require.Len(t, days, 14)
	assert.Equal(t, QuotaDaySummary{Date: "2026-11-28", StartsAt: "2026-11-28T08:00:00Z", Units: 612, Calls: 590}, days[0])
	assert.Equal(t, "2026-12-11", days[13].Date)
	assert.Equal(t, 0, days[13].Units)
	d8 := days[10]
	assert.Equal(t, "2026-12-08", d8.Date)
	assert.Equal(t, 10001, d8.Units)
	assert.Equal(t, 2, d8.QuotaRefusals)
	assert.Equal(t, "2026-12-08T22:12:31Z", *d8.FirstQuotaRefusalAt)
	assert.Nil(t, days[1].FirstQuotaRefusalAt)
}

// Q10: the estimate's candidates, exclusions, median and left_out (ARS-026
// §4.8 as amended in b499720: stopped hauls are left out).
func TestQuotaInsightsQ10Estimate(t *testing.T) {
	t.Run("seven counted from a mixed history", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		// Oldest first; examined newest first.
		f.costedRun("completed", 380)
		f.costedRun("completed", 500)
		f.costedRun("completed", 420)
		f.costedRun("completed", 350)
		f.costedRun("failed", 905)
		f.costedRun("failed", 288)
		retry := f.run("manual", "queue_retry", "completed", nil, nil)
		f.row("2026-12-01", "videos_list", 1, 1, retry, at(1, 0, 0), nil, nil)
		interrupted := f.run("scheduled", "schedule", "interrupted", nil, nil)
		f.row("2026-12-01", "videos_list", 1, 1, interrupted, at(1, 0, 0), nil, nil)
		f.costedRun("stopped", 600)
		discarded := f.run("manual", "run_now", "failed",
			diag.Facts{Phase: "unknown", Operation: "discard_run", Code: "snapshot_unavailable"}.String(), nil)
		f.row("2026-12-01", "videos_list", 50, 50, discarded, at(1, 0, 0), nil, nil)
		cut := f.run("scheduled", "schedule", "completed", nil, "cut_short")
		f.row("2026-12-01", "videos_list", 60, 60, cut, at(1, 0, 0), nil, nil)
		deferred := f.costedRun("completed", 70)
		_, err := f.db.ExecContext(f.ctx, `INSERT INTO video (video_id, channel_id, discovered_at, processing_state) VALUES ('v1', 'UC1', '2026-12-01T00:00:00Z', 'discovered')`)
		require.NoError(t, err)
		_, err = f.db.ExecContext(f.ctx, `INSERT INTO run_video_outcome (run_id, video_id, final_outcome, deferred_reason, updated_at) VALUES (?, 1, 'deferred', 'quota_exhausted', '2026-12-01T00:00:00Z')`, deferred)
		require.NoError(t, err)
		refused := f.costedRun("completed", 80)
		f.row("2026-12-01", "playlist_items_insert", 1, 1, refused, at(1, 0, 0), "quota", 403)
		f.costedRun("completed", 400)

		est := f.get("").Forecast.Estimate
		require.NotNil(t, est)
		assert.Equal(t, HaulEstimate{Median: 400, Min: 288, Max: 905, Hauls: 7, LeftOut: 5}, *est)
	})
	t.Run("two counted is no estimate", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		f.costedRun("completed", 100)
		f.costedRun("completed", 200)
		f.costedRun("stopped", 300)
		assert.Nil(t, f.get("").Forecast.Estimate)
	})
	t.Run("an even count rounds the median half up", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		for _, c := range []int{100, 200, 301, 400} {
			f.costedRun("completed", c)
		}
		est := f.get("").Forecast.Estimate
		require.NotNil(t, est)
		assert.Equal(t, 251, est.Median)
		assert.Equal(t, 4, est.Hauls)
	})
	t.Run("a cost-0 haul is not counted", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		for _, c := range []int{100, 200, 300} {
			f.costedRun("completed", c)
		}
		f.costedRun("completed", 0)
		est := f.get("").Forecast.Estimate
		require.NotNil(t, est)
		assert.Equal(t, HaulEstimate{Median: 200, Min: 100, Max: 300, Hauls: 3, LeftOut: 1}, *est)
	})
	t.Run("a legacy run ended by the user is not counted", func(t *testing.T) {
		f := newQuotaFixture(t, oslo1540)
		for _, c := range []int{100, 200, 300} {
			f.costedRun("completed", c)
		}
		ended := f.run("scheduled", nil, "failed",
			diag.Facts{Phase: "unknown", Operation: "end_legacy_run", Code: "ended_by_user"}.String(), nil)
		f.row("2026-12-01", "videos_list", 5, 5, ended, at(1, 0, 0), nil, nil)
		assert.Equal(t, 1, f.get("").Forecast.Estimate.LeftOut)
	})
}

// Q11: every fit state through the real handler.
func TestQuotaInsightsQ11FitStates(t *testing.T) {
	const before, after = "2026-12-11T18:00:00+01:00", "2026-12-12T10:00:00+01:00"
	setup := func(t *testing.T, used int, withEstimate bool) *quotaFixture {
		f := newQuotaFixture(t, oslo1540)
		if withEstimate {
			for _, c := range []int{288, 400, 905} {
				f.costedRun("completed", c)
			}
		}
		if used > 0 {
			f.row("2026-12-11", "videos_list", used, used, nil, at(9, 0, 0), nil, nil)
		}
		return f
	}
	cases := []struct {
		name       string
		used       int
		estimate   bool
		limit      *int
		schedule   *stubSchedule
		state      string
		compared   any
		afterReset bool
	}{
		{"scheduling off keeps the estimate", 792, true, nil, &stubSchedule{st: scheduler.Status{State: "off"}}, "scheduling_off", nil, false},
		{"stopped state is not on", 792, true, nil, &stubSchedule{st: scheduler.Status{State: "stopped"}}, "scheduling_off", nil, false},
		{"fits", 792, true, nil, scheduleOn(before), "fits", "remaining", false},
		{"tight at 610", 9390, true, nil, scheduleOn(before), "tight", "remaining", false},
		{"tight at 350", 9650, true, nil, scheduleOn(before), "tight", "remaining", false},
		{"not enough at 120", 9880, true, nil, scheduleOn(before), "not_enough", "remaining", false},
		{"no estimate", 792, false, nil, scheduleOn(before), "no_estimate", nil, false},
		{"unlimited fits", 9880, true, ptr(0), scheduleOn(before), "fits", "remaining", false},
		{"exactly at the reset counts as after it", 9880, true, nil, scheduleOn("2026-12-12T09:00:00+01:00"), "after_reset", "limit", true},
		{"after the reset", 9880, true, nil, scheduleOn(after), "after_reset", "limit", true},
		{"after the reset, limit 600", 0, true, ptr(600), scheduleOn(after), "tight", "limit", true},
		{"after the reset, limit 200", 0, true, ptr(200), scheduleOn(after), "not_enough", "limit", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := setup(t, tc.used, tc.estimate)
			if tc.limit != nil {
				require.NoError(t, f.ledger.SetDailyLimit(f.ctx, *tc.limit))
			}
			f.sched.st, f.sched.err = tc.schedule.st, nil
			fc := f.get("").Forecast
			require.NotNil(t, fc)
			assert.Equal(t, tc.state, fc.State)
			assert.Equal(t, tc.afterReset, fc.NextHaulAfterReset)
			if tc.compared == nil {
				assert.Nil(t, fc.ComparedWith)
			} else {
				require.NotNil(t, fc.ComparedWith)
				assert.Equal(t, tc.compared, *fc.ComparedWith)
			}
			assert.Equal(t, tc.estimate, fc.Estimate != nil)
			if tc.schedule.st.State == scheduler.StateOn {
				assert.Equal(t, *tc.schedule.st.NextRunAt, *fc.NextHaulAt)
			} else {
				assert.Nil(t, fc.NextHaulAt)
				assert.Equal(t, tc.schedule.st.State, fc.ScheduleState)
			}
			assert.Equal(t, "2026-12-12T08:00:00Z", *fc.ResetAt)
		})
	}
	t.Run("remaining is today's", func(t *testing.T) {
		f := setup(t, 792, true)
		f.sched.st = scheduleOn(before).st
		assert.Equal(t, 9208, f.get("").Forecast.Remaining)
	})
	t.Run("a past day has no forecast", func(t *testing.T) {
		f := setup(t, 0, true)
		f.sched.st = scheduleOn(before).st
		assert.Nil(t, f.get("?date=2026-12-08").Forecast)
		assert.Contains(t, f.request("?date=2026-12-08").Body.String(), `"forecast":null`)
	})
	t.Run("a scheduler error is a 500 with no body parts", func(t *testing.T) {
		f := setup(t, 0, false)
		f.sched.err = fmt.Errorf("boom")
		rec := f.request("")
		assert.Equal(t, http.StatusInternalServerError, rec.Code)
		assert.JSONEq(t, `{"error":"failed to load quota status"}`, rec.Body.String())
	})
	t.Run("no scheduler wired is off", func(t *testing.T) {
		f := setup(t, 0, false)
		f.svc.schedule = nil
		fc := f.get("").Forecast
		assert.Equal(t, "scheduling_off", fc.State)
		assert.Equal(t, "off", fc.ScheduleState)
	})
}

// Q12: rows from every writer are placed; an unparsable time is counted only
// in totals and unplaced_units.
func TestQuotaInsightsQ12Writers(t *testing.T) {
	now := time.Now()
	f := newQuotaFixture(t, now)
	require.NoError(t, f.ledger.RecordCalls(f.ctx, sql.NullInt64{}, quota.OpVideosList, 4))
	require.NoError(t, f.ledger.RecordAttempt(f.ctx, sql.NullInt64{}, quota.OpChannelsList, now, quota.OutcomeSuccess, sql.NullInt64{Int64: 200, Valid: true}))
	hold, err := f.ledger.Acquire(f.ctx, quota.OpPlaylistItemsList)
	require.NoError(t, err)
	require.NoError(t, hold.Admit(f.ctx))
	require.NoError(t, hold.Finalize(f.ctx, sql.NullInt64{}, quota.OutcomeTransient, sql.NullInt64{Int64: 503, Valid: true}))

	d := f.get("").Day
	assert.Equal(t, 6, d.Units)
	assert.Equal(t, 0, d.UnplacedUnits)
	placedHours := 0
	for _, h := range d.Hours {
		for _, a := range h.Activities {
			placedHours += a.Units
		}
	}
	assert.Equal(t, 6, placedHours)

	f.row(d.Date, "videos_list", 9, 9, nil, "garbage", nil, nil)
	d = f.get("").Day
	assert.Equal(t, 15, d.Units)
	assert.Equal(t, 9, d.UnplacedUnits)
	unplacedSessions := 0
	for _, s := range d.Spenders {
		if s.FirstAt == nil {
			unplacedSessions++
			assert.Equal(t, 9, s.Units)
		}
	}
	assert.Equal(t, 1, unplacedSessions)
	assert.Equal(t, 0, f.get("").Days[13].QuotaRefusals)
}

func explain(t *testing.T, db *sql.DB, q string, args ...any) string {
	t.Helper()
	rows, err := db.Query("EXPLAIN QUERY PLAN "+q, args...)
	require.NoError(t, err)
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var id, parent, notused int
		var detail string
		require.NoError(t, rows.Scan(&id, &parent, &notused, &detail))
		b.WriteString(detail + "\n")
	}
	require.NoError(t, rows.Err())
	return b.String()
}

// Q14 (plan): every ledger read is an index search, never a scan, both
// without statistics (production today) and after ANALYZE on a ledger shaped
// like production's, where a planner could otherwise prefer the run_id index
// for the outside-haul read and visit every outside-haul row ever written.
func TestQuotaInsightsQ14QueryPlans(t *testing.T) {
	for _, analyzed := range []bool{false, true} {
		t.Run(fmt.Sprintf("analyzed=%v", analyzed), func(t *testing.T) { checkQuotaPlans(t, analyzed) })
	}
}

func checkQuotaPlans(t *testing.T, analyzed bool) {
	f := newQuotaFixture(t, oslo1540)
	if analyzed {
		for d := 0; d < 30; d++ {
			day := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC).AddDate(0, 0, -d)
			run := f.run("scheduled", "schedule", "completed", nil, nil)
			for i := 0; i < 200; i++ {
				f.row(day.Format("2006-01-02"), "playlist_items_list", 1, 1, run, day.Add(time.Duration(i)*time.Second), "success", 200)
			}
			f.row(day.Format("2006-01-02"), "playlists_list", 1, 1, nil, day.Add(time.Hour), "success", 200)
		}
		_, err := f.db.Exec(`ANALYZE`)
		require.NoError(t, err)
	}
	for name, p := range map[string]string{
		"Q-day":     explain(t, f.db, qDay, 0, 0, 0, "2026-12-11"),
		"Q-outside": explain(t, f.db, qOutside, "2026-12-11"),
		"Q-refusal": explain(t, f.db, qRefusal, "2026-12-11"),
		"Q-days":    explain(t, f.db, qDays, "2026-11-28", "2026-12-11"),
		"breakdown": explain(t, f.db, qBreakdown, "2026-12-11"),
	} {
		t.Logf("%s plan:\n%s", name, p)
		assert.Contains(t, p, "SEARCH quota_ledger USING INDEX idx_quota_ledger_date", name)
		assert.NotContains(t, p, "SCAN quota_ledger", name)
	}
	for name, p := range map[string]string{
		"quota refused": explain(t, f.db, qRunQuotaRefused, 1),
		"cost":          explain(t, f.db, qRunCost, 1),
	} {
		t.Logf("%s plan:\n%s", name, p)
		assert.Contains(t, p, "SEARCH quota_ledger USING INDEX idx_quota_ledger_run_id", name)
		assert.NotContains(t, p, "SCAN quota_ledger", name)
	}
	p := explain(t, f.db, qRunDeferredForQuota, 1)
	t.Logf("deferred plan:\n%s", p)
	assert.Contains(t, p, "SEARCH run_video_outcome USING INDEX sqlite_autoindex_run_video_outcome_1 (run_id=?)")
	p = explain(t, f.db, qCandidates, estimateCandidates)
	t.Logf("candidates plan:\n%s", p)
	assert.NotContains(t, p, "quota_ledger")
}

// Q14 (timing): 14 days × 10,000 rows plus 20 hauls, median of 5 requests
// through the real handler. Always reported; the 1 s ceiling is asserted
// only on a quiet host and never under the race detector (ADR-027 D11).
func TestQuotaInsightsQ14Timing(t *testing.T) {
	if testing.Short() {
		t.Skip("timing report runs without -short")
	}
	f := newQuotaFixture(t, oslo1540)
	f.sched.st = scheduleOn("2026-12-11T18:00:00+01:00").st
	tx, err := f.db.Begin()
	require.NoError(t, err)
	var runs []int64
	for i := range 20 {
		res, err := tx.Exec(`INSERT INTO run (run_type, status, initiated_by) VALUES ('scheduled', 'completed', 'schedule')`)
		require.NoError(t, err)
		id, _ := res.LastInsertId()
		runs = append(runs, id)
		_ = i
	}
	stmt, err := tx.Prepare(`INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at, outcome_category, http_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
	require.NoError(t, err)
	ops := []string{"videos_list", "playlist_items_list", "channels_list", "playlist_items_insert", "playlists_list"}
	outcomes := []any{nil, "success", "success", "transient", "quota"}
	for d := range 14 {
		day := time.Date(2026, 11, 28+d, 8, 0, 0, 0, time.UTC)
		label := day.Format("2006-01-02")
		for i := range 10000 {
			var run any
			if i%10 != 0 {
				run = runs[i%20]
			}
			_, err := stmt.Exec(label, ops[i%5], 1, 1, run, day.Add(time.Duration(i)*8*time.Second), outcomes[i%5], 200)
			require.NoError(t, err)
		}
	}
	require.NoError(t, stmt.Close())
	require.NoError(t, tx.Commit())

	var took []time.Duration
	for range 5 {
		start := time.Now()
		rec := f.request("")
		took = append(took, time.Since(start))
		require.Equal(t, http.StatusOK, rec.Code)
	}
	sort.Slice(took, func(i, j int) bool { return took[i] < took[j] })
	median := took[2]
	load, loadErr := loadAverage()
	quiet := !raceEnabled && loadErr == nil && load <= 0.5*float64(runtime.NumCPU())+1
	t.Logf("Q14 RESULT median=%s runs=%v target=300ms ceiling=1s num_cpu=%d load=%.2f ceiling_asserted=%v", median, took, runtime.NumCPU(), load, quiet)
	if quiet {
		assert.Less(t, median, time.Second)
	}
}

func loadAverage() (float64, error) {
	b, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return 0, err
	}
	fields := strings.Fields(string(b))
	if len(fields) == 0 {
		return 0, fmt.Errorf("empty /proc/loadavg")
	}
	return strconv.ParseFloat(fields[0], 64)
}

// Q15: a request writes nothing.
func TestQuotaInsightsQ15ReadOnly(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	f.sched.st = scheduleOn("2026-12-11T18:00:00+01:00").st
	for _, c := range []int{288, 400, 905} {
		f.costedRun("completed", c)
	}
	f.row("2026-12-11", "videos_list", 3, 3, nil, at(9, 0, 0), nil, nil)
	counts := func() map[string]int {
		rows, err := f.db.Query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
		require.NoError(t, err)
		var names []string
		for rows.Next() {
			var n string
			require.NoError(t, rows.Scan(&n))
			names = append(names, n)
		}
		require.NoError(t, rows.Close())
		out := map[string]int{}
		for _, n := range names {
			var c int
			require.NoError(t, f.db.QueryRow(`SELECT COUNT(*) FROM "`+n+`"`).Scan(&c))
			out[n] = c
		}
		return out
	}
	before := counts()
	f.get("")
	f.get("?date=2026-12-08")
	assert.Equal(t, before, counts())
}
