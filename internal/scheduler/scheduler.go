// Package scheduler implements YuHaul's internal cron scheduler.
//
// It reads a user-configurable schedule from the database, resumes any
// interrupted runs on startup, triggers scheduled production runs, and ensures
// deferred work is processed before new discoveries.
package scheduler

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/state"
)

// Pipeline is the subset of the pipeline package used by the scheduler.
type Pipeline interface {
	StartRun(ctx context.Context, runType state.RunType) (*state.Run, error)
	Execute(ctx context.Context, runID int64)
	CanAffordMinimum(ctx context.Context) (bool, error)
	ProductionRunActive() bool
}

// StateStore provides the durable production-run history the scheduler
// decides from.
type StateStore interface {
	ProductionRunActivity(ctx context.Context) (state.ProductionRunActivity, error)
}

// Causes of a scheduled start, logged as "cause".
const (
	causeSlot    = "slot"     // a scheduled time passed while YuHaul was running
	causeCatchUp = "catch_up" // a scheduled time passed while YuHaul was down
)

// Scheduler triggers production runs according to a user-configurable schedule
// and resumes interrupted runs.
type Scheduler struct {
	store        *Store
	pipeline     Pipeline
	stateStore   StateStore
	logger       *slog.Logger
	tickInterval time.Duration
	now          func() time.Time

	mu      sync.Mutex
	running bool
	cancel  context.CancelFunc
	wg      sync.WaitGroup

	// startedAt is when Start ran. Slots at or before it were missed while
	// YuHaul was down; with no prior production run it anchors the schedule.
	startedAt time.Time

	// serverLoc is the zone used while no schedule zone is saved;
	// serverZoneName is its display name, "" when unknown (ARS-025 §7).
	serverLoc      *time.Location
	serverZoneName string

	// beforeClaim, when set by a test, runs between the minute check's
	// snapshot and its slot claim.
	beforeClaim func()
}

// Option configures a Scheduler.
type Option func(*Scheduler)

// WithLogger sets the structured logger.
func WithLogger(l *slog.Logger) Option {
	return func(s *Scheduler) {
		if l != nil {
			s.logger = l
		}
	}
}

// WithTickInterval sets how often the scheduler checks whether a scheduled run
// is due. It is used by tests to avoid waiting a full minute.
func WithTickInterval(d time.Duration) Option {
	return func(s *Scheduler) {
		if d > 0 {
			s.tickInterval = d
		}
	}
}

// WithClock sets the clock. It is used by tests to control time.
func WithClock(now func() time.Time) Option {
	return func(s *Scheduler) {
		if now != nil {
			s.now = now
		}
	}
}

// WithServerLocation sets the zone used while no schedule zone is saved
// (default time.Local). It is used by tests to avoid depending on the host.
func WithServerLocation(loc *time.Location) Option {
	return func(s *Scheduler) {
		if loc != nil {
			s.serverLoc = loc
		}
	}
}

// NewScheduler constructs a scheduler. It does not start any goroutines until
// Start is called.
func NewScheduler(store *Store, pipeline Pipeline, stateStore StateStore, opts ...Option) *Scheduler {
	sch := &Scheduler{
		store:        store,
		pipeline:     pipeline,
		stateStore:   stateStore,
		logger:       slog.Default(),
		tickInterval: time.Minute,
		now:          time.Now,
		serverLoc:    time.Local,
	}
	for _, opt := range opts {
		opt(sch)
	}
	sch.serverZoneName = describeServerZone(sch.serverLoc, sch.now())
	return sch
}

// Start begins the background schedule checker. Startup recovery must already be complete.
func (s *Scheduler) Start(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		return fmt.Errorf("scheduler: already running")
	}

	ctx, cancel := context.WithCancel(ctx)
	s.cancel = cancel
	s.running = true
	s.startedAt = s.now()

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.run(ctx)
	}()

	s.logger.InfoContext(ctx, "scheduler started")
	return nil
}

// Stop cancels the scheduler context and waits for goroutines to finish.
func (s *Scheduler) Stop() {
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		return
	}
	if s.cancel != nil {
		s.cancel()
	}
	s.mu.Unlock()
	s.wg.Wait()

	s.mu.Lock()
	s.running = false
	s.mu.Unlock()
}

func (s *Scheduler) run(ctx context.Context) {
	ticker := time.NewTicker(s.tickInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			s.logger.InfoContext(ctx, "scheduler stopped")
			return
		case <-ticker.C:
			s.tick(ctx, s.now())
		}
	}
}

// Schedule states (ARS-025 §2), in the order they are decided. Every state
// except StateOn and StateOff means scheduled hauls are not starting.
const (
	StateOff               = "off"
	StateExpressionInvalid = "expression_invalid"
	StateZoneUnavailable   = "zone_unavailable"
	StateNoUpcomingTime    = "no_upcoming_time"
	StateOn                = "on"
)

// Status is whether and when the schedule will start a haul, and in which
// zone its times of day are (ARS-025 §2). It is served as schedule_status.
type Status struct {
	State   string `json:"state"`
	Enabled bool   `json:"enabled"`
	// NextRunAt is RFC 3339 with the schedule zone's offset at that instant;
	// set exactly when State is StateOn.
	NextRunAt *string    `json:"next_run_at"`
	Zone      StatusZone `json:"zone"`
}

// StatusZone describes the zone a schedule's times of day are in.
type StatusZone struct {
	Source           string  `json:"source"` // "saved" or "server"
	Name             *string `json:"name"`
	UTCOffsetSeconds *int    `json:"utc_offset_seconds"`
}

const (
	zoneSourceSaved  = "saved"
	zoneSourceServer = "server"
)

// plan is a snapshot interpreted: the state, and when the schedule can start
// hauls, its parser bound to the zone.
type plan struct {
	snap   Snapshot
	state  string
	err    error          // why the state is not on (for the log)
	expr   expression     // valid unless state is off or expression_invalid
	loc    *time.Location // nil when a saved zone cannot be loaded
	parser ScheduleParser
}

// planFor parses the expression first and binds a zone only for a cron
// expression; a saved zone that cannot be loaded never falls back to the
// server zone (ARS-025 §5.2 steps 2–4).
func (s *Scheduler) planFor(snap Snapshot) plan {
	p := plan{snap: snap}
	if !snap.Enabled || snap.Expression == "" {
		p.state = StateOff
		return p
	}
	expr, err := parseExpression(snap.Expression)
	if err != nil {
		p.state, p.err = StateExpressionInvalid, err
		return p
	}
	p.expr = expr
	p.loc = s.serverLoc
	if snap.ZoneSaved {
		loc, err := ValidZoneName(snap.Zone)
		p.loc = loc
		if err != nil && expr.isCron() {
			p.state, p.err = StateZoneUnavailable, err
			return p
		}
	}
	zone := p.loc
	if zone == nil {
		zone = time.UTC // @every ignores the zone
	}
	p.parser = expr.in(zone)
	p.state = StateOn
	return p
}

// zoneAttrs are the schedule_zone and schedule_zone_source log attributes.
func (s *Scheduler) zoneAttrs(p plan) []any {
	if p.snap.ZoneSaved {
		return []any{"schedule_zone", p.snap.Zone, "schedule_zone_source", zoneSourceSaved}
	}
	return []any{"schedule_zone", s.serverZoneName, "schedule_zone_source", zoneSourceServer}
}

// formatInstant writes t as RFC 3339 with loc's offset at t, or in UTC when
// no zone is loadable.
func formatInstant(t time.Time, loc *time.Location) string {
	if loc == nil {
		loc = time.UTC
	}
	return t.In(loc).Format(time.RFC3339)
}

// anchor is the newest run started by the schedule or Run Now, else this
// process's start (now before Start), then the later of that and the newest
// handled slot. warn logs clock-skew warnings when set.
func (s *Scheduler) anchor(ctx context.Context, snap Snapshot, now time.Time, warn bool) (time.Time, error) {
	act, err := s.stateStore.ProductionRunActivity(ctx)
	if err != nil {
		return time.Time{}, err
	}
	s.mu.Lock()
	anchor := s.startedAt
	s.mu.Unlock()
	if anchor.IsZero() {
		anchor = now
	}
	if act.LastInitiatedStart != nil {
		anchor = *act.LastInitiatedStart
		if warn && anchor.After(now) {
			// Clock skew: no slot can be due until now passes this start.
			s.logger.WarnContext(ctx, "scheduler: newest production run starts in the future; check the system clock",
				"run_started_at", anchor, "now", now)
		}
	}
	handled := snap.HandledSlot
	if warn && handled.After(now) {
		// A time recorded while the clock was ahead: no slot can be due
		// until now passes it.
		s.logger.WarnContext(ctx, "scheduler: newest handled scheduled time is in the future; check the system clock",
			"handled_slot", handled, "now", now)
	}
	if handled.After(anchor) {
		anchor = handled
	}
	return anchor, nil
}

// tick starts at most one scheduled run. The decision comes from the durable
// run table, not process memory, so a restart cannot fabricate a missed time:
// a slot is due when it falls after the newest production run started by the
// schedule or Run Now (or, with none, after this process started), after the
// newest handled slot and after the last schedule save, and at or before now.
// Several due slots collapse into one run for the newest of them. A due slot
// from before this process started is a catch-up (BR-016 AC4).
func (s *Scheduler) tick(ctx context.Context, now time.Time) {
	snap, err := s.store.Snapshot(ctx)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to read schedule", "diagnostic", diag.Encode(err, "unknown", "load_run"))
		return
	}
	p := s.planFor(snap)
	switch p.state {
	case StateOff:
		return
	case StateExpressionInvalid:
		s.logger.ErrorContext(ctx, "scheduler: invalid schedule expression", "diagnostic", diag.Encode(p.err, "unknown", "select_inputs"))
		return
	case StateZoneUnavailable:
		s.logger.ErrorContext(ctx, "scheduler: saved schedule zone cannot be loaded", "schedule_zone", snap.Zone,
			"diagnostic", diag.Encode(p.err, "unknown", "select_inputs"))
		return
	}

	anchor, err := s.anchor(ctx, snap, now, true)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to read run history", "diagnostic", diag.Encode(err, "unknown", "load_run"))
		return
	}
	s.mu.Lock()
	startedAt := s.startedAt
	s.mu.Unlock()
	if startedAt.IsZero() {
		// Unreachable after Start; never compute slots from year 1.
		s.logger.ErrorContext(ctx, "scheduler: no schedule anchor; not started")
		return
	}

	// A save makes every scheduled time at or before it handled (AC7.6).
	floor := anchor
	if snap.SavedAt.After(now) {
		s.logger.WarnContext(ctx, "scheduler: schedule save mark is in the future; check the system clock",
			"schedule_saved_at", snap.SavedAt, "now", now)
	}
	if snap.SavedAt.After(floor) {
		floor = snap.SavedAt
	}

	slot, due, err := latestSlot(p.parser, anchor, floor, now)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to compute next firing", "diagnostic", diag.Encode(err, "unknown", "select_inputs"))
		return
	}
	if !due {
		return
	}
	slotText := formatInstant(slot, p.loc)
	if s.beforeClaim != nil {
		s.beforeClaim()
	}
	claimed, err := s.store.ClaimSlot(ctx, snap, slot)
	if err != nil {
		// Without the record this slot could be acted on again; do nothing now.
		s.logger.ErrorContext(ctx, "scheduler: failed to record handled slot", "diagnostic", diag.Encode(err, "unknown", "start_run"))
		return
	}
	if !claimed {
		s.logger.InfoContext(ctx, "scheduler: schedule changed during this check; nothing started", "slot", slotText)
		return
	}

	cause := causeSlot
	attrs := func() []any {
		return append([]any{"cause", cause, "slot", slotText}, s.zoneAttrs(p)...)
	}
	if slot.Before(startedAt) {
		cause = causeCatchUp
		if s.pipeline.ProductionRunActive() {
			s.logger.InfoContext(ctx, "scheduler: catch-up skipped, production run already active", attrs()...)
			return
		}
		afford, err := s.pipeline.CanAffordMinimum(ctx)
		if err != nil {
			s.logger.ErrorContext(ctx, "scheduler: catch-up skipped, quota check failed", "diagnostic", diag.Encode(err, "unknown", "start_run"))
			return
		}
		if !afford {
			s.logger.InfoContext(ctx, "scheduler: catch-up skipped, quota exhausted", attrs()...)
			return
		}
	}

	s.logger.InfoContext(ctx, "scheduler: starting scheduled run", attrs()...)
	run, err := s.pipeline.StartRun(ctx, state.RunTypeScheduled)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to start scheduled run", "diagnostic", diag.Encode(err, "unknown", "start_run"))
		return
	}

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.pipeline.Execute(ctx, run.ID)
	}()
}

// latestSlot returns the newest slot in (floor, now] and whether one exists.
// An interval keeps its phase on anchor; floor only filters.
func latestSlot(parser ScheduleParser, anchor, floor, now time.Time) (time.Time, bool, error) {
	if iv, ok := parser.(*intervalSchedule); ok {
		n := now.Sub(anchor) / iv.interval
		if n < 1 {
			return time.Time{}, false, nil
		}
		slot := anchor.Add(n * iv.interval)
		return slot, slot.After(floor), nil
	}
	var slot time.Time
	due := false
	for t := floor; ; {
		next, err := parser.Next(t)
		if err != nil {
			return time.Time{}, false, err
		}
		if next.After(now) {
			return slot, due, nil
		}
		slot, due, t = next, true, next
	}
}

// Status reports whether and when the schedule will start a haul, from the
// same snapshot, zone choice, parser and anchor as the minute check. Only a
// store read failure is an error.
func (s *Scheduler) Status(ctx context.Context, now time.Time) (Status, error) {
	snap, err := s.store.Snapshot(ctx)
	if err != nil {
		return Status{}, err
	}
	p := s.planFor(snap)
	st := Status{State: p.state, Enabled: snap.Enabled && snap.Expression != "", Zone: s.statusZone(p, now)}
	if p.state != StateOn {
		return st, nil
	}
	anchor, err := s.anchor(ctx, snap, now, false)
	if err != nil {
		return Status{}, fmt.Errorf("scheduler: read run history: %w", err)
	}
	lower := anchor
	for _, t := range []time.Time{snap.SavedAt, now} {
		if t.After(lower) {
			lower = t
		}
	}
	var next time.Time
	if iv, ok := p.parser.(*intervalSchedule); ok {
		k := lower.Sub(anchor)/iv.interval + 1
		next = anchor.Add(k * iv.interval)
	} else if next, err = p.parser.Next(lower); err != nil {
		st.State = StateNoUpcomingTime
		return st, nil
	}
	text := formatInstant(next, p.loc)
	st.NextRunAt = &text
	return st, nil
}

func (s *Scheduler) statusZone(p plan, now time.Time) StatusZone {
	if p.snap.ZoneSaved {
		z := StatusZone{Source: zoneSourceSaved, Name: &p.snap.Zone}
		if loc, err := ValidZoneName(p.snap.Zone); err == nil {
			_, off := now.In(loc).Zone()
			z.UTCOffsetSeconds = &off
		}
		return z
	}
	z := StatusZone{Source: zoneSourceServer}
	if s.serverZoneName != "" {
		name := s.serverZoneName
		z.Name = &name
	}
	_, off := now.In(s.serverLoc).Zone()
	z.UTCOffsetSeconds = &off
	return z
}

// ZoneCheck is the answer to "is this browser zone usable for the schedule?"
// (ARS-025 §4).
type ZoneCheck struct {
	Zone                     string `json:"zone"`
	Recognised               bool   `json:"recognised"`
	UTCOffsetSeconds         *int   `json:"utc_offset_seconds"`
	EquivalentToScheduleZone *bool  `json:"equivalent_to_schedule_zone"`
}

// CheckZone reports whether name is recognised and whether it would change
// any scheduled instant compared with the schedule zone in use.
func (s *Scheduler) CheckZone(ctx context.Context, name string, now time.Time) (ZoneCheck, error) {
	c := ZoneCheck{Zone: name}
	loc, err := ValidZoneName(name)
	if err != nil {
		return c, nil
	}
	c.Recognised = true
	_, off := now.In(loc).Zone()
	c.UTCOffsetSeconds = &off
	snap, err := s.store.Snapshot(ctx)
	if err != nil {
		return ZoneCheck{}, err
	}
	current := s.serverLoc
	if snap.ZoneSaved {
		if current, err = ValidZoneName(snap.Zone); err != nil {
			return c, nil
		}
	}
	eq := equivalentZones(loc, current, now)
	c.EquivalentToScheduleZone = &eq
	return c, nil
}

// compile-time interface check.
var _ StateStore = (*state.Store)(nil)
