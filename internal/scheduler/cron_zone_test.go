package scheduler

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func mustZone(t *testing.T, name string) *time.Location {
	t.Helper()
	loc, err := time.LoadLocation(name)
	require.NoError(t, err)
	return loc
}

// slots returns the first n slots strictly after from.
func slots(t *testing.T, p ScheduleParser, from time.Time, n int) []string {
	t.Helper()
	var out []string
	for i := 0; i < n; i++ {
		next, err := p.Next(from)
		require.NoError(t, err)
		out = append(out, next.UTC().Format(time.RFC3339))
		from = next
	}
	return out
}

// ARS-025 §6 table and §9 tests 1–2: wall-clock slots across Oslo's 2027
// clock changes (forward 28 Mar 01:00Z, back 31 Oct 01:00Z).
func TestCron_WallClockSlotsAcrossDaylightSaving(t *testing.T) {
	oslo := mustZone(t, "Europe/Oslo")
	for _, tc := range []struct {
		name string
		expr string
		from string
		want []string
	}{
		{
			name: "skipped hour resolves to the first instant after the gap",
			expr: "30 2 * * *", from: "2027-03-27T00:00:00Z",
			want: []string{"2027-03-27T01:30:00Z", "2027-03-28T01:00:00Z", "2027-03-29T00:30:00Z"},
		},
		{
			name: "repeated hour runs only at its first occurrence",
			expr: "30 2 * * *", from: "2027-10-30T12:00:00Z",
			want: []string{"2027-10-31T00:30:00Z", "2027-11-01T01:30:00Z"},
		},
		{
			name: "several wall slots in a gap are one slot",
			expr: "*/30 2 * * *", from: "2027-03-27T23:00:00Z",
			want: []string{"2027-03-28T01:00:00Z", "2027-03-29T00:00:00Z"},
		},
		{
			name: "every six hours on spring-forward day",
			expr: "0 */6 * * *", from: "2027-03-27T22:30:00Z",
			want: []string{"2027-03-27T23:00:00Z", "2027-03-28T04:00:00Z", "2027-03-28T10:00:00Z", "2027-03-28T16:00:00Z"},
		},
		{
			name: "every six hours on fall-back day",
			expr: "0 */6 * * *", from: "2027-10-30T21:30:00Z",
			want: []string{"2027-10-30T22:00:00Z", "2027-10-31T05:00:00Z", "2027-10-31T11:00:00Z", "2027-10-31T17:00:00Z"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, err := ParseSchedule(tc.expr, oslo)
			require.NoError(t, err)
			from, err := time.Parse(time.RFC3339, tc.from)
			require.NoError(t, err)
			assert.Equal(t, tc.want, slots(t, p, from, len(tc.want)))
		})
	}
}

// Rule 4: from inside the second occurrence of a repeated hour, the wall
// slot's first occurrence (already past) is not returned again.
func TestCron_NextFromSecondOccurrenceSkipsResolvedSlot(t *testing.T) {
	p, err := ParseSchedule("30 2 * * *", mustZone(t, "Europe/Oslo"))
	require.NoError(t, err)
	next, err := p.Next(time.Date(2027, 10, 31, 1, 15, 0, 0, time.UTC))
	require.NoError(t, err)
	assert.Equal(t, time.Date(2027, 11, 1, 1, 30, 0, 0, time.UTC), next.UTC())
}

func TestCron_SlotsCarryTheScheduleZone(t *testing.T) {
	oslo := mustZone(t, "Europe/Oslo")
	p, err := ParseSchedule("30 2 * * *", oslo)
	require.NoError(t, err)
	next, err := p.Next(time.Date(2027, 3, 27, 12, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	assert.Equal(t, "2027-03-28T03:00:00+02:00", next.Format(time.RFC3339))
}

func TestParseSchedule_IntervalIgnoresZone(t *testing.T) {
	from := time.Date(2027, 3, 28, 0, 30, 0, 0, time.UTC)
	var got [][]string
	for _, z := range []string{"UTC", "Europe/Oslo", "Australia/Lord_Howe"} {
		p, err := ParseSchedule("@every 6h", mustZone(t, z))
		require.NoError(t, err)
		got = append(got, slots(t, p, from, 4))
	}
	assert.Equal(t, got[0], got[1])
	assert.Equal(t, got[0], got[2])
}

func TestParseSchedule_NilZoneIsAnError(t *testing.T) {
	_, err := ParseSchedule("0 6 * * *", nil)
	require.Error(t, err)
}

func TestCron_NoSlotWithinAYearIsAnError(t *testing.T) {
	p, err := ParseSchedule("0 0 31 2 *", time.UTC)
	require.NoError(t, err)
	_, err = p.Next(time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC))
	require.Error(t, err)
}

// Property check against an independent brute-force oracle of the normative
// rule "r(w) is the earliest instant whose wall clock shows w or later": walk
// real instants minute by minute and emit a slot when the zone's wall clock
// first reaches or passes a matching wall slot. Zones with unusual changes
// (30-minute DST, 1-hour gaps at midnight, half-hour offsets, 2-hour shifts).
func TestCron_MatchesBruteForceOracle(t *testing.T) {
	if testing.Short() {
		t.Skip("minute-by-minute oracle over several zones")
	}
	zones := []string{"Europe/Oslo", "Australia/Lord_Howe", "America/Santiago", "America/St_Johns",
		"Antarctica/Troll", "America/Havana", "Asia/Tehran", "America/New_York", "Pacific/Chatham"}
	exprs := []string{"30 2 * * *", "*/15 * * * *", "0 */6 * * *", "0 0 * * *", "45 1 * * *"}
	from := time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC)
	to := time.Date(2027, 12, 30, 0, 0, 0, 0, time.UTC)
	for _, zn := range zones {
		z := mustZone(t, zn)
		for _, expr := range exprs {
			fields, err := parseCron(expr)
			require.NoError(t, err)
			want := bruteForceSlots(fields, z, from, to)
			p, err := ParseSchedule(expr, z)
			require.NoError(t, err)
			var got []time.Time
			for cur := from; ; {
				next, err := p.Next(cur)
				require.NoError(t, err)
				if next.After(to) {
					break
				}
				got = append(got, next)
				cur = next
			}
			require.Equal(t, len(want), len(got), "%s %q slot count", zn, expr)
			for i := range want {
				if !want[i].Equal(got[i]) {
					t.Fatalf("%s %q slot %d: got %s, want %s", zn, expr, i, got[i].In(z), want[i].In(z))
				}
			}
		}
	}
}

func bruteForceSlots(c *cronFields, z *time.Location, from, to time.Time) []time.Time {
	wall := func(t time.Time) time.Time {
		l := t.In(z)
		return time.Date(l.Year(), l.Month(), l.Day(), l.Hour(), l.Minute(), 0, 0, time.UTC)
	}
	var out []time.Time
	maxWall := wall(from)
	for t := from.Add(time.Minute); !t.After(to); t = t.Add(time.Minute) {
		wl := wall(t)
		if !wl.After(maxWall) {
			continue
		}
		for w := maxWall.Add(time.Minute); !w.After(wl); w = w.Add(time.Minute) {
			if c.matches(w) && (len(out) == 0 || !out[len(out)-1].Equal(t)) {
				out = append(out, t)
			}
		}
		maxWall = wl
	}
	return out
}

func TestValidZoneName(t *testing.T) {
	for _, ok := range []string{"Europe/Oslo", "UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+1", "Asia/Calcutta"} {
		_, err := ValidZoneName(ok)
		assert.NoError(t, err, ok)
	}
	for _, bad := range []string{"", "Local", "localtime", "posixrules", "posix/Europe/Oslo", "right/Europe/Oslo",
		"/etc/localtime", "Europe//Oslo", "Europe/Oslo/", "../etc/passwd", "Europe/Osl o", "Mars/Olympus", "Etc/Unknown",
		"A123456789012345678901234567890123456789012345678901234567890123"} {
		_, err := ValidZoneName(bad)
		assert.Error(t, err, bad)
	}
}
