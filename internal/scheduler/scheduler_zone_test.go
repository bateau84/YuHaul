package scheduler

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// saveAt saves u with the clock at s, as PUT /api/settings would.
func (e *clockEnv) saveAt(s string, u ScheduleUpdate) {
	e.t.Helper()
	e.mu.Lock()
	e.now = at(s)
	e.mu.Unlock()
	_, err := e.store.SaveSchedule(context.Background(), u, e.clockNow)
	require.NoError(e.t, err)
}

// status reads Status and checks the shared invariant: state is "on" exactly
// when next_run_at is set (ARS-025 §9 test 13c).
func (e *clockEnv) status() Status {
	e.t.Helper()
	st, err := e.sch.Status(context.Background(), e.clockNow())
	require.NoError(e.t, err)
	assert.Equal(e.t, st.State == StateOn, st.NextRunAt != nil, "state %q with next_run_at %v", st.State, st.NextRunAt)
	return st
}

// tickEvery runs a check every step from from to to inclusive.
func (e *clockEnv) tickEvery(from, to string, step time.Duration) {
	for t := at(from); !t.After(at(to)); t = t.Add(step) {
		e.tickAt(t.Format("2006-01-02 15:04:05"))
	}
}

func (e *clockEnv) logRecords(msg string) []map[string]any {
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(e.logs.String()), "\n") {
		if line == "" {
			continue
		}
		var rec map[string]any
		require.NoError(e.t, json.Unmarshal([]byte(line), &rec))
		if rec["msg"] == msg {
			out = append(out, rec)
		}
	}
	return out
}

func (e *clockEnv) startSlots() []string {
	var out []string
	for _, r := range e.startLogs() {
		out = append(out, r["slot"].(string))
	}
	return out
}

func (e *clockEnv) writeSetting(key, value string) {
	e.t.Helper()
	_, err := e.store.db.Exec(`INSERT INTO scheduler_settings (key, value) VALUES (?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value)
	require.NoError(e.t, err)
}

// ARS-025 §9 test 6.
func TestScheduler_SavedZoneMovesTheMorningSlotWithDaylightSaving(t *testing.T) {
	for _, tc := range []struct{ name, start, tick, wantSlot string }{
		{"winter", "2027-01-10 12:00:00", "2027-01-11 05:00:30", "2027-01-11T06:00:00+01:00"},
		{"summer", "2027-07-10 12:00:00", "2027-07-11 04:00:30", "2027-07-11T06:00:00+02:00"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newClockEnv(t, "0 */6 * * *", tc.start)
			e.saveAt(tc.start, ScheduleUpdate{Zone: strp("Europe/Oslo")})
			e.tickAt(tc.tick)
			require.Equal(t, 1, e.started())
			assert.Equal(t, []string{tc.wantSlot}, e.startSlots())
		})
	}
}

// ARS-025 §9 test 7.
func TestScheduler_NoSavedZoneUsesTheServerZone(t *testing.T) {
	e := newClockEnv(t, daily6, "2027-01-10 12:00:00")
	st := e.status()
	assert.Equal(t, StateOn, st.State)
	assert.True(t, st.Enabled)
	require.NotNil(t, st.NextRunAt)
	assert.Equal(t, "2027-01-11T06:00:00Z", *st.NextRunAt)
	assert.Equal(t, "server", st.Zone.Source)
	require.NotNil(t, st.Zone.Name)
	assert.Equal(t, "UTC", *st.Zone.Name)
	require.NotNil(t, st.Zone.UTCOffsetSeconds)
	assert.Equal(t, 0, *st.Zone.UTCOffsetSeconds)

	e.tickAt("2027-01-11 06:00:30")
	assert.Equal(t, []string{"2027-01-11T06:00:00Z"}, e.startSlots())
	rec := e.startLogs()[0]
	assert.Equal(t, "UTC", rec["schedule_zone"])
	assert.Equal(t, "server", rec["schedule_zone_source"])
}

// ARS-025 §9 test 8.
func TestScheduler_ClockChangeNights(t *testing.T) {
	t.Run("spring forward: one run at 03:00", func(t *testing.T) {
		e := newClockEnv(t, "30 2 * * *", "2027-03-27 12:00:00")
		e.saveAt("2027-03-27 12:00:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
		e.tickEvery("2027-03-27 22:00:00", "2027-03-28 06:00:00", 5*time.Minute)
		assert.Equal(t, []string{"2027-03-28T03:00:00+02:00"}, e.startSlots())
	})
	t.Run("fall back: one run at the first 02:30", func(t *testing.T) {
		e := newClockEnv(t, "30 2 * * *", "2027-10-30 12:00:00")
		e.saveAt("2027-10-30 12:00:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
		e.tickEvery("2027-10-30 22:00:00", "2027-10-31 06:00:00", 5*time.Minute)
		assert.Equal(t, []string{"2027-10-31T02:30:00+02:00"}, e.startSlots(), "nothing at 01:30Z")
	})
	t.Run("every six hours across both days", func(t *testing.T) {
		e := newClockEnv(t, "0 */6 * * *", "2027-03-27 21:00:00")
		e.saveAt("2027-03-27 21:00:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
		e.tickEvery("2027-03-27 22:00:00", "2027-03-28 21:00:00", 10*time.Minute)
		assert.Equal(t, []string{"2027-03-28T00:00:00+01:00", "2027-03-28T06:00:00+02:00",
			"2027-03-28T12:00:00+02:00", "2027-03-28T18:00:00+02:00"}, e.startSlots())

		f := newClockEnv(t, "0 */6 * * *", "2027-10-30 20:00:00")
		f.saveAt("2027-10-30 20:00:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
		f.tickEvery("2027-10-30 21:00:00", "2027-10-31 22:00:00", 10*time.Minute)
		assert.Equal(t, []string{"2027-10-31T00:00:00+02:00", "2027-10-31T06:00:00+01:00",
			"2027-10-31T12:00:00+01:00", "2027-10-31T18:00:00+01:00"}, f.startSlots())
	})
}

// ARS-025 §9 test 9: the owner's switch at 06:30 Oslo.
func TestScheduler_ZoneSwitchMakesEarlierTimesHandled(t *testing.T) {
	e := newClockEnv(t, "0 */6 * * *", "2027-01-11 01:00:00", "2027-01-11 00:00:05")
	e.saveAt("2027-01-11 05:30:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
	e.tickAt("2027-01-11 05:30:30")
	assert.Equal(t, 0, e.started(), "no run at the save")
	st := e.status()
	require.NotNil(t, st.NextRunAt)
	assert.Equal(t, "2027-01-11T12:00:00+01:00", *st.NextRunAt)

	e.restart("2027-01-11 05:32:00")
	e.tickAt("2027-01-11 05:32:30")
	e.tickAt("2027-01-11 06:00:30")
	assert.Equal(t, 0, e.started(), "nothing after the restart or at 06:00Z")
	assert.NotContains(t, e.logs.String(), "catch_up")

	e.tickAt("2027-01-11 11:00:30")
	require.Equal(t, 1, e.started())
	rec := e.startLogs()[0]
	assert.Equal(t, "2027-01-11T12:00:00+01:00", rec["slot"])
	assert.Equal(t, "Europe/Oslo", rec["schedule_zone"])
	assert.Equal(t, "saved", rec["schedule_zone_source"])
	assert.Equal(t, "slot", rec["cause"])
}

// ARS-025 §9 test 10.
func TestScheduler_NoRepeatAcrossAnEquivalentZoneChange(t *testing.T) {
	e := newClockEnv(t, "0 */6 * * *", "2027-01-10 12:00:00")
	e.saveAt("2027-01-10 12:00:00", ScheduleUpdate{Zone: strp("Europe/Oslo")})
	e.tickAt("2027-01-11 05:00:30")
	require.Equal(t, 1, e.started())
	e.saveAt("2027-01-11 05:30:00", ScheduleUpdate{Zone: strp("Europe/Paris")})
	e.tickAt("2027-01-11 05:31:00")
	e.tickAt("2027-01-11 05:45:00")
	assert.Equal(t, 1, e.started(), "05:00Z is not acted on again")
}

// ARS-025 §9 test 11.
func TestScheduler_ReenabledScheduleWaitsForItsNextSlot(t *testing.T) {
	e := newClockEnv(t, daily6, "2027-01-01 00:00:00", "2027-01-01 06:00:05")
	e.saveAt("2027-01-01 07:00:00", ScheduleUpdate{Expression: strp("")})
	e.tickAt("2027-01-03 06:00:30")
	assert.Equal(t, StateOff, e.status().State)
	e.saveAt("2027-01-08 10:00:00", ScheduleUpdate{Expression: strp(daily6)})
	e.tickAt("2027-01-08 10:01:00")
	assert.Equal(t, 0, e.started())
	e.tickAt("2027-01-09 06:00:30")
	assert.Equal(t, 1, e.started())
}

// ARS-025 §9 test 12.
func TestScheduler_FutureSaveMarkWarnsAndHoldsBack(t *testing.T) {
	e := newClockEnv(t, "0 */6 * * *", "2027-01-10 12:00:00")
	e.writeSetting(keyScheduleSavedAt, at("2027-01-12 12:00:00").Format(time.RFC3339Nano))
	e.tickAt("2027-01-11 06:00:30")
	assert.Equal(t, 0, e.started())
	assert.Contains(t, e.logs.String(), "schedule save mark is in the future; check the system clock")
	// Status reports the first slot after the save mark, not after now.
	st := e.status()
	require.NotNil(t, st.NextRunAt)
	assert.Equal(t, "2027-01-12T18:00:00Z", *st.NextRunAt)
	e.tickAt("2027-01-12 18:00:30")
	assert.Equal(t, 1, e.started())
}

func (e *clockEnv) errorLines(msg string) int {
	n := 0
	for _, r := range e.logRecords(msg) {
		if r["level"] == "ERROR" {
			n++
		}
	}
	return n
}

// ARS-025 §9 tests 13, 13a, 13b.
func TestScheduler_FailureStatesStartNothing(t *testing.T) {
	t.Run("saved zone cannot be loaded", func(t *testing.T) {
		e := newClockEnv(t, "0 */6 * * *", "2027-01-10 12:00:00", "2027-01-10 00:00:05")
		e.writeSetting(keyScheduleZone, "Mars/Olympus")
		e.tickAt("2027-01-10 18:00:30")
		e.tickAt("2027-01-10 18:01:30")
		assert.Equal(t, 0, e.started(), "no fallback to the server zone")
		assert.Equal(t, 2, e.errorLines("scheduler: saved schedule zone cannot be loaded"))
		st := e.status()
		assert.Equal(t, Status{State: StateZoneUnavailable, Enabled: true,
			Zone: StatusZone{Source: "saved", Name: strp("Mars/Olympus")}}, st)
	})
	t.Run("no upcoming time", func(t *testing.T) {
		e := newClockEnv(t, "0 0 31 2 *", "2027-01-10 12:00:00")
		e.tickAt("2027-01-10 12:01:00")
		assert.Equal(t, 0, e.started())
		assert.Equal(t, 1, e.errorLines("scheduler: failed to compute next firing"))
		st := e.status()
		assert.Equal(t, StateNoUpcomingTime, st.State)
		assert.True(t, st.Enabled)
		assert.Nil(t, st.NextRunAt)
	})
	t.Run("expression does not parse", func(t *testing.T) {
		e := newClockEnv(t, daily6, "2027-01-10 12:00:00", "2027-01-09 06:00:05")
		e.writeSetting(keyScheduleExpression, "every morning")
		e.tickAt("2027-01-11 06:00:30")
		assert.Equal(t, 0, e.started())
		assert.Equal(t, 1, e.errorLines("scheduler: invalid schedule expression"))
		assert.Equal(t, StateExpressionInvalid, e.status().State)
	})
}

// ARS-025 §9 test 13e.
func TestScheduler_EveryIsNotStoppedByAnUnloadableZone(t *testing.T) {
	e := newClockEnv(t, "@every 6h", "2027-01-10 13:00:00", "2027-01-10 10:00:00")
	e.writeSetting(keyScheduleZone, "Mars/Olympus")
	st := e.status()
	assert.Equal(t, StateOn, st.State)
	require.NotNil(t, st.NextRunAt)
	assert.Equal(t, "2027-01-10T16:00:00Z", *st.NextRunAt)
	assert.Nil(t, st.Zone.UTCOffsetSeconds)
	assert.Equal(t, "saved", st.Zone.Source)

	e.tickAt("2027-01-10 16:00:30")
	require.Equal(t, 1, e.started())
	assert.Equal(t, "2027-01-10T16:00:00Z", e.startLogs()[0]["slot"])
	assert.NotContains(t, e.logs.String(), "saved schedule zone cannot be loaded")
}

func TestScheduler_StatusOffWhenDisabled(t *testing.T) {
	e := newClockEnv(t, daily6, "2027-01-10 12:00:00")
	e.saveAt("2027-01-10 12:00:00", ScheduleUpdate{Expression: strp("")})
	st := e.status()
	assert.Equal(t, StateOff, st.State)
	assert.False(t, st.Enabled)
	assert.Nil(t, st.NextRunAt)
}

// ARS-025 §9 test 20: the three start/skip lines carry the zone attributes.
func TestScheduler_StartAndSkipLinesCarryZone(t *testing.T) {
	for _, tc := range []struct {
		name, zone, wantZone, wantSource, wantSlot string
	}{
		{"server", "", "UTC", "server", "2027-01-11T06:00:00Z"},
		{"saved", "Europe/Oslo", "Europe/Oslo", "saved", "2027-01-11T06:00:00+01:00"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			check := func(e *clockEnv, msg string) {
				recs := e.logRecords(msg)
				require.Len(t, recs, 1, msg)
				assert.Equal(t, tc.wantSlot, recs[0]["slot"], msg)
				assert.Equal(t, tc.wantZone, recs[0]["schedule_zone"], msg)
				assert.Equal(t, tc.wantSource, recs[0]["schedule_zone_source"], msg)
				assert.NotEmpty(t, recs[0]["cause"], msg)
			}
			// The slot is 06:00 in the zone; the process starts after it.
			setup := func(start string) *clockEnv {
				e := newClockEnv(t, "0 6 * * *", "2027-01-10 07:00:00", "2027-01-10 07:00:00")
				if tc.zone != "" {
					e.saveAt("2027-01-10 07:00:00", ScheduleUpdate{Zone: strp(tc.zone)})
				}
				e.restart(start)
				return e
			}
			active := setup("2027-01-11 08:00:00")
			active.pipeline.setActive(true)
			active.tickAt("2027-01-11 08:00:30")
			check(active, "scheduler: catch-up skipped, production run already active")

			quota := setup("2027-01-11 08:00:00")
			quota.pipeline.mu.Lock()
			quota.pipeline.quotaOK = false
			quota.pipeline.mu.Unlock()
			quota.tickAt("2027-01-11 08:00:30")
			check(quota, "scheduler: catch-up skipped, quota exhausted")

			start := setup("2027-01-11 08:00:00")
			start.tickAt("2027-01-11 08:00:30")
			check(start, "scheduler: starting scheduled run")
		})
	}
}

// ARS-025 §9 test 21: a save between the check's snapshot and its claim.
func TestScheduler_SaveBetweenSnapshotAndClaimStartsNothing(t *testing.T) {
	e := newClockEnv(t, "0 */6 * * *", "2027-01-11 01:00:00", "2027-01-11 00:00:05")
	e.sch.beforeClaim = func() {
		e.sch.beforeClaim = nil
		_, err := e.store.SaveSchedule(context.Background(), ScheduleUpdate{Zone: strp("Europe/Oslo")}, e.clockNow)
		require.NoError(t, err)
	}
	e.tickAt("2027-01-11 06:00:30")
	assert.Equal(t, 0, e.started())
	_, has, err := e.store.HandledSlot(context.Background())
	require.NoError(t, err)
	assert.False(t, has, "handled_slot unchanged")
	assert.Len(t, e.logRecords("scheduler: schedule changed during this check; nothing started"), 1)

	e.tickEvery("2027-01-11 06:01:30", "2027-01-11 10:59:30", 30*time.Minute)
	assert.Equal(t, 0, e.started())
	e.tickAt("2027-01-11 11:00:30")
	assert.Equal(t, []string{"2027-01-11T12:00:00+01:00"}, e.startSlots())
}

// ARS-025 §9 test 22: the claim commits before the save.
func TestScheduler_ClaimBeforeSaveIsNotRepeated(t *testing.T) {
	e := newClockEnv(t, "0 */6 * * *", "2027-01-11 01:00:00", "2027-01-11 00:00:05")
	e.tickAt("2027-01-11 06:00:30")
	require.Equal(t, 1, e.started())
	e.saveAt("2027-01-11 06:00:40", ScheduleUpdate{Zone: strp("Europe/Oslo")})
	snap, err := e.store.Snapshot(context.Background())
	require.NoError(t, err)
	assert.True(t, snap.SavedAt.After(at("2027-01-11 06:00:00")))
	e.tickEvery("2027-01-11 06:01:00", "2027-01-11 10:59:00", 15*time.Minute)
	assert.Equal(t, 1, e.started(), "06:00Z is never acted on again")
}

// ARS-025 §9 test 14.
func TestServerZoneName(t *testing.T) {
	links := map[string]string{
		"/etc/localtime":        "/usr/share/zoneinfo/Europe/Oslo",
		"/tmp/regular":          "/tmp/regular",
		"/etc/localtime-berlin": "/usr/share/zoneinfo/Europe/Berlin",
	}
	resolve := func(p string) (string, error) {
		if v, ok := links[p]; ok {
			return v, nil
		}
		return "", errors.New("no such file")
	}
	agree := func(*time.Location) bool { return true }
	disagree := func(*time.Location) bool { return false }
	for _, tc := range []struct {
		name, loc string
		same      func(*time.Location) bool
		want      string
	}{
		{"UTC", "UTC", agree, "UTC"},
		{"TZ zone name", "Europe/Oslo", agree, "Europe/Oslo"},
		{"localtime symlink", "Local", agree, "Europe/Oslo"},
		{"regular file", "/tmp/regular", agree, ""},
		{"offsets disagree", "Local", disagree, ""},
		{"unresolvable", "/missing", agree, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, serverZoneName(tc.loc, resolve, tc.same))
		})
	}
	// The real offset check: Berlin and Oslo agree, London does not.
	oslo := mustZone(t, "Europe/Oslo")
	now := at("2027-01-11 00:00:00")
	assert.Equal(t, "Europe/Oslo", describeServerZone(oslo, now))
	assert.Equal(t, "UTC", describeServerZone(time.UTC, now))
}

func TestEquivalentZones(t *testing.T) {
	now := at("2026-12-11 00:00:00")
	assert.True(t, equivalentZones(mustZone(t, "Asia/Kolkata"), mustZone(t, "Asia/Calcutta"), now))
	assert.True(t, equivalentZones(mustZone(t, "Europe/Oslo"), mustZone(t, "Europe/Berlin"), now))
	assert.False(t, equivalentZones(mustZone(t, "Europe/Oslo"), mustZone(t, "Europe/London"), now))
}
