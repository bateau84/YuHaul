//go:build integration

package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// BR-016 AC7–AC7.8 through the real binary (ARS-025 §9 tests 8, 9, 13–13e
// end to end): the test binary re-executes into main() with TZ=UTC, a
// disposable database and a clock it reads from a file, so the test moves
// time while the production scheduler, settings API and overview run.

const (
	// childScheduleClockEnv names a file holding an RFC 3339 instant; the
	// child's schedule clock (saves and the scheduler) reads it on each call.
	childScheduleClockEnv = "YUHAUL_TEST_SCHEDULE_CLOCK_FILE"
	// childSchedulerTickEnv shortens the minute check's interval.
	childSchedulerTickEnv = "YUHAUL_TEST_SCHEDULER_TICK"
	scheduleTick          = 50 * time.Millisecond
)

func fileClock(path string) func() time.Time {
	return func() time.Time {
		b, err := os.ReadFile(path)
		if err != nil {
			panic(err)
		}
		t, err := time.Parse(time.RFC3339, strings.TrimSpace(string(b)))
		if err != nil {
			panic(err)
		}
		return t
	}
}

type zoneServer struct {
	t     *testing.T
	db    string
	clock string
	yt    string
	srv   *serverProcess
	logs  strings.Builder // logs of earlier processes on this database
}

func newZoneServer(t *testing.T, at string) *zoneServer {
	t.Helper()
	dir := t.TempDir()
	z := &zoneServer{t: t, db: filepath.Join(dir, "yuhaul.db"), clock: filepath.Join(dir, "clock"), yt: newFakeYouTube(t).srv.URL}
	z.setClock(at)
	z.start()
	return z
}

func (z *zoneServer) start() {
	z.srv = startServer(z.t, z.db, z.yt, "TZ=UTC", childScheduleClockEnv+"="+z.clock, childSchedulerTickEnv+"="+scheduleTick.String())
	z.srv.waitOverview()
}

func (z *zoneServer) restart(at string) {
	z.srv.sigterm()
	z.logs.WriteString(z.srv.out.String())
	z.setClock(at)
	z.start()
}

// setClock replaces the clock file atomically, so the child never reads a
// half-written instant.
func (z *zoneServer) setClock(at string) {
	tmp := z.clock + ".tmp"
	require.NoError(z.t, os.WriteFile(tmp, []byte(at), 0o600))
	require.NoError(z.t, os.Rename(tmp, z.clock))
}

// settle lets the minute check run several times at the current clock.
func (z *zoneServer) settle() { time.Sleep(10 * scheduleTick) }

func (z *zoneServer) request(method, path, body string) (int, map[string]any) {
	z.t.Helper()
	req, err := http.NewRequest(method, "http://"+z.srv.addr+path, bytes.NewBufferString(body))
	require.NoError(z.t, err)
	resp, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	require.NoError(z.t, err)
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	require.NoError(z.t, err)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return resp.StatusCode, out
}

func (z *zoneServer) status(path string) map[string]any {
	z.t.Helper()
	code, body := z.request(http.MethodGet, path, "")
	require.Equal(z.t, http.StatusOK, code, body)
	st, ok := body["schedule_status"].(map[string]any)
	require.True(z.t, ok, "schedule_status in %s: %v", path, body)
	return st
}

func (z *zoneServer) put(body string) map[string]any {
	z.t.Helper()
	code, resp := z.request(http.MethodPut, "/api/settings", body)
	require.Equal(z.t, http.StatusOK, code, resp)
	return resp["schedule_status"].(map[string]any)
}

func (z *zoneServer) scheduledRuns() int {
	return scalar[int](z.t, openReadDB(z.t, z.db), `SELECT COUNT(*) FROM run WHERE run_type = 'scheduled'`)
}

// logLines returns the JSON log records with msg, from every process so far.
func (z *zoneServer) logLines(msg string) []map[string]any {
	var out []map[string]any
	for _, line := range strings.Split(z.logs.String()+z.srv.out.String(), "\n") {
		var rec map[string]any
		if json.Unmarshal([]byte(line), &rec) == nil && rec["msg"] == msg {
			out = append(out, rec)
		}
	}
	return out
}

func (z *zoneServer) startedSlots() []string {
	var out []string
	for _, r := range z.logLines("scheduler: starting scheduled run") {
		out = append(out, r["slot"].(string))
	}
	return out
}

// waitIdle waits until no production haul is executing, so a new start is
// not refused because the previous one is still on the road.
func (z *zoneServer) waitIdle() {
	z.t.Helper()
	eventually(z.t, 30*time.Second, "no running haul", func() bool {
		return scalar[int](z.t, openReadDB(z.t, z.db), `SELECT COUNT(*) FROM run WHERE status = 'running'`) == 0
	})
}

func TestScheduleZoneSwitchThroughTheRealBinary(t *testing.T) {
	z := newZoneServer(t, "2027-01-11T05:00:00Z")

	// An upgraded UTC installation reports the server's zone.
	st := z.status("/api/settings")
	require.Equal(t, map[string]any{"source": "server", "name": "UTC", "utc_offset_seconds": float64(0)}, st["zone"])
	st = z.put(`{"schedule":"0 */6 * * *"}`)
	require.Equal(t, "2027-01-11T06:00:00Z", st["next_run_at"])

	// 06:30 Oslo: the owner switches to Europe/Oslo. Nothing runs.
	z.setClock("2027-01-11T05:30:00Z")
	st = z.put(`{"schedule":"0 */6 * * *","schedule_zone":"Europe/Oslo"}`)
	require.Equal(t, "on", st["state"])
	require.Equal(t, "2027-01-11T12:00:00+01:00", st["next_run_at"])
	require.Equal(t, st, z.status("/api/overview"), "one object on both endpoints")
	z.settle()
	require.Equal(t, 0, z.scheduledRuns(), "no haul at the save")

	// Restart: still nothing, and no catch-up.
	z.restart("2027-01-11T05:32:00Z")
	z.settle()
	z.setClock("2027-01-11T06:00:30Z")
	z.settle()
	require.Equal(t, 0, z.scheduledRuns(), "nothing after the restart or at 06:00Z")
	require.Empty(t, z.logLines("scheduler: catch-up skipped, quota exhausted"))
	for _, r := range z.logLines("scheduler: starting scheduled run") {
		require.NotEqual(t, "catch_up", r["cause"])
	}

	// 12:00 Oslo: one haul, logged in the schedule zone.
	z.setClock("2027-01-11T11:00:30Z")
	eventually(t, 10*time.Second, "the 12:00 Oslo haul", func() bool { return z.scheduledRuns() == 1 })
	z.settle()
	require.Equal(t, 1, z.scheduledRuns())
	rec := z.logLines("scheduler: starting scheduled run")[0]
	require.Equal(t, "2027-01-11T12:00:00+01:00", rec["slot"])
	require.Equal(t, "Europe/Oslo", rec["schedule_zone"])
	require.Equal(t, "saved", rec["schedule_zone_source"])
	t.Logf("start line: %v", rec)
}

func TestScheduleClockChangeNightsThroughTheRealBinary(t *testing.T) {
	for _, tc := range []struct {
		name, save, from, to, want string
	}{
		{"spring forward, 28 March 2027", "2027-03-27T12:00:00Z", "2027-03-27T22:00:00Z", "2027-03-28T04:00:00Z", "2027-03-28T03:00:00+02:00"},
		{"fall back, 31 October 2027", "2027-10-30T12:00:00Z", "2027-10-30T22:00:00Z", "2027-10-31T04:00:00Z", "2027-10-31T02:30:00+02:00"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			z := newZoneServer(t, tc.save)
			z.put(`{"schedule":"30 2 * * *","schedule_zone":"Europe/Oslo"}`)
			from, _ := time.Parse(time.RFC3339, tc.from)
			to, _ := time.Parse(time.RFC3339, tc.to)
			for at := from; !at.After(to); at = at.Add(10 * time.Minute) {
				z.setClock(at.Format(time.RFC3339))
				time.Sleep(4 * scheduleTick)
				z.waitIdle()
			}
			z.settle()
			require.Equal(t, 1, z.scheduledRuns(), "exactly one haul that night")
			require.Equal(t, []string{tc.want}, z.startedSlots())
		})
	}
}

func TestScheduleFailureStatesThroughTheRealBinary(t *testing.T) {
	z := newZoneServer(t, "2027-01-11T05:00:00Z")
	z.put(`{"schedule":"0 */6 * * *"}`)
	db := openReadDB(t, z.db)
	_, err := db.Exec(`INSERT INTO scheduler_settings (key, value) VALUES ('schedule_zone', 'Mars/Olympus')
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
	require.NoError(t, err)

	// zone_unavailable: visible on both endpoints, logged, nothing starts.
	want := map[string]any{"state": "zone_unavailable", "enabled": true, "next_run_at": nil,
		"zone": map[string]any{"source": "saved", "name": "Mars/Olympus", "utc_offset_seconds": nil}}
	require.Equal(t, want, z.status("/api/settings"))
	require.Equal(t, want, z.status("/api/overview"))
	z.setClock("2027-01-11T06:00:30Z")
	z.settle()
	require.Equal(t, 0, z.scheduledRuns(), "never falls back to the server zone")
	require.NotEmpty(t, z.logLines("scheduler: saved schedule zone cannot be loaded"))

	// Haul Now still works (AC7.8).
	code, body := z.request(http.MethodPost, "/api/runs", "")
	require.Equal(t, http.StatusAccepted, code, body)
	require.Equal(t, "started", body["admission"])
	z.waitIdle()

	// @every is never stopped by the zone (BR-016 AC7, ARS-025 test 13e).
	st := z.put(`{"schedule":"@every 1h"}`)
	require.Equal(t, "on", st["state"])
	next, _ := st["next_run_at"].(string)
	require.True(t, strings.HasSuffix(next, "Z"), "written in UTC: %q", next)
	nextAt, err := time.Parse(time.RFC3339, next)
	require.NoError(t, err)
	z.setClock(nextAt.Add(30 * time.Second).Format(time.RFC3339))
	eventually(t, 10*time.Second, "the @every haul", func() bool { return z.scheduledRuns() == 1 })
	z.waitIdle()

	// Saving a recognised zone is the way out of zone_unavailable.
	st = z.put(`{"schedule":"0 */6 * * *","schedule_zone":"Europe/Oslo"}`)
	require.Equal(t, "on", st["state"])

	// no_upcoming_time: visible, nothing starts, Haul Now still works.
	st = z.put(`{"schedule":"0 0 31 2 *"}`)
	require.Equal(t, "no_upcoming_time", st["state"])
	require.Nil(t, st["next_run_at"])
	require.Equal(t, st, z.status("/api/overview"))
	code, body = z.request(http.MethodPost, "/api/runs", "")
	require.Equal(t, http.StatusAccepted, code, body)
	require.Equal(t, "started", body["admission"])
	require.Equal(t, 1, z.scheduledRuns())
}
