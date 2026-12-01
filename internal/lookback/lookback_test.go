package lookback

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func utc(s string) time.Time {
	t, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		panic(err)
	}
	return t.UTC()
}

func TestParseAcceptsTheAC12Grammar(t *testing.T) {
	cases := []struct {
		in        string
		want      Lookback
		canonical string
	}{
		{"1 year", Lookback{Years: 1}, "1 year"},
		{"30 days and 24 hours", Lookback{Days: 30, Hours: 24}, "30 days and 24 hours"},
		{"  2   YEARS ", Lookback{Years: 2}, "2 years"},
		{"1 years", Lookback{Years: 1}, "1 year"},
		{"2 hour", Lookback{Hours: 2}, "2 hours"},
		{"1day", Lookback{Days: 1}, "1 day"},
		{"3 hours and 2 days and 1 year", Lookback{Years: 1, Days: 2, Hours: 3}, "1 year and 2 days and 3 hours"},
		{"007 days", Lookback{Days: 7}, "7 days"},
		{"1\tyear\nAND\t2 days", Lookback{Years: 1, Days: 2}, "1 year and 2 days"},
	}
	for _, tc := range cases {
		t.Run(tc.in, func(t *testing.T) {
			got, err := Parse(tc.in)
			require.NoError(t, err)
			require.Equal(t, tc.want, got)
			require.Equal(t, tc.canonical, got.String())
			again, err := Parse(got.String())
			require.NoError(t, err)
			require.Equal(t, got, again, "canonical text must parse back to the same value")
		})
	}
}

func TestParseRejectionsCarryOneClosedReason(t *testing.T) {
	cases := []struct {
		in     string
		reason Reason
	}{
		{"", ReasonBlank},
		{"   \t", ReasonBlank},
		{"0 days", ReasonNotPositive},
		{"000 hours", ReasonNotPositive},
		{"-1 day", ReasonNotPositive},
		{"1.5 years", ReasonFractional},
		{"2.0 days", ReasonFractional},
		{"1 week", ReasonUnsupported},
		{"1 month", ReasonUnsupported},
		{"year", ReasonUnsupported},
		{"1", ReasonUnsupported},
		{"+1 day", ReasonUnsupported},
		{"1 year, 2 days", ReasonUnsupported},
		{"1 year 2 days", ReasonUnsupported},
		{"1 year andd 2 days", ReasonUnsupported},
		{"1 year and", ReasonUnsupported},
		{"and 1 year", ReasonUnsupported},
		{"1 year and 2 years", ReasonRepeatedUnit},
		{"1 day and 2 hours and 3 days", ReasonRepeatedUnit},
		{"99999999999999999999 days", ReasonUnrepresentable},
	}
	for _, tc := range cases {
		t.Run(tc.in, func(t *testing.T) {
			_, err := Parse(tc.in)
			require.Error(t, err)
			reason, ok := ReasonOf(err)
			require.True(t, ok)
			require.Equal(t, tc.reason, reason)
		})
	}
}

func TestBoundIsTheUTCCalculationOfAC13(t *testing.T) {
	cases := []struct {
		name string
		in   string
		at   string
		want string
	}{
		{"leap day clamps to 28 Feb", "1 year", "2024-02-29T12:00:00Z", "2023-02-28T12:00:00Z"},
		{"leap day to leap year keeps 29 Feb", "4 years", "2024-02-29T12:00:00Z", "2020-02-29T12:00:00Z"},
		{"keeps nanoseconds", "1 year", "2025-06-15T08:30:00.123456789Z", "2024-06-15T08:30:00.123456789Z"},
		{"30 days and 24 hours is 31 elapsed days", "30 days and 24 hours", "2025-03-01T00:00:00Z", "2025-01-29T00:00:00Z"},
		{"years first then days", "1 year and 1 day", "2024-02-29T12:00:00Z", "2023-02-27T12:00:00Z"},
		{"hours cross midnight", "36 hours", "2025-01-02T06:00:00Z", "2024-12-31T18:00:00Z"},
		{"a non-UTC instant is counted in UTC", "1 day", "2025-01-02T01:00:00+05:00", "2024-12-31T20:00:00Z"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			l, err := Parse(tc.in)
			require.NoError(t, err)
			got, err := l.Bound(utc(tc.at))
			require.NoError(t, err)
			require.Equal(t, utc(tc.want), got)
			require.Equal(t, time.UTC, got.Location())
		})
	}
}

func TestBoundDoesNotDependOnTheEnteredOrder(t *testing.T) {
	at := utc("2025-08-31T10:11:12Z")
	a, err := Parse("1 year and 2 days and 3 hours")
	require.NoError(t, err)
	b, err := Parse("3 hours and 1 year and 2 days")
	require.NoError(t, err)
	ba, err := a.Bound(at)
	require.NoError(t, err)
	bb, err := b.Bound(at)
	require.NoError(t, err)
	require.Equal(t, ba, bb)
}

func TestBoundUnrepresentable(t *testing.T) {
	at := utc("2025-01-01T00:00:00Z")
	for _, in := range []string{
		"2025 years",
		"3000 years",
		"800000 days",
		"99999999999 days",
		"1000000000000000000 days",
		"9223372036854775807 hours",
	} {
		l, err := Parse(in)
		require.NoError(t, err, in)
		_, err = l.Bound(at)
		reason, ok := ReasonOf(err)
		require.True(t, ok, in)
		require.Equal(t, ReasonUnrepresentable, reason, in)
	}
	// The last representable bound is exactly 0001-01-01T00:00:00Z.
	l := Lookback{Years: 2024}
	got, err := l.Bound(at)
	require.NoError(t, err)
	require.Equal(t, utc("0001-01-01T00:00:00Z"), got)
}

func TestResolveDistinguishesAnAbsentRowFromADamagedOne(t *testing.T) {
	got, err := Resolve("", false)
	require.NoError(t, err)
	require.Equal(t, Default, got, "no row is the default")
	require.Equal(t, "1 year", got.String())

	got, err = Resolve("30 days and 24 hours", true)
	require.NoError(t, err)
	require.Equal(t, Lookback{Days: 30, Hours: 24}, got)

	for stored, want := range map[string]Reason{
		"garbage": ReasonUnsupported,
		"":        ReasonBlank,
		"   ":     ReasonBlank,
		"0 days":  ReasonNotPositive,
	} {
		got, err = Resolve(stored, true)
		require.Error(t, err, "a row holding %q is damaged, not absent", stored)
		require.Equal(t, Lookback{}, got, stored)
		reason, ok := ReasonOf(err)
		require.True(t, ok, stored)
		require.Equal(t, want, reason, stored)
	}
}
