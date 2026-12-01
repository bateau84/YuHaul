// Package lookback owns the "initial upload lookback": how far back, by
// publication date, the first scan of a channel with no saved scan record
// reaches (BR-002 AC12 and AC13). It holds the duration grammar, its canonical
// text, and the UTC calculation of the first-use lower bound. The Settings
// handler and discovery both use it, so what is saved and what is applied
// cannot drift apart.
package lookback

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// SettingKey is the settings-table key holding the canonical lookback text.
// No row means Default.
const SettingKey = "initial_upload_lookback"

// Reason is the closed, machine-readable cause of a rejected value. The API
// returns it and the Settings card chooses its wording from it.
type Reason string

const (
	ReasonBlank           Reason = "blank"
	ReasonNotPositive     Reason = "not_positive"
	ReasonFractional      Reason = "fractional"
	ReasonUnsupported     Reason = "unsupported"
	ReasonRepeatedUnit    Reason = "repeated_unit"
	ReasonUnrepresentable Reason = "unrepresentable"
)

// Error is a rejected lookback value. It never carries the rejected text.
type Error struct{ Reason Reason }

func (e *Error) Error() string { return "initial upload lookback rejected: " + string(e.Reason) }

// ReasonOf returns the rejection reason carried by err, if any.
func ReasonOf(err error) (Reason, bool) {
	var e *Error
	if errors.As(err, &e) {
		return e.Reason, true
	}
	return "", false
}

// Lookback is a duration of whole years, days and hours. Units are kept apart
// because a calendar year is not a fixed number of days: the calculation
// subtracts years first, then days, then hours.
type Lookback struct {
	Years, Days, Hours int64
}

// Default is the lookback in effect before any value is saved.
var Default = Lookback{Years: 1}

var (
	termRe    = regexp.MustCompile(`^(-?)(\d+)(\.\d+)?\s*([a-z]+)$`)
	separator = regexp.MustCompile(`\s+and\s+`)
)

// Parse reads the AC12 grammar: terms of "<digits> <unit>" (year/years,
// day/days or hour/hours, singular or plural for any amount) joined by "and",
// at most one term per unit, in any order, case-insensitive, with any
// whitespace. Signs other than a leading minus, commas, decimals and other
// units are rejected. The error is always an *Error.
func Parse(s string) (Lookback, error) {
	text := strings.ToLower(strings.TrimSpace(s))
	if text == "" {
		return Lookback{}, &Error{ReasonBlank}
	}
	var out Lookback
	seen := map[byte]bool{}
	for _, term := range separator.Split(text, -1) {
		m := termRe.FindStringSubmatch(strings.TrimSpace(term))
		if m == nil {
			return Lookback{}, &Error{ReasonUnsupported}
		}
		unit := unitOf(m[4])
		if unit == 0 {
			return Lookback{}, &Error{ReasonUnsupported}
		}
		if m[3] != "" {
			return Lookback{}, &Error{ReasonFractional}
		}
		digits := strings.TrimLeft(m[2], "0")
		if m[1] != "" || digits == "" {
			return Lookback{}, &Error{ReasonNotPositive}
		}
		n, err := strconv.ParseInt(digits, 10, 64)
		if err != nil {
			return Lookback{}, &Error{ReasonUnrepresentable}
		}
		if seen[unit] {
			return Lookback{}, &Error{ReasonRepeatedUnit}
		}
		seen[unit] = true
		switch unit {
		case 'y':
			out.Years = n
		case 'd':
			out.Days = n
		case 'h':
			out.Hours = n
		}
	}
	return out, nil
}

func unitOf(word string) byte {
	switch word {
	case "year", "years":
		return 'y'
	case "day", "days":
		return 'd'
	case "hour", "hours":
		return 'h'
	}
	return 0
}

// String is the canonical text: lowercase, in the order years, days, hours,
// singular only for an amount of 1, joined by " and ". Units are never merged,
// so "30 days and 24 hours" stays as entered.
func (l Lookback) String() string {
	var parts []string
	add := func(n int64, singular string) {
		if n == 0 {
			return
		}
		unit := singular
		if n != 1 {
			unit += "s"
		}
		parts = append(parts, strconv.FormatInt(n, 10)+" "+unit)
	}
	add(l.Years, "year")
	add(l.Days, "day")
	add(l.Hours, "hour")
	return strings.Join(parts, " and ")
}

// minUnix is 0001-01-01T00:00:00Z, the earliest representable bound.
var minUnix = time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC).Unix()

// maxDays bounds the day count before any multiplication, far above the 3.65
// million days between year 1 and year 9999, so the arithmetic cannot overflow.
const maxDays = 1 << 40

// Bound returns the first-use lower bound for a scan whose scope time is t
// (AC13), in UTC. It subtracts calendar years first, clamping 29 February to
// 28 February when the target year has no such day and keeping the time of
// day, then whole 24-hour days, then hours. The order of terms in the entered
// text has no effect. A bound before 0001-01-01T00:00:00Z is unrepresentable.
func (l Lookback) Bound(t time.Time) (time.Time, error) {
	unrepresentable := &Error{ReasonUnrepresentable}
	t = t.UTC()
	if l.Years < 0 || l.Days < 0 || l.Hours < 0 || l.Years >= int64(t.Year()) {
		return time.Time{}, unrepresentable
	}
	if l.Days > maxDays || l.Hours > maxDays*24 {
		return time.Time{}, unrepresentable
	}
	year := t.Year() - int(l.Years)
	month, day := t.Month(), t.Day()
	if month == time.February && day == 29 && !isLeap(year) {
		day = 28
	}
	afterYears := time.Date(year, month, day, t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), time.UTC)

	// Hours become whole days plus a remainder so no time.Duration overflows.
	days := l.Days + l.Hours/24
	remainder := l.Hours % 24
	if days > maxDays {
		return time.Time{}, unrepresentable
	}
	seconds := afterYears.Unix()
	delta := days*86400 + remainder*3600
	if delta > math.MaxInt64/2 || seconds-delta < minUnix {
		return time.Time{}, unrepresentable
	}
	return time.Unix(seconds-delta, int64(afterYears.Nanosecond())).UTC(), nil
}

func isLeap(year int) bool {
	return year%4 == 0 && (year%100 != 0 || year%400 == 0)
}

// Resolve turns a settings row into the effective lookback. No row (present
// false) is Default. A row that exists but does not parse, including an empty
// or blank one, is an error and is never replaced by Default, so a damaged
// setting cannot silently widen or shorten a first scan.
func Resolve(stored string, present bool) (Lookback, error) {
	if !present {
		return Default, nil
	}
	l, err := Parse(stored)
	if err != nil {
		return Lookback{}, fmt.Errorf("stored initial upload lookback is unreadable: %w", err)
	}
	return l, nil
}
