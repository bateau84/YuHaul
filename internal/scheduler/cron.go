package scheduler

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// ScheduleParser determines the next time a schedule expression should fire.
type ScheduleParser interface {
	Next(after time.Time) (time.Time, error)
}

// errNoUpcomingSlot is returned by a cron schedule with no slot within the
// one-year search horizon (for example "0 0 31 2 *").
var errNoUpcomingSlot = errors.New("scheduler: could not find next cron firing time")

// ParseSchedule parses a schedule expression whose times of day are in zone.
// Supported forms:
//   - "@every <duration>" (e.g. "@every 6h", "@every 30m"); zone is ignored
//   - a 5-field cron expression: "minute hour day-of-month month day-of-week"
//     with exact values, "*" (any), and "*/n" (step) support, evaluated on
//     zone's wall clock (ARS-025 §6)
func ParseSchedule(expr string, zone *time.Location) (ScheduleParser, error) {
	if zone == nil {
		return nil, errors.New("scheduler: schedule zone is required")
	}
	e, err := parseExpression(expr)
	if err != nil {
		return nil, err
	}
	return e.in(zone), nil
}

// expression is a parsed schedule not yet bound to a zone, so a caller can
// check the syntax before deciding which zone applies (ARS-025 §5.2 step 3).
type expression struct {
	interval time.Duration // set for "@every"
	cron     *cronFields   // set for a cron expression
}

func parseExpression(expr string) (expression, error) {
	expr = strings.TrimSpace(expr)
	if expr == "" {
		return expression{}, fmt.Errorf("scheduler: empty schedule expression")
	}
	if strings.HasPrefix(expr, "@every ") {
		d, err := time.ParseDuration(strings.TrimSpace(strings.TrimPrefix(expr, "@every")))
		if err != nil {
			return expression{}, fmt.Errorf("scheduler: invalid interval %q: %w", expr, err)
		}
		if d <= 0 {
			return expression{}, fmt.Errorf("scheduler: interval must be positive")
		}
		return expression{interval: d}, nil
	}
	c, err := parseCron(expr)
	if err != nil {
		return expression{}, err
	}
	return expression{cron: c}, nil
}

func (e expression) isCron() bool { return e.cron != nil }

func (e expression) in(zone *time.Location) ScheduleParser {
	if e.cron == nil {
		return &intervalSchedule{interval: e.interval}
	}
	return &cronSchedule{fields: e.cron, zone: zone}
}

type intervalSchedule struct {
	interval time.Duration
}

func (s *intervalSchedule) Next(after time.Time) (time.Time, error) {
	return after.Add(s.interval), nil
}

type cronFields struct {
	minute fieldSet
	hour   fieldSet
	dom    fieldSet
	month  fieldSet
	dow    fieldSet
}

// cronSchedule evaluates cron fields on a zone's civil calendar. Each wall
// slot (civil date and minute) resolves to exactly one instant: the earliest
// at which the zone's wall clock shows that minute or later. So a minute in a
// skipped hour runs at the end of the gap, and a minute in a repeated hour
// runs only at its first occurrence.
type cronSchedule struct {
	fields *cronFields
	zone   *time.Location
}

func parseCron(expr string) (*cronFields, error) {
	parts := strings.Fields(expr)
	if len(parts) != 5 {
		return nil, fmt.Errorf("scheduler: cron expression must have 5 fields, got %d", len(parts))
	}
	cs := &cronFields{}
	var err error
	if cs.minute, err = parseField(parts[0], 0, 59); err != nil {
		return nil, fmt.Errorf("scheduler: minute field: %w", err)
	}
	if cs.hour, err = parseField(parts[1], 0, 23); err != nil {
		return nil, fmt.Errorf("scheduler: hour field: %w", err)
	}
	if cs.dom, err = parseField(parts[2], 1, 31); err != nil {
		return nil, fmt.Errorf("scheduler: day-of-month field: %w", err)
	}
	if cs.month, err = parseField(parts[3], 1, 12); err != nil {
		return nil, fmt.Errorf("scheduler: month field: %w", err)
	}
	if cs.dow, err = parseField(parts[4], 0, 6); err != nil {
		return nil, fmt.Errorf("scheduler: day-of-week field: %w", err)
	}
	return cs, nil
}

// Next returns the smallest slot strictly after after. Wall slots are walked
// as UTC-labelled civil minutes (UTC has no transitions), starting at after's
// own civil minute: any earlier wall slot resolves at or before after.
func (c *cronSchedule) Next(after time.Time) (time.Time, error) {
	w := civilMinute(after, c.zone)
	for i := 0; i <= 366*24*60; i++ { // search up to ~1 year of civil time
		if c.fields.matches(w) {
			if r := resolveWall(w, c.zone); r.After(after) {
				return r, nil
			}
		}
		w = w.Add(time.Minute)
	}
	return time.Time{}, errNoUpcomingSlot
}

// civilMinute is t's wall-clock minute in zone, labelled UTC.
func civilMinute(t time.Time, zone *time.Location) time.Time {
	l := t.In(zone)
	return time.Date(l.Year(), l.Month(), l.Day(), l.Hour(), l.Minute(), 0, 0, time.UTC)
}

// resolveWall returns the earliest instant at which zone's wall clock shows w
// (a UTC-labelled civil minute) or later. It does not rely on time.Date in
// zone, whose choice for skipped or repeated times is unspecified.
func resolveWall(w time.Time, zone *time.Location) time.Time {
	_, before := w.Add(-26 * time.Hour).In(zone).Zone()
	_, after := w.Add(26 * time.Hour).In(zone).Zone()
	var best time.Time
	for _, off := range []int{before, after} {
		cand := w.Add(-time.Duration(off) * time.Second)
		if civilMinute(cand, zone).Equal(w) && (best.IsZero() || cand.Before(best)) {
			best = cand
		}
	}
	if !best.IsZero() {
		return best.In(zone)
	}
	// w is in a gap: the first instant after it is the transition.
	start, _ := w.Add(-time.Duration(before) * time.Second).In(zone).ZoneBounds()
	return start.In(zone)
}

func (c *cronFields) matches(t time.Time) bool {
	return c.minute.contains(t.Minute()) &&
		c.hour.contains(t.Hour()) &&
		c.dom.contains(t.Day()) &&
		c.month.contains(int(t.Month())) &&
		c.dow.contains(int(t.Weekday()))
}

type fieldSet struct {
	values map[int]struct{}
}

func parseField(s string, min, max int) (fieldSet, error) {
	fs := fieldSet{values: make(map[int]struct{})}
	if s == "*" {
		for i := min; i <= max; i++ {
			fs.values[i] = struct{}{}
		}
		return fs, nil
	}
	if strings.HasPrefix(s, "*/") {
		step, err := strconv.Atoi(strings.TrimPrefix(s, "*/"))
		if err != nil || step <= 0 {
			return fs, fmt.Errorf("invalid step %q", s)
		}
		for i := min; i <= max; i += step {
			fs.values[i] = struct{}{}
		}
		return fs, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return fs, fmt.Errorf("invalid field value %q", s)
	}
	if n < min || n > max {
		return fs, fmt.Errorf("value %d out of range [%d,%d]", n, min, max)
	}
	fs.values[n] = struct{}{}
	return fs, nil
}

func (f fieldSet) contains(v int) bool {
	_, ok := f.values[v]
	return ok
}
