package scheduler

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/store"
)

func openTestDB(t *testing.T) *sql.DB {
	t.Helper()
	dir := t.TempDir()
	dsn := filepath.Join(dir, "scheduler.db")
	db, err := store.Open(context.Background(), dsn)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func TestParseSchedule_Interval(t *testing.T) {
	p, err := ParseSchedule("@every 30m", time.UTC)
	require.NoError(t, err)

	now := time.Date(2026, 9, 9, 10, 0, 0, 0, time.UTC)
	next, err := p.Next(now)
	require.NoError(t, err)
	assert.Equal(t, now.Add(30*time.Minute), next)
}

func TestParseSchedule_CronExact(t *testing.T) {
	p, err := ParseSchedule("0 9 * * *", time.UTC)
	require.NoError(t, err)

	now := time.Date(2026, 9, 9, 10, 0, 0, 0, time.UTC)
	next, err := p.Next(now)
	require.NoError(t, err)
	assert.Equal(t, time.Date(2026, 9, 10, 9, 0, 0, 0, time.UTC), next)
}

func TestParseSchedule_CronStep(t *testing.T) {
	p, err := ParseSchedule("0 */6 * * *", time.UTC)
	require.NoError(t, err)

	now := time.Date(2026, 9, 9, 10, 0, 0, 0, time.UTC)
	next, err := p.Next(now)
	require.NoError(t, err)
	assert.Equal(t, time.Date(2026, 9, 9, 12, 0, 0, 0, time.UTC), next)
}

func TestParseSchedule_Invalid(t *testing.T) {
	_, err := ParseSchedule("", time.UTC)
	require.Error(t, err)
	_, err = ParseSchedule("0 9 * *", time.UTC)
	require.Error(t, err)
	_, err = ParseSchedule("@every", time.UTC)
	require.Error(t, err)
}

func TestStore_ScheduleRoundTrip(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	store, err := NewStore(db)
	require.NoError(t, err)

	sch := &Schedule{Expression: "0 */6 * * *", Enabled: true}
	require.NoError(t, store.SetSchedule(ctx, sch))

	got, err := store.GetSchedule(ctx)
	require.NoError(t, err)
	assert.Equal(t, sch.Expression, got.Expression)
	assert.Equal(t, sch.Enabled, got.Enabled)
}

// fakeStateStore holds the durable production-run history the scheduler reads.
type fakeStateStore struct {
	mu   sync.Mutex
	runs []state.Run
}

func (s *fakeStateStore) add(startedAt time.Time, status state.RunStatus) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.runs = append(s.runs, state.Run{ID: int64(len(s.runs) + 1), StartedAt: startedAt, Status: status})
}

func (s *fakeStateStore) ProductionRunActivity(ctx context.Context) (state.ProductionRunActivity, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var act state.ProductionRunActivity
	for _, r := range s.runs {
		if act.LastInitiatedStart == nil || r.StartedAt.After(*act.LastInitiatedStart) {
			at := r.StartedAt
			act.LastInitiatedStart = &at
		}
	}
	return act, nil
}

// fakePipeline records started runs into the fake state store, as the real
// pipeline persists them, stamped with the scheduler's clock.
type fakePipeline struct {
	mu       sync.Mutex
	store    *fakeStateStore
	clock    func() time.Time
	quotaOK  bool
	active   bool
	started  []*state.Run
	executed []int64
}

func (p *fakePipeline) StartRun(ctx context.Context, runType state.RunType) (*state.Run, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if p.clock != nil {
		now = p.clock()
	}
	run := &state.Run{ID: int64(len(p.started) + 1), RunType: runType, Status: state.RunStatusRunning, StartedAt: now}
	p.started = append(p.started, run)
	if p.store != nil {
		// Execution is not under test; record the run as finished.
		p.store.add(now, state.RunStatusCompleted)
	}
	return run, nil
}

func (p *fakePipeline) Execute(ctx context.Context, runID int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.executed = append(p.executed, runID)
}

func (p *fakePipeline) CanAffordMinimum(ctx context.Context) (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.quotaOK, nil
}

func (p *fakePipeline) ProductionRunActive() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.active
}

func (p *fakePipeline) setActive(v bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.active = v
}

func (p *fakePipeline) StartedRuns() []*state.Run {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := make([]*state.Run, len(p.started))
	copy(out, p.started)
	return out
}

func TestScheduler_TriggersScheduledRun(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	db := openTestDB(t)
	store, err := NewStore(db)
	require.NoError(t, err)
	require.NoError(t, store.SetSchedule(ctx, &Schedule{Expression: "@every 1s", Enabled: true}))

	stateStore := &fakeStateStore{}
	pipeline := &fakePipeline{store: stateStore, quotaOK: true}
	sch := NewScheduler(store, pipeline, stateStore,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
		WithTickInterval(100*time.Millisecond))

	require.NoError(t, sch.Start(ctx))
	defer sch.Stop()

	require.Eventually(t, func() bool {
		return len(pipeline.StartedRuns()) >= 1
	}, 3*time.Second, 100*time.Millisecond)
	assert.Equal(t, state.RunTypeScheduled, pipeline.StartedRuns()[0].RunType)
}

func TestScheduler_DisabledScheduleDoesNotTrigger(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	db := openTestDB(t)
	store, err := NewStore(db)
	require.NoError(t, err)
	require.NoError(t, store.SetSchedule(ctx, &Schedule{Expression: "* * * * *", Enabled: false}))

	stateStore := &fakeStateStore{}
	pipeline := &fakePipeline{store: stateStore, quotaOK: true}
	sch := NewScheduler(store, pipeline, stateStore,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
		WithTickInterval(100*time.Millisecond))

	require.NoError(t, sch.Start(ctx))
	defer sch.Stop()

	time.Sleep(300 * time.Millisecond)
	assert.Empty(t, pipeline.StartedRuns())
}

// clockEnv drives the scheduler with a controlled clock. The scheduler's
// background ticker is set to an hour so only explicit ticks run.
type clockEnv struct {
	t        *testing.T
	mu       sync.Mutex
	now      time.Time
	sch      *Scheduler
	state    *fakeStateStore
	pipeline *fakePipeline
	logs     *syncBuffer
	store    *Store
}

// restart stops the scheduler and starts a new one at startAt on the same
// database and run history, as a process restart would.
func (e *clockEnv) restart(startAt string) {
	e.t.Helper()
	e.sch.Stop()
	e.mu.Lock()
	e.now = at(startAt)
	e.mu.Unlock()
	e.sch = NewScheduler(e.store, e.pipeline, e.state,
		WithLogger(slog.New(slog.NewJSONHandler(e.logs, nil))),
		WithTickInterval(time.Hour),
		WithClock(e.clockNow),
		WithServerLocation(time.UTC))
	require.NoError(e.t, e.sch.Start(context.Background()))
	e.t.Cleanup(e.sch.Stop)
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func at(s string) time.Time {
	tm, err := time.Parse("2006-01-02 15:04:05", s)
	if err != nil {
		panic(err)
	}
	return tm.UTC()
}

// newClockEnv starts a scheduler at startAt with expr and the given prior run
// starts (all completed). It mirrors a process start after downtime.
func newClockEnv(t *testing.T, expr, startAt string, priorRuns ...string) *clockEnv {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	db := openTestDB(t)
	store, err := NewStore(db)
	require.NoError(t, err)
	require.NoError(t, store.SetSchedule(ctx, &Schedule{Expression: expr, Enabled: true}))

	e := &clockEnv{t: t, now: at(startAt), state: &fakeStateStore{}, logs: &syncBuffer{}, store: store}
	for _, r := range priorRuns {
		e.state.add(at(r), state.RunStatusCompleted)
	}
	e.pipeline = &fakePipeline{store: e.state, clock: e.clockNow, quotaOK: true}
	e.sch = NewScheduler(store, e.pipeline, e.state,
		WithLogger(slog.New(slog.NewJSONHandler(e.logs, nil))),
		WithTickInterval(time.Hour),
		WithClock(e.clockNow),
		WithServerLocation(time.UTC))
	require.NoError(t, e.sch.Start(ctx))
	t.Cleanup(e.sch.Stop)
	return e
}

func (e *clockEnv) clockNow() time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.now
}

// tickAt advances the clock to s and runs one scheduler check.
func (e *clockEnv) tickAt(s string) {
	e.mu.Lock()
	e.now = at(s)
	e.mu.Unlock()
	e.sch.tick(context.Background(), at(s))
}

func (e *clockEnv) started() int { return len(e.pipeline.StartedRuns()) }

// startLogs returns the structured "scheduled run" start records.
func (e *clockEnv) startLogs() []map[string]any {
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(e.logs.String()), "\n") {
		if line == "" {
			continue
		}
		var rec map[string]any
		require.NoError(e.t, json.Unmarshal([]byte(line), &rec))
		if rec["msg"] == "scheduler: starting scheduled run" {
			out = append(out, rec)
		}
	}
	return out
}

func (e *clockEnv) assertNoZeroTime() {
	assert.NotContains(e.t, e.logs.String(), "0001-01-01", "a zero time must never reach the scheduler log")
}

const daily6 = "0 6 * * *"

func TestScheduler_RoutineRestartDoesNotRunOnFirstTick(t *testing.T) {
	// The 06:00 slot already ran; YuHaul restarts at 10:00.
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-11 06:00:05")
	e.tickAt("2026-12-11 10:01:00")
	e.tickAt("2026-12-11 10:02:00")
	assert.Equal(t, 0, e.started())

	// The next scheduled time still starts a run, logged as a slot.
	e.tickAt("2026-12-12 06:00:30")
	require.Equal(t, 1, e.started())
	logs := e.startLogs()
	require.Len(t, logs, 1)
	assert.Equal(t, "slot", logs[0]["cause"])
	assert.Equal(t, "2026-12-12T06:00:00Z", logs[0]["slot"])
	e.assertNoZeroTime()
}

func TestScheduler_CatchUpAfterDowntime(t *testing.T) {
	for _, tc := range []struct {
		name, lastRun, wantMissed string
	}{
		{"one missed slot", "2026-12-10 06:00:05", "2026-12-11T06:00:00Z"},
		{"several missed slots run once for the latest", "2026-12-07 06:00:05", "2026-12-11T06:00:00Z"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newClockEnv(t, daily6, "2026-12-11 10:00:00", tc.lastRun)
			e.tickAt("2026-12-11 10:01:00")
			e.tickAt("2026-12-11 10:02:00")
			e.tickAt("2026-12-11 23:59:00")
			require.Equal(t, 1, e.started(), "exactly one catch-up run")

			logs := e.startLogs()
			require.Len(t, logs, 1)
			assert.Equal(t, "catch_up", logs[0]["cause"])
			assert.Equal(t, tc.wantMissed, logs[0]["slot"])

			// The following scheduled time is an ordinary slot.
			e.tickAt("2026-12-12 06:00:30")
			assert.Equal(t, 2, e.started())
			e.assertNoZeroTime()
		})
	}
}

func TestScheduler_NoCatchUpWithoutPriorRun(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00")
	e.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 0, e.started())

	e.tickAt("2026-12-12 06:00:30")
	assert.Equal(t, 1, e.started())
	assert.Equal(t, "slot", e.startLogs()[0]["cause"])
	e.assertNoZeroTime()
}

func TestScheduler_NoCatchUpWhileRunActive(t *testing.T) {
	// A row still marked running in the table (a stranded legacy run) is not
	// an active run and does not block a catch-up.
	stale := newClockEnv(t, daily6, "2026-12-11 10:00:00")
	stale.state.add(at("2026-12-10 06:00:05"), state.RunStatusRunning)
	stale.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 1, stale.started(), "a stale running row does not block the catch-up")

	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-10 06:00:05")
	e.pipeline.setActive(true)
	e.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 0, e.started())

	// The active run finishing does not revive the skipped catch-up.
	e.pipeline.setActive(false)
	e.tickAt("2026-12-11 10:02:00")
	assert.Equal(t, 0, e.started())

	e.tickAt("2026-12-12 06:00:30")
	assert.Equal(t, 1, e.started(), "the normal next slot still applies")
	assert.Contains(t, e.logs.String(), "production run already active")
}

func TestScheduler_NoCatchUpWhenQuotaExhausted(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-10 06:00:05")
	e.pipeline.mu.Lock()
	e.pipeline.quotaOK = false
	e.pipeline.mu.Unlock()
	e.tickAt("2026-12-11 10:01:00")
	e.tickAt("2026-12-11 10:02:00")
	assert.Equal(t, 0, e.started())
	assert.Contains(t, e.logs.String(), "quota exhausted")

	// A regular slot is not gated here; existing quota rules defer its work.
	e.tickAt("2026-12-12 06:00:30")
	assert.Equal(t, 1, e.started())
}

func TestScheduler_SkippedCatchUpStaysDroppedAcrossRestart(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-10 06:00:05")
	e.pipeline.mu.Lock()
	e.pipeline.quotaOK = false
	e.pipeline.mu.Unlock()
	e.tickAt("2026-12-11 10:01:00")
	require.Equal(t, 0, e.started())

	// Quota is restored and YuHaul restarts: the dropped time stays dropped.
	e.pipeline.mu.Lock()
	e.pipeline.quotaOK = true
	e.pipeline.mu.Unlock()
	e.restart("2026-12-11 11:00:00")
	e.tickAt("2026-12-11 11:01:00")
	assert.Equal(t, 0, e.started())

	e.tickAt("2026-12-12 06:00:30")
	assert.Equal(t, 1, e.started(), "the next slot still runs")
}

func TestScheduler_WarnsWhenLastRunIsInTheFuture(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-13 06:00:05")
	e.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 0, e.started())
	assert.Contains(t, e.logs.String(), `"level":"WARN"`)
	assert.Contains(t, e.logs.String(), "newest production run starts in the future")
}

func TestScheduler_HandledSlotWriteFailureStartsNothing(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-10 06:00:05")
	refuse := []string{
		`CREATE TRIGGER refuse_ins BEFORE INSERT ON scheduler_settings WHEN NEW.key = 'handled_slot' BEGIN SELECT RAISE(ABORT, 'write refused'); END`,
		`CREATE TRIGGER refuse_upd BEFORE UPDATE ON scheduler_settings WHEN NEW.key = 'handled_slot' BEGIN SELECT RAISE(ABORT, 'write refused'); END`,
	}
	for _, ddl := range refuse {
		_, err := e.store.db.Exec(ddl)
		require.NoError(t, err)
	}
	e.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 0, e.started(), "no start without a durable handled slot")
	assert.Contains(t, e.logs.String(), "failed to record handled slot")

	for _, ddl := range []string{`DROP TRIGGER refuse_ins`, `DROP TRIGGER refuse_upd`} {
		_, err := e.store.db.Exec(ddl)
		require.NoError(t, err)
	}
	e.tickAt("2026-12-11 10:02:00")
	e.tickAt("2026-12-11 10:03:00")
	assert.Equal(t, 1, e.started(), "once recording works, the catch-up runs once")
}

func TestScheduler_WarnsWhenHandledSlotIsInTheFuture(t *testing.T) {
	e := newClockEnv(t, daily6, "2026-12-11 10:00:00", "2026-12-10 06:00:05")
	require.NoError(t, e.store.SetHandledSlot(context.Background(), at("2027-06-01 06:00:00")))
	e.tickAt("2026-12-11 10:01:00")
	assert.Equal(t, 0, e.started())
	assert.Contains(t, e.logs.String(), `"level":"WARN"`)
	assert.Contains(t, e.logs.String(), "handled scheduled time is in the future")
}

func TestScheduler_EverySchedule(t *testing.T) {
	t.Run("restart within the interval waits", func(t *testing.T) {
		e := newClockEnv(t, "@every 6h", "2026-12-11 13:00:00", "2026-12-11 10:00:00")
		e.tickAt("2026-12-11 13:01:00")
		e.tickAt("2026-12-11 15:59:00")
		assert.Equal(t, 0, e.started())

		e.tickAt("2026-12-11 16:00:30")
		require.Equal(t, 1, e.started())
		assert.Equal(t, "slot", e.startLogs()[0]["cause"])
		assert.Equal(t, "2026-12-11T16:00:00Z", e.startLogs()[0]["slot"])
	})
	t.Run("downtime of an interval or more catches up once", func(t *testing.T) {
		e := newClockEnv(t, "@every 6h", "2026-12-11 13:00:00", "2026-12-11 00:00:00")
		e.tickAt("2026-12-11 13:01:00")
		e.tickAt("2026-12-11 13:02:00")
		require.Equal(t, 1, e.started())
		logs := e.startLogs()
		assert.Equal(t, "catch_up", logs[0]["cause"])
		assert.Equal(t, "2026-12-11T12:00:00Z", logs[0]["slot"])

		// The interval restarts from the catch-up run's start.
		e.tickAt("2026-12-11 19:00:30")
		assert.Equal(t, 1, e.started())
		e.tickAt("2026-12-11 19:01:30")
		assert.Equal(t, 2, e.started())
		e.assertNoZeroTime()
	})
	t.Run("no prior run waits a full interval", func(t *testing.T) {
		e := newClockEnv(t, "@every 6h", "2026-12-11 13:00:00")
		e.tickAt("2026-12-11 13:01:00")
		e.tickAt("2026-12-11 18:59:00")
		assert.Equal(t, 0, e.started())
		e.tickAt("2026-12-11 19:00:30")
		assert.Equal(t, 1, e.started())
	})
}
