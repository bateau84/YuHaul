//go:build unix

package stats

// ARS-026 §6 timing gate and scale check: CPU time per request (getrusage
// user+system of this process) through the real handler, sequentially, after
// runtime.GC(). Wall time is reported only. Both are skipped with -short and
// report-only under -race.

import (
	"database/sql"
	"net/http"
	"runtime"
	"sort"
	"syscall"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func processCPU(t *testing.T) time.Duration {
	t.Helper()
	var ru syscall.Rusage
	require.NoError(t, syscall.Getrusage(syscall.RUSAGE_SELF, &ru))
	return time.Duration(ru.Utime.Nano() + ru.Stime.Nano())
}

// measureQuota returns the median and max CPU time of n requests, and logs
// wall time.
func measureQuota(t *testing.T, f *quotaFixture, name, query string, n int) (median, maxCPU time.Duration) {
	t.Helper()
	cpu := make([]time.Duration, 0, n)
	wall := make([]time.Duration, 0, n)
	for range n {
		runtime.GC()
		c0, w0 := processCPU(t), time.Now()
		rec := f.request(query)
		wall = append(wall, time.Since(w0))
		cpu = append(cpu, processCPU(t)-c0)
		require.Equal(t, http.StatusOK, rec.Code)
	}
	sort.Slice(cpu, func(i, j int) bool { return cpu[i] < cpu[j] })
	sort.Slice(wall, func(i, j int) bool { return wall[i] < wall[j] })
	t.Logf("Q14 RESULT %s n=%d cpu_median=%s cpu_max=%s wall_median=%s wall_max=%s race=%v",
		name, n, cpu[n/2].Round(time.Millisecond), cpu[n-1].Round(time.Millisecond),
		wall[n/2].Round(time.Millisecond), wall[n-1].Round(time.Millisecond), raceEnabled)
	return cpu[n/2], cpu[n-1]
}

func insertLedgerRows(t *testing.T, db *sql.DB, fill func(add func(date, op string, units int, run any, at time.Time, outcome any, status any))) {
	t.Helper()
	tx, err := db.Begin()
	require.NoError(t, err)
	stmt, err := tx.Prepare(`INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at, outcome_category, http_status) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`)
	require.NoError(t, err)
	fill(func(date, op string, units int, run any, at time.Time, outcome any, status any) {
		_, err := stmt.Exec(date, op, units, run, at, outcome, status)
		require.NoError(t, err)
	})
	require.NoError(t, stmt.Close())
	require.NoError(t, tx.Commit())
}

// Gate: on a production-shaped, analyzed ledger the median CPU time of 9
// requests is at most 300 ms, for today and for a past day.
func TestQuotaInsightsQ14TimingProductionShaped(t *testing.T) {
	if testing.Short() {
		t.Skip("timing gate runs without -short")
	}
	f := newQuotaFixture(t, oslo1540)
	f.sched.st = scheduleOn("2026-12-11T18:00:00+01:00").st
	const days = 30
	runs := make([]int64, days)
	for d := range days {
		runs[d] = f.run("scheduled", "schedule", "completed", nil, nil)
	}
	insertLedgerRows(t, f.db, func(add func(string, string, int, any, time.Time, any, any)) {
		for d := range days {
			start := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC).AddDate(0, 0, -(days - 1 - d))
			label, run := start.Format("2006-01-02"), runs[d]
			haul := start.Add(2 * time.Hour)
			for i := range 2000 {
				op := "playlist_items_list"
				if i%4 == 0 {
					op = "videos_list"
				}
				var outcome any = "success"
				status := 200
				if i%100 == 0 {
					outcome, status = "transient", 503
				}
				add(label, op, 1, run, haul.Add(time.Duration(i)*900*time.Millisecond), outcome, status)
			}
			for i := range 150 {
				add(label, "playlist_items_insert", 50, run, haul.Add(40*time.Minute+time.Duration(i)*2*time.Second), "success", 200)
			}
			for i := range 2 {
				add(label, "playlists_list", 1, nil, start.Add(time.Hour+time.Duration(i)*time.Second), "success", 200)
			}
		}
	})
	_, err := f.db.Exec(`ANALYZE`)
	require.NoError(t, err)
	var n int
	require.NoError(t, f.db.QueryRow(`SELECT COUNT(*) FROM run WHERE status = 'completed'`).Scan(&n))
	require.GreaterOrEqual(t, n, 20)

	today, _ := measureQuota(t, f, "production today", "", 9)
	past, _ := measureQuota(t, f, "production past-day", "?date=2026-12-08", 9)
	if !raceEnabled {
		require.LessOrEqual(t, today, 300*time.Millisecond, "today median CPU")
		require.LessOrEqual(t, past, 300*time.Millisecond, "past-day median CPU")
	}
}

// Scale check: on the worst-case 14 days × 10,000 single-unit rows plus 20
// hauls, the median CPU time of 5 requests for today is at most 1.5 s.
func TestQuotaInsightsQ14TimingScale(t *testing.T) {
	if testing.Short() {
		t.Skip("scale check runs without -short")
	}
	f := newQuotaFixture(t, oslo1540)
	f.sched.st = scheduleOn("2026-12-11T18:00:00+01:00").st
	runs := make([]int64, 20)
	for i := range runs {
		runs[i] = f.run("scheduled", "schedule", "completed", nil, nil)
	}
	ops := []string{"videos_list", "playlist_items_list", "channels_list", "playlist_items_insert", "playlists_list"}
	outcomes := []any{nil, "success", "success", "transient", "quota"}
	insertLedgerRows(t, f.db, func(add func(string, string, int, any, time.Time, any, any)) {
		for d := range 14 {
			day := time.Date(2026, 11, 28+d, 8, 0, 0, 0, time.UTC)
			label := day.Format("2006-01-02")
			for i := range 10000 {
				var run any
				if i%10 != 0 {
					run = runs[i%20]
				}
				add(label, ops[i%5], 1, run, day.Add(time.Duration(i)*8*time.Second), outcomes[i%5], 200)
			}
		}
	})
	median, _ := measureQuota(t, f, "scale today", "", 5)
	if !raceEnabled {
		require.LessOrEqual(t, median, 1500*time.Millisecond, "scale median CPU")
	}
}
