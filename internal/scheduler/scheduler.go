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
	}
	for _, opt := range opts {
		opt(sch)
	}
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

// tick starts at most one scheduled run. The decision comes from the durable
// run table, not process memory, so a restart cannot fabricate a missed time:
// a slot is due when it falls after the newest production run started by the
// schedule or Run Now (or, with none, after this process started) and at or
// before now. Several due slots collapse into one run for the newest of them.
// A due slot from before this process started is a catch-up (BR-016 AC4).
func (s *Scheduler) tick(ctx context.Context, now time.Time) {
	sch, err := s.store.GetSchedule(ctx)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to read schedule", "diagnostic", diag.Encode(err, "unknown", "load_run"))
		return
	}
	if !sch.Enabled || sch.Expression == "" {
		return
	}

	parser, err := ParseSchedule(sch.Expression)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: invalid schedule expression", "diagnostic", diag.Encode(err, "unknown", "select_inputs"))
		return
	}

	act, err := s.stateStore.ProductionRunActivity(ctx)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to read run history", "diagnostic", diag.Encode(err, "unknown", "load_run"))
		return
	}

	// The newest slot already acted on is durable, so one slot is never acted
	// on twice, including a skipped catch-up after a restart.
	handled, _, err := s.store.HandledSlot(ctx)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to read handled slot", "diagnostic", diag.Encode(err, "unknown", "load_run"))
		return
	}

	s.mu.Lock()
	anchor := s.startedAt
	startedAt := s.startedAt
	s.mu.Unlock()
	if act.LastInitiatedStart != nil {
		anchor = *act.LastInitiatedStart
		if anchor.After(now) {
			// Clock skew: no slot can be due until now passes this start.
			s.logger.WarnContext(ctx, "scheduler: newest production run starts in the future; check the system clock",
				"run_started_at", anchor, "now", now)
		}
	}
	if handled.After(now) {
		// A time recorded while the clock was ahead: no slot can be due
		// until now passes it.
		s.logger.WarnContext(ctx, "scheduler: newest handled scheduled time is in the future; check the system clock",
			"handled_slot", handled, "now", now)
	}
	if handled.After(anchor) {
		anchor = handled
	}
	if anchor.IsZero() {
		// Unreachable after Start; never compute slots from year 1 again.
		s.logger.ErrorContext(ctx, "scheduler: no schedule anchor; not started")
		return
	}

	// Cron fields are evaluated in the process's local time zone.
	slot, due, err := latestSlot(parser, anchor.In(now.Location()), now)
	if err != nil {
		s.logger.ErrorContext(ctx, "scheduler: failed to compute next firing", "diagnostic", diag.Encode(err, "unknown", "select_inputs"))
		return
	}
	if !due {
		return
	}
	if err := s.store.SetHandledSlot(ctx, slot); err != nil {
		// Without the record this slot could be acted on again; do nothing now.
		s.logger.ErrorContext(ctx, "scheduler: failed to record handled slot", "diagnostic", diag.Encode(err, "unknown", "start_run"))
		return
	}

	cause := causeSlot
	if slot.Before(startedAt) {
		cause = causeCatchUp
		if s.pipeline.ProductionRunActive() {
			s.logger.InfoContext(ctx, "scheduler: catch-up skipped, production run already active", "cause", cause, "slot", slot)
			return
		}
		afford, err := s.pipeline.CanAffordMinimum(ctx)
		if err != nil {
			s.logger.ErrorContext(ctx, "scheduler: catch-up skipped, quota check failed", "diagnostic", diag.Encode(err, "unknown", "start_run"))
			return
		}
		if !afford {
			s.logger.InfoContext(ctx, "scheduler: catch-up skipped, quota exhausted", "cause", cause, "slot", slot)
			return
		}
	}

	s.logger.InfoContext(ctx, "scheduler: starting scheduled run", "cause", cause, "slot", slot)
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

// latestSlot returns the newest slot in (anchor, now] and whether one exists.
func latestSlot(parser ScheduleParser, anchor, now time.Time) (time.Time, bool, error) {
	if iv, ok := parser.(*intervalSchedule); ok {
		n := now.Sub(anchor) / iv.interval
		if n < 1 {
			return time.Time{}, false, nil
		}
		return anchor.Add(n * iv.interval), true, nil
	}
	var slot time.Time
	due := false
	for t := anchor; ; {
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

// compile-time interface check.
var _ StateStore = (*state.Store)(nil)
